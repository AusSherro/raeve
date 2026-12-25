import { getRepositoryToken } from '@mikro-orm/nestjs';
import { Test, TestingModule } from '@nestjs/testing';
import { OutfitService } from './outfit.service';
import { Outfit } from '../dal/entity/outfit.entity';
import { Garment } from '../dal/entity/garment.entity';
import { User } from '../dal/entity/user.entity';
import { GarmentService } from './garment.service';

describe('OutfitService', () => {
  let service: OutfitService;
  let outfitRepo: any;
  let garmentRepo: any;
  let userRepo: any;

  const mockEntityManager = {
    persistAndFlush: jest.fn(),
    flush: jest.fn(),
    removeAndFlush: jest.fn(),
  };

  beforeEach(async () => {
    outfitRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((data) => ({
        ...data,
        id: 1,
        garments: { set: jest.fn(), getItems: jest.fn(() => []) },
      })),
      getEntityManager: jest.fn(() => mockEntityManager),
    };
    garmentRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    userRepo = {
      findOneOrFail: jest.fn().mockResolvedValue({ id: 1 }),
      getReference: jest.fn((id) => ({ id })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OutfitService,
        { provide: getRepositoryToken(Outfit), useValue: outfitRepo },
        { provide: getRepositoryToken(Garment), useValue: garmentRepo },
        { provide: getRepositoryToken(User), useValue: userRepo },
        {
          provide: GarmentService,
          useValue: {
            resolveCategoryLabel: jest.fn((cat) => cat),
            withVisibility: jest.fn((where, id?: number) => ({
              ...where,
              owner: id != null ? { id } : null,
            })),
          },
        },
      ],
    }).compile();

    service = module.get<OutfitService>(OutfitService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should find outfits for authenticated user', async () => {
      await service.findAll(1);
      expect(outfitRepo.find).toHaveBeenCalledWith(
        { owner: { id: 1 } },
        expect.any(Object),
      );
    });

    it('should find ownerless outfits in no-auth mode', async () => {
      await service.findAll(undefined);
      expect(outfitRepo.find).toHaveBeenCalledWith(
        { owner: null },
        expect.any(Object),
      );
    });
  });

  describe('findOne', () => {
    it('should throw NotFoundException for missing outfit', async () => {
      outfitRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(999, 1)).rejects.toThrow('Outfit not found');
    });

    it('should throw ForbiddenException for wrong owner', async () => {
      outfitRepo.findOne.mockResolvedValue({ id: 1, owner: { id: 2 } });
      await expect(service.findOne(1, 1)).rejects.toThrow();
    });
  });

  describe('create', () => {
    it('should create outfit with slots and garments', async () => {
      garmentRepo.find.mockResolvedValue([{ id: 1 }, { id: 2 }]);
      const dto = {
        name: 'Work Look',
        slots: [
          { category: 'tops', garmentId: 1 },
          { category: 'bottoms', garmentId: 2 },
        ],
      };
      await service.create(dto, 1);
      expect(outfitRepo.create).toHaveBeenCalled();
      expect(userRepo.getReference).toHaveBeenCalledWith(1, {
        wrapped: true,
      });
      expect(mockEntityManager.persistAndFlush).toHaveBeenCalled();
    });

    it('should create outfit without owner in no-auth mode', async () => {
      const dto = { name: 'Casual' };
      await service.create(dto);
      expect(userRepo.findOneOrFail).not.toHaveBeenCalled();
    });
  });

  describe('parseSlotsFromBody', () => {
    it('should parse single values', () => {
      const slots = service.parseSlotsFromBody('tops', '1');
      expect(slots).toEqual([{ category: 'tops', garmentId: 1 }]);
    });

    it('should parse arrays', () => {
      const slots = service.parseSlotsFromBody(['tops', 'bottoms'], ['1', '2']);
      expect(slots).toEqual([
        { category: 'tops', garmentId: 1 },
        { category: 'bottoms', garmentId: 2 },
      ]);
    });

    it('should handle missing garmentId', () => {
      const slots = service.parseSlotsFromBody(['tops'], []);
      expect(slots).toEqual([{ category: 'tops', garmentId: null }]);
    });

    it('should handle undefined inputs', () => {
      const slots = service.parseSlotsFromBody(undefined, undefined);
      expect(slots).toEqual([]);
    });
  });

  describe('buildRow', () => {
    const mockI18n = {
      t: jest.fn((key: string) => key),
    } as any;

    it('should build row with no selection (index 0)', () => {
      const items = [
        { id: 1, name: 'Shirt', photo: { fileName: 'a.webp' } },
      ] as any;
      const row = service.buildRow('tops', items, 0, mockI18n);
      expect(row.value).toBe('tops');
      expect(row.garmentCount).toBe(1);
      expect(row.currentIndex).toBe(0);
      expect(row.currentGarment).toBeNull();
    });

    it('should build row with selection (index 1)', () => {
      const items = [
        {
          id: 1,
          name: 'Shirt',
          photo: { fileName: 'a.webp' },
          brand: 'Nike',
          color: 'blue',
          size: 'M',
          notes: null,
        },
      ] as any;
      const row = service.buildRow('tops', items, 1, mockI18n);
      expect(row.currentIndex).toBe(1);
      expect(row.currentGarment).not.toBeNull();
      expect(row.currentGarment!.id).toBe(1);
    });
  });

  it('only links garments the user owns', async () => {
    garmentRepo.find.mockResolvedValue([]);
    const slots = [{ category: 'tops', garmentId: 7 }];
    await service.create({ slots }, 1);
    expect(garmentRepo.find).toHaveBeenLastCalledWith({
      id: { $in: [7] },
      owner: { id: 1 },
    });
    await service.create({ slots });
    expect(garmentRepo.find).toHaveBeenLastCalledWith({
      id: { $in: [7] },
      owner: null,
    });
  });
});
