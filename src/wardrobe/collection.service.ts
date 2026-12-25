import { EntityRepository, wrap } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Collection } from '../dal/entity/collection.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { User } from '../dal/entity/user.entity';

@Injectable()
export class CollectionService {
  private readonly logger = new Logger(CollectionService.name);

  constructor(
    @InjectRepository(Collection)
    private readonly collectionRepository: EntityRepository<Collection>,
    @InjectRepository(Outfit)
    private readonly outfitRepository: EntityRepository<Outfit>,
    @InjectRepository(User)
    private readonly userRepository: EntityRepository<User>,
  ) {}

  async findAll(userId?: number): Promise<Collection[]> {
    const where = userId != null ? { owner: { id: userId } } : { owner: null };
    return this.collectionRepository.find(where, {
      populate: ['outfits', 'outfits.garments', 'outfits.garments.photo'],
    });
  }

  async findOne(id: number, userId?: number): Promise<Collection> {
    const collection = await this.collectionRepository.findOne(id, {
      populate: ['outfits', 'outfits.garments', 'outfits.garments.photo'],
    });
    if (!collection) throw new NotFoundException('Collection not found');
    if (userId != null) {
      if (collection.owner?.id !== userId) throw new ForbiddenException();
    } else {
      if (collection.owner != null) throw new ForbiddenException();
    }
    return collection;
  }

  async create(
    dto: { name: string; description?: string; outfitIds?: number[] },
    userId?: number,
  ): Promise<Collection> {
    const collection = this.collectionRepository.create({
      name: dto.name,
      description: dto.description,
    });

    if (dto.outfitIds?.length) {
      const outfits = await this.outfitRepository.find({
        id: { $in: dto.outfitIds },
        owner: userId != null ? { id: userId } : null,
      });
      collection.outfits.set(outfits);
    }

    if (userId != null) {
      collection.owner = this.userRepository.getReference(userId, {
        wrapped: true,
      });
    }

    await this.collectionRepository
      .getEntityManager()
      .persistAndFlush(collection);
    return collection;
  }

  async update(
    id: number,
    dto: { name?: string; description?: string; outfitIds?: number[] },
    userId?: number,
  ): Promise<Collection> {
    const collection = await this.findOne(id, userId);

    wrap(collection).assign({
      name: dto.name ?? collection.name,
      description: dto.description ?? collection.description,
    });

    if (dto.outfitIds !== undefined) {
      const outfits = await this.outfitRepository.find({
        id: { $in: dto.outfitIds },
        owner: userId != null ? { id: userId } : null,
      });
      collection.outfits.set(outfits);
    }

    await this.collectionRepository.getEntityManager().flush();
    return collection;
  }

  async remove(id: number, userId?: number): Promise<void> {
    const collection = await this.findOne(id, userId);
    await this.collectionRepository
      .getEntityManager()
      .removeAndFlush(collection);
  }
}
