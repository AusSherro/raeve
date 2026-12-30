import { MikroORM } from '@mikro-orm/better-sqlite';
import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection } from '../dal/entity/collection.entity';
import { File } from '../dal/entity/file.entity';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { PackingItem } from '../dal/entity/packing-item.entity';
import { OutfitRating } from '../dal/entity/outfit-rating.entity';
import { PackingList } from '../dal/entity/packing-list.entity';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { SuggestionSettings } from '../dal/entity/suggestion-settings.entity';
import { TagConfig } from '../dal/entity/tag-config.entity';
import { PlannedEvent } from '../dal/entity/planned-event.entity';
import { User } from '../dal/entity/user.entity';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { WardrobeSettings } from '../dal/entity/wardrobe-settings.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { ProfileService } from './profile.service';

describe('ProfileService', () => {
  let orm: MikroORM;
  let dataPath: string;
  let authEnabled: boolean;
  let service: ProfileService;

  const requestWith = (profile?: string) =>
    ({ cookies: profile ? { profile } : {} }) as unknown as Request;

  beforeEach(async () => {
    dataPath = mkdtempSync(join(tmpdir(), 'raeve-profile-'));
    authEnabled = false;
    orm = await MikroORM.init({
      dbName: join(dataPath, 'sqlite3.db'),
      entities: [
        Collection,
        File,
        Garment,
        Outfit,
        OutfitCalendar,
        PackingItem,
        PackingList,
        PlannedEvent,
        PasswordReset,
        SuggestionSettings,
        TagConfig,
        User,
        UserDevice,
        WardrobeSettings,
        WearLog,
        OutfitRating,
      ],
      allowGlobalContext: true,
    });
    await orm.schema.createSchema();
    const config: Record<string, unknown> = { DATA_PATH: dataPath };
    service = new ProfileService(orm.em, {
      get: (key: string, fallback?: unknown) =>
        key === 'AUTH_ENABLED' ? authEnabled : (config[key] ?? fallback),
      getOrThrow: (key: string) => config[key],
    } as unknown as ConfigService);
  });

  afterEach(async () => {
    await orm.close(true);
    rmSync(dataPath, { recursive: true, force: true });
  });

  const addGarment = async (name: string, owner?: number) => {
    const garment = orm.em.create(Garment, { name, category: 'tops', owner });
    await orm.em.persistAndFlush(garment);
    return garment.id;
  };

  const ownerOf = async (garmentId: number) =>
    (await orm.em.fork().findOneOrFail(Garment, garmentId)).owner?.id;

  it('moves the existing wardrobe to the first profile only', async () => {
    const id = await addGarment('Coat');
    const first = await service.create('Alex');
    const second = await service.create('Sam');

    expect(await ownerOf(id)).toBe(first.id);
    expect(second.color).not.toBe(first.color);
    expect(
      await orm.em.fork().count(Garment, { owner: { id: second.id } }),
    ).toBe(0);
  });

  it('keeps the AI and weather settings shared by the household', async () => {
    const settings = new SuggestionSettings();
    settings.placeName = 'Newcastle';
    await orm.em.persistAndFlush(settings);

    const first = await service.create('Alex');
    const second = await service.create('Sam');
    await service.removeAndMove(first.id, second.id);

    const saved = await orm.em.fork().findOneOrFail(SuggestionSettings, {
      owner: null,
    });
    expect(saved.placeName).toBe('Newcastle');
  });

  it('copies the database before the first profile, and only then', async () => {
    await service.create('Alex');
    await service.create('Sam');
    expect(existsSync(join(dataPath, 'backups'))).toBe(true);
    expect(readdirSync(join(dataPath, 'backups'))).toHaveLength(1);
  });

  it('picks the profile from the cookie, or the only one there is', async () => {
    expect(await service.resolve(requestWith())).toEqual({
      profiles: [],
      current: undefined,
    });
    const first = await service.create('Alex');
    expect((await service.resolve(requestWith())).current).toEqual(first);

    const second = await service.create('Sam');
    expect((await service.resolve(requestWith())).current).toBeUndefined();
    expect((await service.resolve(requestWith('999'))).current).toBeUndefined();
    expect(
      (await service.resolve(requestWith(String(second.id)))).current,
    ).toEqual(second);
  });

  it('hands everything to the other profile when one is removed', async () => {
    const first = await service.create('Alex');
    const second = await service.create('Sam');
    const id = await addGarment('Boots', second.id);

    await service.removeAndMove(second.id, first.id);

    expect(await ownerOf(id)).toBe(first.id);
    expect(await service.findAll()).toEqual([first]);
    await expect(service.remove(first.id)).rejects.toThrow('last profile');
  });

  it('keeps packing lists, settings and devices with their person', async () => {
    const add = async (owner?: number) => {
      orm.em.create(PackingList, { name: 'Trip', owner });
      orm.em.create(PlannedEvent, {
        name: 'Wedding',
        date: '2030-05-01',
        kind: 'wedding',
        owner,
      });
      orm.em.create(WardrobeSettings, { reminderTime: '06:45', owner });
      orm.em.create(OutfitRating, {
        liked: true,
        ratedAt: new Date(),
        pieces: [],
        owner,
      });
      orm.em.create(UserDevice, {
        pushEndpoint: `https://push.example/${owner}`,
        userAgent: '',
        user: owner,
      });
      await orm.em.flush();
    };
    const countFor = async (id: number | null) => {
      const em = orm.em.fork();
      return [
        await em.count(PackingList, { owner: id }),
        await em.count(PlannedEvent, { owner: id }),
        await em.count(WardrobeSettings, { owner: id }),
        await em.count(UserDevice, { user: id }),
        await em.count(OutfitRating, { owner: id }),
      ];
    };

    await add();
    const first = await service.create('Alex');
    expect(await countFor(first.id)).toEqual([1, 1, 1, 1, 1]);
    expect(await countFor(null)).toEqual([0, 0, 0, 0, 0]);

    const second = await service.create('Sam');
    await add(second.id);
    await service.removeAndMove(second.id, first.id);
    // Settings and taste are personal, so the removed profile's are dropped.
    expect(await countFor(first.id)).toEqual([2, 2, 1, 2, 1]);
    expect(await orm.em.fork().count(WardrobeSettings)).toBe(1);
  });

  it('never lists or edits login accounts', async () => {
    const account = orm.em.create(User, {
      email: 'a@example.com',
      password: 'hash',
    } as User);
    await orm.em.persistAndFlush(account);
    expect(await service.findAll()).toEqual([]);
    await expect(service.findProfile(account.id)).rejects.toThrow();
  });

  it('is off while logins are enabled', async () => {
    await service.create('Alex');
    authEnabled = true;
    expect(await service.findAll()).toEqual([]);
    await expect(service.create('Sam')).rejects.toThrow();
  });

  it('rejects empty and overlong names', async () => {
    await expect(service.create('  ')).rejects.toThrow('Name');
    await expect(service.create('x'.repeat(41))).rejects.toThrow('Name');
  });
});
