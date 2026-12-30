import { BetterSqliteDriver } from '@mikro-orm/better-sqlite';
import { EntityManager, MikroORM } from '@mikro-orm/core';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { buffer } from 'node:stream/consumers';
import sharp from 'sharp';
import * as yazl from 'yazl';
import { Collection } from '../dal/entity/collection.entity';
import { File } from '../dal/entity/file.entity';
import { Garment } from '../dal/entity/garment.entity';
import { GarmentLook } from '../dal/entity/garment-look.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { OutfitRating } from '../dal/entity/outfit-rating.entity';
import { PackingItem } from '../dal/entity/packing-item.entity';
import { PackingList } from '../dal/entity/packing-list.entity';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { SuggestionSettings } from '../dal/entity/suggestion-settings.entity';
import { TagConfig } from '../dal/entity/tag-config.entity';
import { PlannedEvent } from '../dal/entity/planned-event.entity';
import { User } from '../dal/entity/user.entity';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { WardrobeSettings } from '../dal/entity/wardrobe-settings.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { FileService } from '../file/file-service.abstract';
import { LocalFileService } from '../file/local-file/local-file.service';
import { ProfileService } from '../profile/profile.service';
import { GarmentColor } from './garment-color.enum';
import { GarmentStatus } from './garment-status.enum';
import { GarmentService } from './garment.service';
import { SettingsService } from './settings.service';
import { WardrobeArchiveService } from './wardrobe-archive.service';

const ENTITIES = [
  Collection,
  File,
  Garment,
  GarmentLook,
  Outfit,
  OutfitCalendar,
  OutfitRating,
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
];

