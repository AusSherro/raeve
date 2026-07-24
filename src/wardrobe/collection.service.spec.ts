import { getRepositoryToken } from '@mikro-orm/nestjs';
import { Test, TestingModule } from '@nestjs/testing';
import { CollectionService } from './collection.service';
import { Collection } from '../dal/entity/collection.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { User } from '../dal/entity/user.entity';

describe('CollectionService', () => {
  let service: CollectionService;
  let collectionRepo: any;
  let outfitRepo: any;
  let userRepo: any;

  const mockEntityManager = {
    persistAndFlush: jest.fn(),
    flush: jest.fn(),
    removeAndFlush: jest.fn(),
  };

  beforeEach(async () => {
    collectionRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((data) => ({
        ...data,
        id: 1,
        outfits: { set: jest.fn(), getItems: jest.fn(() => []) },
      })),
      getEntityManager: jest.fn(() => mockEntityManager),
    };
    outfitRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    userRepo = {
      findOneOrFail: jest.fn().mockResolvedValue({ id: 1 }),
      getReference: jest.fn((id) => ({ id })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CollectionService,
        { provide: getRepositoryToken(Collection), useValue: collectionRepo },
        { provide: getRepositoryToken(Outfit), useValue: outfitRepo },
        { provide: getRepositoryToken(User), useValue: userRepo },
      ],
    }).compile();

    service = module.get<CollectionService>(CollectionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should find collections for authenticated user', async () => {
      await service.findAll(1);
      expect(collectionRepo.find).toHaveBeenCalledWith(
        { owner: { id: 1 } },
        expect.any(Object),
      );
    });

    it('should find ownerless collections in no-auth mode', async () => {
      await service.findAll(undefined);
      expect(collectionRepo.find).toHaveBeenCalledWith(
        { owner: null },
        expect.any(Object),
      );
    });
  });

  describe('findOne', () => {
    it('should throw NotFoundException for missing collection', async () => {
      collectionRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(999, 1)).rejects.toThrow(
        'Collection not found',
      );
    });

    it('should throw ForbiddenException for wrong owner', async () => {
      collectionRepo.findOne.mockResolvedValue({ id: 1, owner: { id: 2 } });
      await expect(service.findOne(1, 1)).rejects.toThrow();
    });
  });

  describe('create', () => {
    it('should create collection with outfits', async () => {
      outfitRepo.find.mockResolvedValue([{ id: 1 }, { id: 2 }]);
      await service.create({ name: 'Work Week', outfitIds: [1, 2] }, 1);
      expect(collectionRepo.create).toHaveBeenCalled();
      expect(userRepo.getReference).toHaveBeenCalledWith(1, {
        wrapped: true,
      });
      expect(mockEntityManager.persistAndFlush).toHaveBeenCalled();
    });

    it('should create collection without owner in no-auth mode', async () => {
      await service.create({ name: 'Travel' });
      expect(userRepo.findOneOrFail).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should remove owned collection', async () => {
      collectionRepo.findOne.mockResolvedValue({
        id: 1,
        owner: { id: 1 },
      });
      await service.remove(1, 1);
      expect(mockEntityManager.removeAndFlush).toHaveBeenCalled();
    });
  });
});
