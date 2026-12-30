import { ForbiddenException } from '@nestjs/common';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { Test, TestingModule } from '@nestjs/testing';
import { GarmentService } from './garment.service';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { TagConfig } from '../dal/entity/tag-config.entity';
import { User } from '../dal/entity/user.entity';
import { SettingsService } from './settings.service';
import { WearLog } from '../dal/entity/wear-log.entity';
import { FileService } from '../file/file-service.abstract';
import { ProfileService } from '../profile/profile.service';
import { of } from 'rxjs';
import { Outfit } from '../dal/entity/outfit.entity';
import { PackingList } from '../dal/entity/packing-list.entity';

describe('GarmentService', () => {
  let service: GarmentService;
  let garmentRepo: any;
  let calendarRepo: any;
  let tagConfigRepo: any;
  let userRepo: any;
  let wearLogRepo: any;
  let fileService: any;
  let profileService: { isEnabled: jest.Mock };
  let packingListRepo: any;
  let outfitRepo: any;

  const mockEntityManager = {
    persistAndFlush: jest.fn(),
    flush: jest.fn(),
    removeAndFlush: jest.fn(),
    remove: jest.fn(),
    persist: jest.fn(),
    getRepository: jest.fn(),
    getReference: jest.fn((_entity, id) => ({ id })),
    transactional: jest.fn((work: (em: unknown) => unknown): unknown =>
      work(mockEntityManager),
    ),
  };

  beforeEach(async () => {
    garmentRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data, id: 1 })),
      getEntityManager: jest.fn(() => mockEntityManager),
    };
    calendarRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((data) => ({ ...data, id: 20 })),
    };
    packingListRepo = { find: jest.fn().mockResolvedValue([]) };
    outfitRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((data) => ({
        ...data,
        id: 10,
        garments: { set: jest.fn(), getItems: jest.fn(() => []) },
      })),
    };
    mockEntityManager.getRepository.mockImplementation((entity) =>
      entity === Outfit
        ? outfitRepo
        : entity === PackingList
          ? packingListRepo
          : undefined,
    );
    tagConfigRepo = {
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data, id: 1 })),
      getEntityManager: jest.fn(() => mockEntityManager),
    };
    userRepo = {
      findOneOrFail: jest.fn().mockResolvedValue({ id: 1 }),
      getReference: jest.fn((id) => ({ id })),
    };
    wearLogRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((data) => ({ ...data, id: 30 })),
      getEntityManager: jest.fn(() => mockEntityManager),
    };
    profileService = { isEnabled: jest.fn(() => false) };
    fileService = {
      storeImageFromFileUpload: jest.fn(),
      storeCutoutFromStream: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
      startTidying: jest.fn(),
      preferPieces: jest.fn().mockResolvedValue(undefined),
      allVersions: jest.fn((f) => [
        f,
        f.replace('.webp', '-nobg.webp'),
        f.replace('.webp', '-thumb.webp'),
      ]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GarmentService,
        { provide: getRepositoryToken(Garment), useValue: garmentRepo },
        { provide: getRepositoryToken(OutfitCalendar), useValue: calendarRepo },
        { provide: getRepositoryToken(TagConfig), useValue: tagConfigRepo },
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: getRepositoryToken(WearLog), useValue: wearLogRepo },
        { provide: FileService, useValue: fileService },
        { provide: SettingsService, useValue: { find: jest.fn() } },
        { provide: ProfileService, useValue: profileService },
      ],
    }).compile();

    service = module.get<GarmentService>(GarmentService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('wear logging', () => {
    it('logs a wear when none exists today', async () => {
      garmentRepo.findOne.mockResolvedValue({ id: 1, owner: null });
      wearLogRepo.findOne.mockResolvedValue(null);
      const result = await service.logWear(1);
      expect(result).toBe(true);
      expect(wearLogRepo.create).toHaveBeenCalled();
      expect(mockEntityManager.persistAndFlush).toHaveBeenCalled();
    });

    it('is idempotent per day', async () => {
      garmentRepo.findOne.mockResolvedValue({ id: 1, owner: null });
      wearLogRepo.findOne.mockResolvedValue({ id: 99 });
      const result = await service.logWear(1);
      expect(result).toBe(false);
      expect(wearLogRepo.create).not.toHaveBeenCalled();
    });

    it('takes back only the wears that person logged today', async () => {
      garmentRepo.findOne.mockResolvedValue({ id: 1, owner: { id: 7 } });
      wearLogRepo.nativeDelete = jest.fn();
      await service.undoWear(1, 7);
      const [where] = wearLogRepo.nativeDelete.mock.calls[0];
      expect(where).toMatchObject({ garment: 1, owner: 7 });
      expect(where.date.$gte.getTime()).toBeLessThanOrEqual(Date.now());
      expect(where.date.$lt.getTime()).toBeGreaterThan(Date.now());
    });

    it('sums calendar and ad-hoc wears in getWearInfo', async () => {
      const garment = { id: 1 };
      calendarRepo.find.mockResolvedValue([
        {
          wornAt: new Date('2026-01-01'),
          outfit: {
            unwrap: () => ({ garments: { getItems: () => [garment] } }),
          },
        },
      ]);
      wearLogRepo.find.mockResolvedValue([
        { garment, date: new Date('2026-02-01') },
        { garment, date: new Date('2026-03-01') },
      ]);
      const info = await service.getWearInfo(1);
      expect(info.count).toBe(3);
      expect(info.lastWornAt).toEqual(new Date('2026-03-01'));
    });
  });

  describe('findAll', () => {
    it('should find garments for authenticated user', async () => {
      garmentRepo.find.mockResolvedValue([{ id: 1, name: 'Shirt' }]);
      const result = await service.findAll(1);
      expect(garmentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ owner: { id: 1 } }),
        expect.any(Object),
      );
      expect(result).toHaveLength(1);
    });

    it('should find garments with no owner when no userId', async () => {
      garmentRepo.find.mockResolvedValue([]);
      await service.findAll(undefined);
      expect(garmentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ owner: null }),
        expect.any(Object),
      );
    });

    it('should filter by category', async () => {
      garmentRepo.find.mockResolvedValue([]);
      await service.findAll(1, { category: 'tops' });
      expect(garmentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ category: 'tops', owner: { id: 1 } }),
        expect.any(Object),
      );
    });

    it('matches every search word against any detail', async () => {
      garmentRepo.find.mockResolvedValue([
        { id: 1, name: 'Cotton tee', category: 'tops', color: 'white' },
        { id: 2, name: 'Cotton tee', category: 'tops', color: 'black' },
        {
          id: 3,
          name: 'Coat',
          category: 'outerwear',
          tags: { season: ['winter'] },
        },
      ]);
      const ids = async (keyword: string) =>
        (await service.findAll(1, { keyword })).map((g) => g.id);
      expect(await ids('White COTTON')).toEqual([1]);
      expect(await ids('winter')).toEqual([3]);
      expect(await ids('tops')).toEqual([2, 1]);
      expect(await ids('100%')).toEqual([]);
    });

    it('should post-filter by tag', async () => {
      garmentRepo.find.mockResolvedValue([
        { id: 1, tags: { style: ['casual'] } },
        { id: 2, tags: { style: ['formal'] } },
        { id: 3, tags: null },
      ]);
      const result = await service.findAll(1, { tag: 'casual' });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(1);
    });
  });

  describe('findOne', () => {
    it('should return garment for valid owner', async () => {
      garmentRepo.findOne.mockResolvedValue({
        id: 1,
        owner: { id: 1 },
      });
      const result = await service.findOne(1, 1);
      expect(result.id).toBe(1);
    });

    it('should throw NotFoundException for missing garment', async () => {
      garmentRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(999, 1)).rejects.toThrow(
        'Garment not found',
      );
    });

    it('should throw ForbiddenException for wrong owner', async () => {
      garmentRepo.findOne.mockResolvedValue({
        id: 1,
        owner: { id: 2 },
      });
      await expect(service.findOne(1, 1)).rejects.toThrow();
    });

    it('should throw ForbiddenException when no-auth mode and garment has owner', async () => {
      garmentRepo.findOne.mockResolvedValue({
        id: 1,
        owner: { id: 1 },
      });
      await expect(service.findOne(1, undefined)).rejects.toThrow();
    });
  });

  describe('create', () => {
    it('should create a garment without photo', async () => {
      const dto = { category: 'tops', name: 'T-Shirt' };
      await service.create(dto);
      expect(garmentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ category: 'tops', name: 'T-Shirt' }),
      );
      expect(mockEntityManager.persistAndFlush).toHaveBeenCalled();
    });

    it('should create a garment with owner in auth mode', async () => {
      const dto = { category: 'tops' };
      await service.create(dto, 1);
      expect(userRepo.getReference).toHaveBeenCalledWith(1, {
        wrapped: true,
      });
    });

    it('stores original and background-removed photos under one generated name', async () => {
      const photo = { fileName: 'generated.webp' };
      const photo$ = of({ original: true }) as any;
      const nobgPhoto$ = of({ processed: true }) as any;
      fileService.storeImageFromFileUpload.mockResolvedValue(photo);

      await service.create(
        { category: 'outerwear', photo$, nobgPhoto$ },
        undefined,
      );

      const generatedName =
        fileService.storeImageFromFileUpload.mock.calls[0][2];
      expect(generatedName).toMatch(/\.webp$/);
      expect(fileService.storeCutoutFromStream).toHaveBeenCalledWith(
        { processed: true },
        generatedName,
      );
      expect(garmentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ photo }),
      );
    });
  });

  describe('multi-photo upload', () => {
    const makeStream = (fieldname: string) => ({
      fieldname,
      resume: jest.fn(),
    });

    it('stores several photos and pairs each nobg with its original', async () => {
      let counter = 0;
      fileService.storeImageFromFileUpload.mockImplementation(
        (_obs: any, _userId: any, name: string) =>
          Promise.resolve({ id: ++counter, fileName: name }),
      );
      const files$ = of(
        makeStream('photo0'),
        makeStream('nobgPhoto0'),
        makeStream('photo1'),
      ) as any;

      await service.createFromMultipart(
        Promise.resolve({ category: 'tops' }),
        files$,
        undefined,
      );

      expect(fileService.storeImageFromFileUpload).toHaveBeenCalledTimes(2);
      const photo0Name = fileService.storeImageFromFileUpload.mock.calls[0][2];
      expect(fileService.storeCutoutFromStream).toHaveBeenCalledWith(
        expect.anything(),
        photo0Name,
      );
      expect(garmentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          photo: expect.objectContaining({ id: 1, fileName: photo0Name }),
        }),
      );
    });

    it('drains unknown upload fields so busboy does not deadlock', async () => {
      const junk = makeStream('avatar');
      await service.createFromMultipart(
        Promise.resolve({ category: 'tops' }),
        of(junk) as any,
        undefined,
      );
      expect(junk.resume).toHaveBeenCalled();
      expect(fileService.storeImageFromFileUpload).not.toHaveBeenCalled();
    });

    it('treats unindexed photo/nobgPhoto fields as slot 0', async () => {
      fileService.storeImageFromFileUpload.mockImplementation(
        (_o: any, _u: any, name: string) =>
          Promise.resolve({ id: 1, fileName: name }),
      );
      await service.createFromMultipart(
        Promise.resolve({ category: 'tops' }),
        of(makeStream('photo'), makeStream('nobgPhoto')) as any,
        undefined,
      );
      expect(fileService.storeImageFromFileUpload).toHaveBeenCalledTimes(1);
      const name = fileService.storeImageFromFileUpload.mock.calls[0][2];
      expect(fileService.storeCutoutFromStream).toHaveBeenCalledWith(
        expect.anything(),
        name,
      );
    });

    it('appends uploaded photos to a garment and fills a missing cover', async () => {
      const garment = {
        id: 5,
        owner: null,
        photo: undefined as any,
        photos: { getItems: () => [], isInitialized: () => true },
      };
      garmentRepo.findOne.mockResolvedValue(garment);
      fileService.storeImageFromFileUpload.mockImplementation(
        (_o: any, _u: any, name: string) =>
          Promise.resolve({ id: 7, fileName: name }),
      );

      await service.addPhotos(5, of(makeStream('photo0')) as any, undefined);

      expect(garment.photo).toEqual(expect.objectContaining({ id: 7 }));
      expect(mockEntityManager.flush).toHaveBeenCalled();
    });
  });

  describe('gallery + photo management', () => {
    const buildGarment = (photo: any, extra: any[]) => ({
      id: 3,
      owner: null,
      photo,
      photos: {
        isInitialized: () => true,
        getItems: () => extra,
        remove: jest.fn(),
      },
    });

    it('buildGallery lists the cover first and dedupes', () => {
      const cover = { id: 1, fileName: 'a.webp' };
      const back = { id: 2, fileName: 'b.webp' };
      const gallery = service.buildGallery(
        buildGarment(cover, [cover, back]) as any,
      );
      expect(gallery.map((f) => f.id)).toEqual([1, 2]);
    });

    it('setCoverPhoto promotes a gallery photo to cover', async () => {
      const cover = { id: 1, fileName: 'a.webp' };
      const back = { id: 2, fileName: 'b.webp' };
      const garment = buildGarment(cover, [cover, back]);
      garmentRepo.findOne.mockResolvedValue(garment);
      await service.setCoverPhoto(3, 2, undefined);
      expect(garment.photo).toBe(back);
      expect(mockEntityManager.flush).toHaveBeenCalled();
    });

    it('deletePhoto reassigns the cover and deletes its file variants', async () => {
      const cover = { id: 1, fileName: 'a.webp' };
      const back = { id: 2, fileName: 'b.webp' };
      const garment = buildGarment(cover, [cover, back]);
      garmentRepo.findOne.mockResolvedValue(garment);
      await service.deletePhoto(3, 1, undefined);
      expect(garment.photo).toBe(back);
      expect(mockEntityManager.remove).toHaveBeenCalledWith(cover);
      expect(fileService.delete).toHaveBeenCalledWith('a.webp');
      expect(fileService.delete).toHaveBeenCalledWith('a-nobg.webp');
      expect(fileService.delete).toHaveBeenCalledWith('a-thumb.webp');
    });

    it('remove deletes the garment and every photo file', async () => {
      const cover = { id: 1, fileName: 'a.webp' };
      const back = { id: 2, fileName: 'b.webp' };
      const garment = buildGarment(cover, [cover, back]);
      garmentRepo.findOne.mockResolvedValue(garment);
      await service.remove(3, undefined);
      expect(garment.photo).toBeUndefined();
      expect(mockEntityManager.remove).toHaveBeenCalledWith(cover);
      expect(mockEntityManager.remove).toHaveBeenCalledWith(back);
      expect(mockEntityManager.removeAndFlush).toHaveBeenCalledWith(garment);
      expect(fileService.delete).toHaveBeenCalledWith('a.webp');
      expect(fileService.delete).toHaveBeenCalledWith('b.webp');
    });
  });

  describe('bulkAction', () => {
    it('returns 0 and skips the query when no ids are given', async () => {
      const res = await service.bulkAction([], 'status', undefined, {
        value: 'laundry',
      });
      expect(res.affected).toBe(0);
      expect(garmentRepo.find).not.toHaveBeenCalled();
    });

    it('scopes the selection to the owner', async () => {
      garmentRepo.find.mockResolvedValue([{ id: 1, wishlist: false }]);
      await service.bulkAction([1, 2], 'wishlist_add', 7, {});
      expect(garmentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ id: { $in: [1, 2] }, owner: { id: 7 } }),
        expect.any(Object),
      );
    });

    it('sets status on every selected garment', async () => {
      const gs = [
        { id: 1, status: 'available' },
        { id: 2, status: 'available' },
      ];
      garmentRepo.find.mockResolvedValue(gs);
      const res = await service.bulkAction([1, 2], 'status', undefined, {
        value: 'laundry',
      });
      expect(gs.every((g) => g.status === 'laundry')).toBe(true);
      expect(res.affected).toBe(2);
      expect(mockEntityManager.flush).toHaveBeenCalled();
    });

    it('rejects an invalid status value', async () => {
      garmentRepo.find.mockResolvedValue([{ id: 1, status: 'available' }]);
      await expect(
        service.bulkAction([1], 'status', undefined, { value: 'nope' }),
      ).rejects.toThrow();
    });

    it('adds and removes the wishlist flag in bulk', async () => {
      const gs = [{ id: 1, wishlist: false }];
      garmentRepo.find.mockResolvedValue(gs);
      await service.bulkAction([1], 'wishlist_add', undefined, {});
      expect(gs[0].wishlist).toBe(true);
      await service.bulkAction([1], 'wishlist_remove', undefined, {});
      expect(gs[0].wishlist).toBe(false);
    });

    it('adds a normalized tag under a category', async () => {
      const gs: any[] = [{ id: 1, tags: { style: ['casual'] } }];
      garmentRepo.find.mockResolvedValue(gs);
      await service.bulkAction([1], 'tag_add', undefined, {
        tagCategory: 'style',
        tagValue: 'Smart Casual',
      });
      expect(gs[0].tags.style).toContain('smart-casual');
      expect(gs[0].tags.style).toContain('casual');
    });

    it('removes a tag and clears the category when empty', async () => {
      const gs: any[] = [{ id: 1, tags: { style: ['casual'] } }];
      garmentRepo.find.mockResolvedValue(gs);
      await service.bulkAction([1], 'tag_remove', undefined, {
        tagCategory: 'style',
        tagValue: 'casual',
      });
      expect(gs[0].tags).toBeUndefined();
    });

    it('rejects an unknown action', async () => {
      garmentRepo.find.mockResolvedValue([{ id: 1 }]);
      await expect(
        service.bulkAction([1], 'explode', undefined, {}),
      ).rejects.toThrow();
    });

    it('bulk deletes garments and their photo files', async () => {
      const cover = { id: 10, fileName: 'x.webp' };
      const g: any = {
        id: 1,
        photo: cover,
        photos: { isInitialized: () => true, getItems: () => [cover] },
      };
      garmentRepo.find.mockResolvedValue([g]);
      await service.bulkAction([1], 'delete', undefined, {});
      expect(g.photo).toBeUndefined();
      expect(mockEntityManager.remove).toHaveBeenCalledWith(cover);
      expect(mockEntityManager.remove).toHaveBeenCalledWith(g);
      expect(fileService.delete).toHaveBeenCalledWith('x.webp');
    });
  });

  describe('duplicate detection', () => {
    it('flags a garment with the same category, brand, colour and size', async () => {
      garmentRepo.find.mockResolvedValue([
        {
          id: 9,
          category: 'tops',
          brand: 'Nike',
          color: 'black',
          size: 'Medium',
          name: 'Tee',
        },
      ]);
      const dup = await service.findDuplicate(
        { category: 'Tops', brand: 'nike', color: 'black', size: 'M' },
        undefined,
      );
      expect(dup?.id).toBe(9);
    });

    it('does not flag a merely-shared category', async () => {
      garmentRepo.find.mockResolvedValue([{ id: 9, category: 'tops' }]);
      const dup = await service.findDuplicate({ category: 'tops' }, undefined);
      expect(dup).toBeNull();
    });

    it('flags a very similar name across categories', async () => {
      garmentRepo.find.mockResolvedValue([
        { id: 9, category: 'tops', name: 'Black Linen Blazer' },
      ]);
      const dup = await service.findDuplicate(
        { category: 'outerwear', name: 'black linen blazer' },
        undefined,
      );
      expect(dup?.id).toBe(9);
    });

    it('does not flag clearly different names', async () => {
      garmentRepo.find.mockResolvedValue([
        { id: 9, category: 'tops', name: 'Red Hoodie' },
      ]);
      const dup = await service.findDuplicate(
        { category: 'tops', name: 'Blue Jeans' },
        undefined,
      );
      expect(dup).toBeNull();
    });
  });

  describe('createFromMultipartWithDedup', () => {
    const makeStream = (fieldname: string) => ({
      fieldname,
      resume: jest.fn(),
    });

    it('rolls back photos and returns the duplicate when unconfirmed', async () => {
      const stored = { id: 50, fileName: 'p.webp' };
      fileService.storeImageFromFileUpload.mockResolvedValue(stored);
      garmentRepo.find.mockResolvedValue([
        { id: 9, category: 'tops', name: 'Tee' },
      ]);

      const result = await service.createFromMultipartWithDedup(
        Promise.resolve({
          dto: { category: 'tops', name: 'tee' },
          confirmDuplicate: false,
        }),
        of(makeStream('photo0')) as any,
        undefined,
      );

      expect(result.duplicate?.id).toBe(9);
      expect(result.garment).toBeUndefined();
      expect(mockEntityManager.remove).toHaveBeenCalledWith(stored);
      expect(fileService.delete).toHaveBeenCalledWith('p.webp');
    });

    it('creates the garment when the duplicate is confirmed', async () => {
      fileService.storeImageFromFileUpload.mockResolvedValue({
        id: 51,
        fileName: 'q.webp',
      });
      garmentRepo.find.mockResolvedValue([
        { id: 9, category: 'tops', name: 'Tee' },
      ]);

      const result = await service.createFromMultipartWithDedup(
        Promise.resolve({
          dto: { category: 'tops', name: 'tee' },
          confirmDuplicate: true,
        }),
        of(makeStream('photo0')) as any,
        undefined,
      );

      expect(result.garment).toBeDefined();
      expect(result.duplicate).toBeUndefined();
      expect(garmentRepo.create).toHaveBeenCalled();
    });

    it('creates the garment when there is no duplicate', async () => {
      fileService.storeImageFromFileUpload.mockResolvedValue({
        id: 52,
        fileName: 'r.webp',
      });
      garmentRepo.find.mockResolvedValue([]);

      const result = await service.createFromMultipartWithDedup(
        Promise.resolve({
          dto: { category: 'shoes' },
          confirmDuplicate: false,
        }),
        of(makeStream('photo0')) as any,
        undefined,
      );

      expect(result.garment).toBeDefined();
      expect(result.duplicate).toBeUndefined();
    });
  });

  describe('resolveCategoryLabel', () => {
    const mockI18n = {
      t: jest.fn((key: string) =>
        key.replace('lang.CATEGORY_', '').toLowerCase(),
      ),
    } as any;

    it('should resolve enum category label', () => {
      service.resolveCategoryLabel('tops', mockI18n);
      expect(mockI18n.t).toHaveBeenCalledWith('lang.CATEGORY_TOPS');
    });

    it('should return custom category as-is', () => {
      const label = service.resolveCategoryLabel('Athleisure Wear', mockI18n);
      expect(label).toBe('Athleisure Wear');
    });
  });

  describe('getTagSuggestions', () => {
    it("includes the garment's own tags that are not in the saved list", async () => {
      tagConfigRepo.findOne.mockResolvedValue({
        tags: { style: ['formal', 'casual'] },
      });

      const result = await service.getTagSuggestions(1, {
        style: ['workwear', 'casual'],
      });

      expect(result.style).toEqual(['casual', 'formal', 'workwear']);
    });
  });

  describe('getOrCreateTagConfig', () => {
    it('should return existing config', async () => {
      const existing = { id: 1, tags: { style: ['casual'] } };
      tagConfigRepo.findOne.mockResolvedValue(existing);
      const result = await service.getOrCreateTagConfig(1);
      expect(result).toBe(existing);
    });

    it('should create config with defaults when not found', async () => {
      tagConfigRepo.findOne.mockResolvedValue(null);
      await service.getOrCreateTagConfig(1);
      expect(tagConfigRepo.create).toHaveBeenCalled();
      expect(mockEntityManager.persistAndFlush).toHaveBeenCalled();
    });
  });

  describe('getWearCount', () => {
    it('should count calendar entries where worn', async () => {
      const outfit = {
        unwrap: () => ({ garments: { getItems: () => [{ id: 1 }] } }),
      };
      calendarRepo.find.mockResolvedValue([
        { id: 1, outfit, wornAt: new Date('2026-01-01') },
        { id: 2, outfit, wornAt: new Date('2026-01-02') },
      ]);
      const count = await service.getWearCount(1);
      expect(count).toBe(2);
    });

    it('should return 0 for unworn garment', async () => {
      calendarRepo.find.mockResolvedValue([]);
      const count = await service.getWearCount(999);
      expect(count).toBe(0);
    });
  });

  describe('findAvailableFilters', () => {
    it('should aggregate brands, sizes, categories, and tags', async () => {
      garmentRepo.find.mockResolvedValue([
        {
          category: 'tops',
          brand: 'Nike',
          size: 'Medium',
          color: 'blue',
          tags: { style: ['casual'] },
        },
        {
          category: 'bottoms',
          brand: 'Adidas',
          size: 'Large',
          color: 'black',
          tags: { style: ['formal'] },
        },
        {
          category: 'tops',
          brand: 'Nike',
          size: 'Medium',
          color: 'red',
          tags: null,
        },
      ]);
      const filters = await service.findAvailableFilters(1);
      expect(filters.brands).toEqual(['Adidas', 'Nike']);
      expect(filters.categories).toEqual(['bottoms', 'tops']);
      expect(filters.tags).toContain('casual');
      expect(filters.tags).toContain('formal');
    });
  });

  describe('getStatistics', () => {
    it('should return aggregate statistics', async () => {
      garmentRepo.find.mockResolvedValue([
        {
          id: 1,
          category: 'tops',
          color: 'blue',
          purchasePrice: 50,
          photo: null,
        },
        {
          id: 2,
          category: 'tops',
          color: 'red',
          purchasePrice: 30,
          photo: null,
        },
        {
          id: 3,
          category: 'bottoms',
          color: 'blue',
          purchasePrice: null,
          photo: null,
        },
      ]);
      calendarRepo.find.mockResolvedValue([]);

      const stats = await service.getStatistics(1);
      expect(stats.totalGarments).toBe(3);
      expect(stats.totalValue).toBe(80);
      expect(stats.categoryBreakdown).toHaveLength(2);
      expect(stats.categoryBreakdown[0].category).toBe('tops');
      expect(stats.categoryBreakdown[0].count).toBe(2);
      expect(stats.colorDistribution).toHaveLength(2);
      expect(stats.neverWorn).toBe(3);
      expect(stats.totalWears).toBe(0);
    });
  });

  describe('importData', () => {
    it('restores garment links and calendar entries from a v2 backup', async () => {
      garmentRepo.create.mockImplementation((data) => ({ ...data, id: 1 }));

      const result = await service.importData(
        {
          version: 2,
          exportedAt: '2026-07-12T00:00:00.000Z',
          garments: [{ name: 'Black top', category: 'tops' }],
          outfits: [
            {
              name: 'Dinner',
              slots: [{ category: 'tops', garmentIndex: 0 }],
            },
          ],
          calendarEntries: [
            {
              date: '2026-07-14T00:00:00.000Z',
              outfitIndex: 0,
              wornAt: '2026-07-14T18:00:00.000Z',
            },
          ],
        },
        1,
      );

      expect(result).toEqual({
        garments: 1,
        outfits: 1,
        calendarEntries: 1,
        alreadyPresent: 0,
      });
      const outfit = outfitRepo.create.mock.results[0].value;
      const garment = garmentRepo.create.mock.results[0].value;
      expect(outfit.garments.set).toHaveBeenCalledWith([garment]);
      expect(calendarRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          date: new Date('2026-07-14T00:00:00.000Z'),
          wornAt: new Date('2026-07-14T18:00:00.000Z'),
        }),
      );
    });
  });

  it('removes uploaded photos when the garment is not found', async () => {
    fileService.storeImageFromFileUpload.mockResolvedValue({
      id: 5,
      fileName: 'a.webp',
    });
    garmentRepo.findOne.mockResolvedValue(null);
    await expect(
      service.addPhotos(99, of({ fieldname: 'photo0' } as any)),
    ).rejects.toThrow('Garment not found');
    expect(fileService.delete).toHaveBeenCalledWith('a.webp');
  });

  describe('shared garments', () => {
    const shared = { id: 5, shared: true, owner: { id: 2 } };

    beforeEach(() => {
      profileService.isEnabled.mockReturnValue(true);
    });

    it('opens a garment another profile shared, but not a private one', async () => {
      garmentRepo.findOne.mockResolvedValue(shared);
      await expect(service.findOne(5, 1)).resolves.toBe(shared);

      garmentRepo.findOne.mockResolvedValue({ ...shared, shared: false });
      await expect(service.findOne(5, 1)).rejects.toThrow(ForbiddenException);
    });

    it('never crosses login accounts', async () => {
      profileService.isEnabled.mockReturnValue(false);
      garmentRepo.findOne.mockResolvedValue(shared);
      await expect(service.findOne(5, 1)).rejects.toThrow(ForbiddenException);
      expect(service.visibleTo(1)).toEqual({
        owner: { id: 1 },
        goneAt: null,
      });
    });

    it('lets only the owner delete or stop sharing', async () => {
      const garment = { ...shared };
      garmentRepo.findOne.mockResolvedValue(garment);
      await expect(service.remove(5, 1)).rejects.toThrow(ForbiddenException);

      await service.update(5, { shared: false }, 1);
      expect(garment.shared).toBe(true);
      await service.update(5, { shared: false }, 2);
      expect(garment.shared).toBe(false);
    });

    it('limits bulk delete to garments the person owns', async () => {
      await service.bulkAction([5], 'delete', 1);
      expect(garmentRepo.find).toHaveBeenCalledWith(
        { id: { $in: [5] }, owner: { id: 1 }, goneAt: null },
        expect.any(Object),
      );
    });
  });
});