/** Runs against a real SQLite database and real files in a scratch folder. */
describe('WardrobeArchiveService', () => {
  let root: string;
  let source: Awaited<ReturnType<typeof createInstall>>;
  const installs: MikroORM[] = [];

  async function createInstall(name: string) {
    const directory = path.join(root, name);
    fs.mkdirSync(directory);
    const module = await Test.createTestingModule({
      imports: [
        MikroOrmModule.forRoot({
          driver: BetterSqliteDriver,
          dbName: ':memory:',
          entities: ENTITIES,
          allowGlobalContext: true,
        }),
        MikroOrmModule.forFeature(ENTITIES),
      ],
      providers: [
        GarmentService,
        SettingsService,
        { provide: ProfileService, useValue: { isEnabled: () => true } },
        WardrobeArchiveService,
        LocalFileService,
        { provide: FileService, useExisting: LocalFileService },
        {
          provide: ConfigService,
          useValue: {
            get: (_key: string, fallback: unknown) => fallback,
            getOrThrow: () => directory,
          },
        },
      ],
    }).compile();
    const orm = module.get(MikroORM);
    installs.push(orm);
    await orm.schema.createSchema();
    return {
      directory,
      em: module.get(EntityManager),
      garments: module.get(GarmentService),
      archive: module.get(WardrobeArchiveService),
    };
  }

  type Install = typeof source;

  const image = (background: string) =>
    sharp({ create: { width: 8, height: 8, channels: 3, background } })
      .webp()
      .toBuffer();

  const images = (install: Install) =>
    fs.readdirSync(install.directory).filter((name) => name.endsWith('.webp'));

  async function addPhoto(install: Install, name: string, garment?: Garment) {
    fs.writeFileSync(path.join(install.directory, name), await image('red'));
    return install.em.create(File, {
      fileName: name,
      createdOn: '2026-01-01',
      garment,
    } as File);
  }

  async function fillWardrobe(install: Install) {
    const { em } = install;
    const top = em.create(Garment, {
      name: 'Linen shirt',
      category: 'tops',
      status: 'packed',
      wishlist: false,
      purchasePrice: 80,
      fabric: '80% wool, 20% nylon',
      purchasedAt: '2025-11-02',
      tags: { style: ['beachy'] },
    } as unknown as Garment);
    const boots = em.create(Garment, {
      category: 'shoes',
      wishlist: true,
    } as Garment);
    await em.persistAndFlush([top, boots]);
    // The cover is deliberately not the first photo.
    const back = await addPhoto(install, 'back.webp', top);
    const front = await addPhoto(install, 'front.webp', top);
    fs.writeFileSync(
      path.join(install.directory, 'front-nobg.webp'),
      await image('blue'),
    );
    await em.persistAndFlush([back, front]);
    top.photo = front;

    const outfit = em.create(Outfit, {
      name: 'Beach day',
      slots: [
        { category: 'tops', garmentId: top.id },
        { category: 'shoes', garmentId: boots.id },
      ],
    } as Outfit);
    outfit.garments.set([top, boots]);
    await em.persistAndFlush(outfit);
    const collection = em.create(Collection, { name: 'Summer' } as Collection);
    collection.outfits.set([outfit]);
    const trip = em.create(PackingList, {
      name: 'Beach trip',
      startDate: '2026-01-09',
      endDate: '2026-01-11',
      notes: 'Sunscreen',
    });
    const wedding = em.create(PlannedEvent, {
      name: "Sam's wedding",
      date: '2026-01-10',
      kind: 'wedding',
      place: 'The Boathouse',
    });
    wedding.outfits.set([outfit]);
    em.persist([
      trip,
      wedding,
      em.create(PackingItem, { list: trip, garment: top, packed: true }),
      em.create(PackingItem, { list: trip, label: 'Charger', packed: true }),
      em.create(WardrobeSettings, {
        reminderEnabled: true,
        reminderTime: '06:45',
        reminderTimeZone: 'Australia/Sydney',
      }),
      collection,
      em.create(OutfitCalendar, {
        date: new Date('2026-01-10'),
        wornAt: new Date('2026-01-10'),
        outfit,
      } as unknown as OutfitCalendar),
      em.create(WearLog, {
        date: new Date('2026-01-12T09:00:00Z'),
        garment: top,
      } as unknown as WearLog),
      em.create(TagConfig, { tags: { style: ['beachy'] } }),
      em.create(OutfitRating, {
        liked: true,
        ratedAt: new Date('2026-01-13T08:15:30.123Z'),
        pieces: [
          { garmentId: top.id, color: GarmentColor.WHITE },
          { garmentId: boots.id },
        ],
      }),
    ]);
    await em.flush();
    em.clear();
  }

  async function backUp(install: Install, userId?: number): Promise<string> {
    const zipPath = path.join(root, `backup-${Date.now()}-${Math.random()}`);
    fs.writeFileSync(
      zipPath,
      await buffer(await install.archive.create(userId)),
    );
    install.em.clear();
    return zipPath;
  }

  async function counts({ em }: Install) {
    em.clear();
    const entries = await Promise.all(
      [
        Garment,
        Outfit,
        OutfitCalendar,
        Collection,
        WearLog,
        File,
        PackingList,
        PlannedEvent,
        PackingItem,
        WardrobeSettings,
        OutfitRating,
      ].map(async (entity) => [
        entity.name,
        await em.count(entity as typeof File),
      ]),
    );
    return Object.fromEntries(entries) as Record<string, number>;
  }

  const FULL = {
    Garment: 2,
    Outfit: 1,
    OutfitCalendar: 1,
    Collection: 1,
    WearLog: 1,
    File: 2,
    PackingList: 1,
    PlannedEvent: 1,
    PackingItem: 2,
    WardrobeSettings: 1,
    OutfitRating: 1,
  };

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(tmpdir(), 'raeve-archive-test-'));
    source = await createInstall('source');
    await fillWardrobe(source);
  });

  afterEach(async () => {
    await Promise.all(installs.splice(0).map((orm) => orm.close()));
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('restores everything, photos included, into an empty install', async () => {
    const zipPath = await backUp(source);
    const target = await createInstall('target');

    expect(await target.archive.restore(zipPath)).toEqual({
      garments: 2,
      outfits: 1,
      calendarEntries: 1,
      alreadyPresent: 0,
      photos: 2,
      missingPhotos: 0,
    });
    expect(await counts(target)).toEqual(FULL);

    // Exporting the restored copy gives the same data, apart from file names.
    const strip = async (install: Install) => {
      const data = await install.garments.exportData();
      for (const garment of data.garments) {
        delete garment.photoFileName;
        garment.photoFileNames = garment.photoFileNames?.map(() => 'photo');
      }
      return { ...data, exportedAt: '' };
    };
    expect(await strip(target)).toEqual(await strip(source));

    expect(await target.garments.exportData()).toMatchObject({
      garments: [{ purchasedAt: '2025-11-02' }, {}],
      packingLists: [
        {
          name: 'Beach trip',
          startDate: '2026-01-09',
          items: [
            { garmentIndex: 0, packed: true },
            { label: 'Charger', packed: true },
          ],
        },
      ],
      events: [{ date: '2026-01-10', kind: 'wedding', outfitIndexes: [0] }],
      settings: { reminderTime: '06:45' },
    });

    const [top] = await target.em.find(
      Garment,
      { category: 'tops' },
      { populate: ['photo'] },
    );
    const read = (install: Install, name: string) =>
      fs.readFileSync(path.join(install.directory, name));
    const cover = top.photo!.fileName;
    expect(read(target, cover)).toEqual(read(source, 'front.webp'));
    expect(read(target, cover.replace('.webp', '-nobg.webp'))).toEqual(
      read(source, 'front-nobg.webp'),
    );
  });

  describe('outfit suggestions', () => {
    const look = {
      slot: 'top',
      colors: ['#f4f1ea'],
      pattern: 'solid',
      styles: ['casual'],
      formality: 2,
      warmth: 1,
      waterproof: false,
      description: 'white linen shirt',
    } as const;

    async function describeTop(photoFileName: string) {
      const { em } = source;
      const garment = await em.findOneOrFail(Garment, { category: 'tops' });
      em.persist(
        em.create(GarmentLook, {
          garment,
          photoFileName,
          look: { ...look, colors: [...look.colors], styles: [...look.styles] },
        }),
      );
      await em.flush();
      em.clear();
    }

    it('restores what an AI service noted, matched to the new photo', async () => {
      await describeTop('front.webp');
      const target = await createInstall('target');
      await target.archive.restore(await backUp(source));
      target.em.clear();

      const [row] = await target.em.find(
        GarmentLook,
        {},
        { populate: ['garment', 'garment.photo'] },
      );
      expect(row.look).toEqual(look);
      expect(row.photoFileName).toBe(row.garment.unwrap().photo?.fileName);
    });

    it('leaves out notes about an earlier cover photo', async () => {
      await describeTop('replaced.webp');
      const data = await source.garments.exportData();
      expect(data.garments.some((garment) => garment.look)).toBe(false);
    });

    it('never puts AI keys in a backup', async () => {
      const settings = new SuggestionSettings();
      settings.aiEnabled = true;
      settings.apiKeys = { anthropic: 'sk-very-secret' };
      await source.em.persistAndFlush(settings);

      const data = JSON.stringify(await source.garments.exportData());
      expect(data).not.toContain('sk-very-secret');

      const target = await createInstall('target');
      await target.archive.restore(await backUp(source));
      expect(await target.em.count(SuggestionSettings)).toBe(0);
    });
  });

  it('adds nothing when everything is still there', async () => {
    const result = await source.archive.restore(await backUp(source));
    expect(result).toEqual({
      garments: 0,
      outfits: 0,
      calendarEntries: 0,
      alreadyPresent: 3,
      photos: 0,
      missingPhotos: 0,
    });
    expect(await counts(source)).toEqual(FULL);
    expect(images(source)).toHaveLength(3);
  });

  it('brings back a deleted garment and keeps later edits', async () => {
    const zipPath = await backUp(source);
    const top = await source.em.findOneOrFail(Garment, { category: 'tops' });
    const boots = await source.em.findOneOrFail(Garment, { category: 'shoes' });
    boots.name = 'Renamed since';
    await source.garments.remove(top.id);
    source.em.clear();

    const result = await source.archive.restore(zipPath);
    expect(result).toMatchObject({ garments: 1, outfits: 0, photos: 2 });
    expect(await counts(source)).toEqual(FULL);

    const outfit = await source.em.findOneOrFail(
      Outfit,
      { name: 'Beach day' },
      { populate: ['garments'] },
    );
    const names = outfit.garments.getItems().map((garment) => garment.name);
    expect(names.sort()).toEqual(['Linen shirt', 'Renamed since']);
    const restored = outfit.garments
      .getItems()
      .find((garment) => garment.category === 'tops');
    expect(outfit.slots?.[0].garmentId).toBe(restored?.id);
    const rating = await source.em.findOneOrFail(OutfitRating, { liked: true });
    expect(rating.pieces.map(({ garmentId }) => garmentId)).toEqual([
      restored?.id,
      boots.id,
    ]);
  });

  it('keeps current settings and lists, and leaves clothes unpacked', async () => {
    const zipPath = await backUp(source);
    const { em } = source;
    const settings = await em.findOneOrFail(WardrobeSettings, { owner: null });
    settings.reminderTime = '09:00';
    const top = await em.findOneOrFail(Garment, { category: 'tops' });
    top.status = GarmentStatus.AVAILABLE;
    await em.flush();
    await em.nativeDelete(PackingList, {});
    em.clear();

    await source.archive.restore(zipPath);
    expect(await counts(source)).toEqual(FULL);
    expect(
      (await em.findOneOrFail(WardrobeSettings, { owner: null })).reminderTime,
    ).toBe('09:00');
    const items = await em.find(PackingItem, {}, { orderBy: { id: 'ASC' } });
    expect(items.map((item) => item.packed)).toEqual([false, true]);
  });

  it('keeps an opinion that changed since the backup', async () => {
    const zipPath = await backUp(source);
    const rating = await source.em.findOneOrFail(OutfitRating, { liked: true });
    rating.liked = false;
    rating.ratedAt = new Date('2026-02-01');
    await source.em.flush();

    await source.archive.restore(zipPath);
    source.em.clear();
    const ratings = await source.em.find(OutfitRating, {});
    expect(ratings.map(({ liked }) => liked)).toEqual([false]);
  });

  it('gives another person their own copy', async () => {
    const zipPath = await backUp(source);
    const user = source.em.create(User, { password: 'x' } as User);
    await source.em.persistAndFlush(user);

    const result = await source.archive.restore(zipPath, user.id);
    expect(result).toMatchObject({ garments: 2, photos: 2 });
    source.em.clear();
    const all = await source.em.find(Garment, {});
    expect(all.filter((garment) => garment.owner == null)).toHaveLength(2);
    expect(new Set(all.map((garment) => garment.shareableId)).size).toBe(4);
    expect(images(source)).toHaveLength(6);
  });

  it("links outfits and wears to another person's shared garment", async () => {
    const { em } = source;
    const profile = () =>
      em.create(User, { password: '!', isProfile: true } as User);
    const [me, partner] = [profile(), profile()];
    const coat = em.create(Garment, {
      name: 'Shared coat',
      category: 'outerwear',
      shared: true,
      owner: partner,
    } as unknown as Garment);
    await em.persistAndFlush([me, partner, coat]);
    const outfit = em.create(Outfit, {
      name: 'Rainy day',
      slots: [{ category: 'outerwear', garmentId: coat.id }],
      owner: me,
    } as unknown as Outfit);
    outfit.garments.set([coat]);
    const log = em.create(WearLog, {
      date: new Date('2026-02-01'),
      garment: coat,
      owner: me,
    } as unknown as WearLog);
    const trip = em.create(PackingList, { name: 'Hike', owner: me });
    em.persist(em.create(PackingItem, { list: trip, garment: coat }));
    await em.persistAndFlush([outfit, log, trip]);

    const zipPath = await backUp(source, me.id);
    await em.nativeDelete(WearLog, { owner: me.id });
    await em.nativeDelete(Outfit, { owner: me.id });
    await em.nativeDelete(PackingList, { owner: me.id });
    const result = await source.archive.restore(zipPath, me.id);
    expect(result).toMatchObject({ garments: 0, outfits: 1 });
    em.clear();
    const restored = await em.findOneOrFail(
      Outfit,
      { name: 'Rainy day' },
      { populate: ['garments'] },
    );
    expect(restored.slots?.[0].garmentId).toBe(coat.id);
    expect(restored.garments.getItems()).toHaveLength(1);
    expect(await em.count(WearLog, { owner: me.id })).toBe(1);
    expect(await em.count(PackingItem, { garment: coat.id })).toBe(1);

    // Somewhere the coat doesn't exist, the rest still restores.
    const target = await createInstall('target');
    expect(await target.archive.restore(zipPath)).toMatchObject({ outfits: 1 });
    expect(await counts(target)).toMatchObject({ Garment: 0, WearLog: 0 });
  });

  it('leaves nothing behind when the import fails', async () => {
    const zipPath = await backUp(source);
    const target = await createInstall('target');
    jest
      .spyOn(target.garments as any, 'importTagConfig')
      .mockRejectedValue(new Error('disk full'));

    await expect(target.archive.restore(zipPath)).rejects.toThrow('disk full');
    expect(Object.values(await counts(target)).every((n) => n === 0)).toBe(
      true,
    );
    expect(images(target)).toEqual([]);
  });

  it('restores the rest when a photo is missing or not an image', async () => {
    const zip = new yazl.ZipFile();
    const data = await source.garments.exportData();
    zip.addBuffer(Buffer.from(JSON.stringify(data)), 'wardrobe.json');
    zip.addBuffer(Buffer.from('<svg/>'), 'photos/front.webp');
    zip.end();
    const zipPath = path.join(root, 'partial.zip');
    fs.writeFileSync(zipPath, await buffer(zip.outputStream));

    const target = await createInstall('target');
    expect(await target.archive.restore(zipPath)).toMatchObject({
      garments: 2,
      photos: 0,
      missingPhotos: 2,
    });
    expect(images(target)).toEqual([]);
  });

  it('refuses incomplete and unrelated files', async () => {
    const whole = fs.readFileSync(await backUp(source));
    const cut = path.join(root, 'cut.zip');
    fs.writeFileSync(cut, whole.subarray(0, whole.length / 2));
    await expect(source.archive.restore(cut)).rejects.toThrow(
      BadRequestException,
    );

    const other = new yazl.ZipFile();
    other.addBuffer(Buffer.from('hello'), 'readme.txt');
    other.end();
    const otherPath = path.join(root, 'other.zip');
    fs.writeFileSync(otherPath, await buffer(other.outputStream));
    await expect(source.archive.restore(otherPath)).rejects.toThrow(
      'not a Raeve backup',
    );
    expect(await counts(source)).toEqual(FULL);
  });
});
