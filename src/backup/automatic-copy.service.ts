import { MikroORM } from '@mikro-orm/core';
import {
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { FileService } from '../file/file-service.abstract';

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const DATABASE_FILE = 'sqlite3.db';
const PHOTO_LIST_FILE = 'photos.json';

/** How many copies of each kind to keep. Folder names sort by age. */
const KINDS = {
  daily: { pattern: /^daily-\d{4}-\d{2}-\d{2}$/, keep: 7 },
  upgrade: { pattern: /^before-upgrade-[\dTZ-]+$/, keep: 5 },
} as const;

/**
 * Keeps dated copies of the SQLite database, plus one copy of every photo that
 * any of them refers to. Photos never change once stored, so they don't need
 * to be copied again each day.
 *
 *   <BACKUP_PATH>/daily-2026-01-31/sqlite3.db    the database
 *   <BACKUP_PATH>/daily-2026-01-31/photos.json   the photos it refers to
 *   <BACKUP_PATH>/photos/<name>.webp             the photos themselves
 *
 * Copies run while the app is running rather than at a fixed hour, because a
 * home computer may be off at night.
 */
@Injectable()
export class AutomaticCopyService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AutomaticCopyService.name);
  private readonly directory: string;
  private readonly isSqlite: boolean;
  private readonly isDailyEnabled: boolean;
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private arePhotosCurrent = false;

  constructor(
    private readonly orm: MikroORM,
    configService: ConfigService,
    private readonly fileService: FileService,
  ) {
    this.directory =
      configService.get<string>('BACKUP_PATH') ??
      path.join(configService.getOrThrow<string>('DATA_PATH'), 'backups');
    this.isSqlite = configService.get('DATABASE_TYPE', 'sqlite') === 'sqlite';
    this.isDailyEnabled = configService.get<boolean>(
      'DAILY_BACKUP_ENABLED',
      true,
    );
  }

  onApplicationBootstrap(): void {
    if (!this.isDailyEnabled) return;
    if (!this.isSqlite) {
      this.logger.warn(
        'Daily copies only cover SQLite. Back up Postgres with pg_dump.',
      );
      return;
    }
    void this.runDaily();
    this.timer = setInterval(() => void this.runDaily(), CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /** Make today's copy unless it exists. Never throws; retried every hour. */
  runDaily(): Promise<void> {
    this.running ??= this.copyToday()
      .catch((err) => this.logger.error('Daily copy failed', err))
      .finally(() => (this.running = undefined));
    return this.running;
  }

  /** Copy the database if starting up is about to change its structure. */
  async copyBeforeUpgrade(): Promise<void> {
    if (!this.isSqlite) return;
    const migrator = this.orm.getMigrator();
    const [pending, executed] = [
      await migrator.getPendingMigrations(),
      await migrator.getExecutedMigrations(),
    ];
    // A brand new database has nothing worth keeping yet.
    if (!pending.length || !executed.length) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await this.copyDatabase(`before-upgrade-${stamp}`);
    await this.removeOld('upgrade');
  }

  /** Date (yyyy-mm-dd) of the newest daily copy, for showing to people. */
  async latestDailyCopy(): Promise<string | undefined> {
    const names = await this.list('daily');
    return names.at(-1)?.slice('daily-'.length);
  }

  private async copyToday(): Promise<void> {
    const now = new Date();
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-');
    const name = `daily-${today}`;

    if (!(await this.list('daily')).includes(name)) {
      this.arePhotosCurrent = false;
      await this.copyDatabase(name);
    }
    if (this.arePhotosCurrent) return;
    await this.copyPhotos(await this.readPhotoList(name));
    this.arePhotosCurrent = true;
    await this.removeOld('daily');
    await this.removeUnusedPhotos();
  }

  /** Built under a temporary name, so a half-written copy never looks done. */
  private async copyDatabase(name: string): Promise<void> {
    const temporary = path.join(this.directory, `tmp-${randomUUID()}`);
    const target = path.join(this.directory, name);
    await fs.promises.mkdir(temporary, { recursive: true });
    try {
      const connection = this.orm.em.getConnection();
      // Safe while the app is in use, unlike copying the file, which would
      // miss whatever is still in the write-ahead log.
      await connection.execute('VACUUM INTO ?', [
        path.join(temporary, DATABASE_FILE),
      ]);
      const rows: { file_name: string }[] = await connection.execute(
        'select file_name from file',
      );
      await fs.promises.writeFile(
        path.join(temporary, PHOTO_LIST_FILE),
        JSON.stringify(rows.map((row) => row.file_name)),
      );
      await fs.promises.rename(temporary, target);
    } catch (err) {
      await fs.promises.rm(temporary, { recursive: true, force: true });
      throw err;
    }
    this.logger.log(`Database copied to ${target}`);
  }

  private get photoDirectory(): string {
    return path.join(this.directory, 'photos');
  }

  /** Background-removed versions are kept too: they are slow to make again. */
  private withCutOuts(fileNames: string[]): string[] {
    return fileNames.flatMap((name) => [
      name,
      this.fileService.nobgFileName(name),
    ]);
  }

  private async copyPhotos(fileNames: string[]): Promise<void> {
    await fs.promises.mkdir(this.photoDirectory, { recursive: true });
    const copied = new Set(await fs.promises.readdir(this.photoDirectory));
    for (const name of this.withCutOuts(fileNames)) {
      if (copied.has(name)) continue;
      let source;
      try {
        source = await this.fileService.get(name);
      } catch (err) {
        if (err instanceof NotFoundException) continue;
        throw err;
      }
      if (!source) continue;
      const target = path.join(this.photoDirectory, name);
      const temporary = `${target}.tmp`;
      await pipeline(source, fs.createWriteStream(temporary));
      await fs.promises.rename(temporary, target);
    }
  }

  private async readPhotoList(copyName: string): Promise<string[]> {
    const text = await fs.promises.readFile(
      path.join(this.directory, copyName, PHOTO_LIST_FILE),
      'utf8',
    );
    return JSON.parse(text) as string[];
  }

  private async list(kind: keyof typeof KINDS): Promise<string[]> {
    const names = await fs.promises
      .readdir(this.directory)
      .catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return [] as string[];
        throw err;
      });
    return names.filter((name) => KINDS[kind].pattern.test(name)).sort();
  }

  private async removeOld(kind: keyof typeof KINDS): Promise<void> {
    const names = await this.list(kind);
    for (const name of names.slice(0, -KINDS[kind].keep)) {
      await fs.promises.rm(path.join(this.directory, name), {
        recursive: true,
        force: true,
      });
    }
  }

  /** Drop copied photos that none of the remaining database copies mention. */
  private async removeUnusedPhotos(): Promise<void> {
    const used = new Set<string>();
    for (const kind of ['daily', 'upgrade'] as const) {
      for (const name of await this.list(kind)) {
        // An unreadable list throws, which leaves every photo in place.
        const photos = await this.readPhotoList(name);
        for (const photo of this.withCutOuts(photos)) used.add(photo);
      }
    }
    for (const name of await fs.promises.readdir(this.photoDirectory)) {
      if (used.has(name)) continue;
      await fs.promises.rm(path.join(this.photoDirectory, name));
    }
  }
}
