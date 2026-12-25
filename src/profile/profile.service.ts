import { EntityClass, EntityManager, type Ref } from '@mikro-orm/core';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { mkdir } from 'node:fs/promises';
import * as path from 'node:path';
import { File } from '../dal/entity/file.entity';
import { OutfitRating } from '../dal/entity/outfit-rating.entity';
import { SuggestionSettings } from '../dal/entity/suggestion-settings.entity';
import { TagConfig } from '../dal/entity/tag-config.entity';
import { User } from '../dal/entity/user.entity';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { WardrobeSettings } from '../dal/entity/wardrobe-settings.entity';

export const PROFILE_COOKIE = 'profile';
export const PROFILE_COLORS = [
  'rose',
  'blue',
  'green',
  'amber',
  'violet',
  'slate',
] as const;
const MAX_NAME_LENGTH = 40;
const MAX_PROFILES = 12;

/** Not a bcrypt hash, so no password can ever match it. */
const UNUSABLE_PASSWORD = '!';

/** Settings and taste are personal, so they never merge into another profile. */
const ONE_PER_PERSON: unknown[] = [TagConfig, WardrobeSettings, OutfitRating];

/** Shared by every profile, so the ownerless row must never get an owner. */
const HOUSEHOLD: unknown[] = [SuggestionSettings];

export interface ProfileView {
  id: number;
  name: string;
  color: string;
}

@Injectable()
export class ProfileService {
  private readonly logger = new Logger(ProfileService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly configService: ConfigService,
  ) {}

  /** Profiles replace logins, so they are only active while auth is off. */
  isEnabled(): boolean {
    return !this.configService.get<boolean>('AUTH_ENABLED');
  }

  async findAll(): Promise<ProfileView[]> {
    if (!this.isEnabled()) return [];
    const users = await this.em.find(
      User,
      { isProfile: true },
      { orderBy: { id: 'ASC' } },
    );
    return users.map((user) => this.toView(user));
  }

  /**
   * The household's profiles and the one this device is using.  A lone profile
   * is always the current one, so nobody is asked to choose between one option.
   */
  async resolve(
    request: Request,
  ): Promise<{ profiles: ProfileView[]; current?: ProfileView }> {
    const profiles = await this.findAll();
    if (profiles.length === 1) return { profiles, current: profiles[0] };
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const id = Number(cookies?.[PROFILE_COOKIE]);
    return { profiles, current: profiles.find((p) => p.id === id) };
  }

  /**
   * Add a profile.  The first one takes over the existing ownerless wardrobe;
   * the database is copied beforehand (SQLite only).
   */
  async create(name?: string, color?: string): Promise<ProfileView> {
    this.assertEnabled();
    const firstName = this.cleanName(name);
    const existing = await this.findAll();
    if (existing.length >= MAX_PROFILES) {
      throw new BadRequestException('Too many profiles');
    }
    if (!existing.length) await this.backupDatabase();

    const user = await this.em.transactional(async (em) => {
      const isFirst = !(await em.count(User, { isProfile: true }));
      const created = em.create(User, {
        firstName,
        profileColor: this.pickColor(color, existing),
        isProfile: true,
        password: UNUSABLE_PASSWORD,
      } as User);
      await em.persistAndFlush(created);
      if (isFirst) {
        for (const entity of this.ownedEntities()) {
          await em.nativeUpdate(entity, { owner: null }, { owner: created.id });
        }
        await em.nativeUpdate(UserDevice, { user: null }, { user: created.id });
        // Restoring a backup matches photos by the person who added them
        await em.nativeUpdate(
          File,
          { createdBy: null },
          { createdBy: created.id },
        );
      }
      return created;
    });
    this.logger.log(`Profile created: id=${user.id}`);
    return this.toView(user);
  }

  async update(id: number, name?: string, color?: string): Promise<void> {
    const user = await this.findProfile(id);
    user.firstName = this.cleanName(name);
    if (this.isColor(color)) user.profileColor = color;
    await this.em.flush();
  }

  /** Remove a profile after handing everything it owns to another one. */
  async removeAndMove(id: number, targetId: number): Promise<void> {
    if (id === targetId) throw new BadRequestException('Invalid profile');
    await this.findProfile(id);
    await this.findProfile(targetId);
    await this.em.transactional(async (em) => {
      for (const entity of this.ownedEntities()) {
        if (ONE_PER_PERSON.includes(entity)) continue;
        await em.nativeUpdate(entity, { owner: id }, { owner: targetId });
      }
      await em.nativeUpdate(File, { createdBy: id }, { createdBy: targetId });
      await em.nativeUpdate(UserDevice, { user: id }, { user: targetId });
      // Tag settings and anything else tied to the profile cascade with it.
      await em.nativeDelete(User, { id, isProfile: true });
    });
    this.em.clear();
  }

  /** Remove a profile whose garments have already been deleted. */
  async remove(id: number): Promise<void> {
    await this.findProfile(id);
    if ((await this.findAll()).length < 2) {
      throw new BadRequestException('The last profile cannot be deleted');
    }
    await this.em.nativeDelete(User, { id, isProfile: true });
    this.em.clear();
  }

  async findProfile(id: number): Promise<User> {
    this.assertEnabled();
    const user = await this.em.findOne(User, { id, isProfile: true });
    if (!user) throw new NotFoundException('Profile not found');
    return user;
  }

  /**
   * Every entity with an `owner`, so new tables are covered automatically.
   * Household settings are left out: they belong to no single profile.
   */
  private ownedEntities(): EntityClass<{ owner?: Ref<User> | null }>[] {
    return Object.values(this.em.getMetadata().getAll())
      .filter((meta) => meta.class && meta.properties.owner?.type === 'User')
      .map((meta) => meta.class as EntityClass<{ owner?: Ref<User> | null }>)
      .filter((entity) => !HOUSEHOLD.includes(entity));
  }

  private assertEnabled(): void {
    if (!this.isEnabled()) throw new NotFoundException();
  }

  private cleanName(name?: string): string {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean || clean.length > MAX_NAME_LENGTH) {
      throw new BadRequestException(
        `Name must be 1 to ${MAX_NAME_LENGTH} characters`,
      );
    }
    return clean;
  }

  private isColor(color?: string): color is string {
    return (PROFILE_COLORS as readonly string[]).includes(color ?? '');
  }

  private pickColor(color: string | undefined, taken: ProfileView[]): string {
    if (this.isColor(color)) return color;
    return (
      PROFILE_COLORS.find((c) => !taken.some((p) => p.color === c)) ??
      PROFILE_COLORS[0]
    );
  }

  private toView(user: User): ProfileView {
    return {
      id: user.id,
      name: user.firstName ?? '',
      color: user.profileColor ?? PROFILE_COLORS[0],
    };
  }

  /** Copy the SQLite database next to the live one before data changes owner. */
  private async backupDatabase(): Promise<void> {
    if (this.configService.get('DATABASE_TYPE', 'sqlite') !== 'sqlite') {
      this.logger.warn('No automatic database copy: not using SQLite');
      return;
    }
    const directory = path.join(
      this.configService.getOrThrow<string>('DATA_PATH'),
      'backups',
    );
    await mkdir(directory, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(directory, `before-profiles-${stamp}.db`);
    await this.em.getConnection().execute('VACUUM INTO ?', [target]);
    this.logger.log(`Database copied to ${target}`);
  }
}
