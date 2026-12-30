import { EntityRepository, wrap } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { I18nContext } from 'nestjs-i18n';
import { Garment } from '../dal/entity/garment.entity';
import { Outfit, OutfitSlot } from '../dal/entity/outfit.entity';
import { User } from '../dal/entity/user.entity';
import { normalizeCategory } from './garment-category.enum';
import { byWearingOrder } from './garment-presentation';
import { GarmentService } from './garment.service';
import { CreateOutfitDto } from './dto/create-outfit.dto';
import { UpdateOutfitDto } from './dto/update-outfit.dto';

@Injectable()
export class OutfitService {
  constructor(
    @InjectRepository(Outfit)
    private readonly outfitRepository: EntityRepository<Outfit>,
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    @InjectRepository(User)
    private readonly userRepository: EntityRepository<User>,
    private readonly garmentService: GarmentService,
  ) {}

  async findAll(userId?: number): Promise<Outfit[]> {
    if (userId != null) {
      return this.outfitRepository.find(
        { owner: { id: userId } },
        { populate: ['garments', 'garments.photo'], orderBy: { id: 'DESC' } },
      );
    }
    // AUTH_ENABLED=false: only return outfits that belong to no user
    return this.outfitRepository.find(
      { owner: null },
      { populate: ['garments', 'garments.photo'], orderBy: { id: 'DESC' } },
    );
  }

  /** This person's newest outfits that use a garment. */
  async findUsing(
    garmentId: number,
    userId?: number,
    limit = 6,
  ): Promise<Outfit[]> {
    const outfits = await this.outfitRepository.find(
      {
        owner: userId != null ? { id: userId } : null,
        garments: { id: garmentId },
      },
      { orderBy: { id: 'DESC' }, limit },
    );
    // Loaded separately, because the filter above would hide the other pieces.
    await this.outfitRepository
      .getEntityManager()
      .populate(outfits, ['garments', 'garments.photo']);
    return outfits;
  }

  async findOne(id: number, userId?: number): Promise<Outfit> {
    const outfit = await this.outfitRepository.findOne(id, {
      populate: ['garments', 'garments.photo'],
    });
    if (!outfit) throw new NotFoundException('Outfit not found');
    if (userId != null) {
      // auth mode: must be the owner
      if (outfit.owner?.id !== userId) throw new ForbiddenException();
    } else {
      // no-auth mode: only allow ownerless outfits
      if (outfit.owner != null) throw new ForbiddenException();
    }
    return outfit;
  }

  /**
   * Log that this outfit was worn today, recording a wear for each of its
   * garments. Idempotent per day. Returns the number of garments newly logged.
   */
  async logWear(id: number, userId?: number): Promise<number> {
    const outfit = await this.findOne(id, userId);
    let logged = 0;
    for (const garment of outfit.garments.getItems()) {
      if (await this.garmentService.recordWear(garment, outfit, userId)) {
        logged++;
      }
    }
    return logged;
  }

  /** Take back a wear logged from this outfit today. */
  async undoWear(id: number, userId?: number): Promise<void> {
    const outfit = await this.findOne(id, userId);
    await this.garmentService.undoOutfitWear(outfit, userId);
  }

  async create(dto: CreateOutfitDto, userId?: number): Promise<Outfit> {
    const outfit = this.outfitRepository.create({
      name: dto.name,
      notes: dto.notes,
      slots: dto.slots,
    });

    const garmentIds =
      dto.slots
        ?.map((s) => s.garmentId)
        .filter((id): id is number => id !== null) ?? [];

    if (garmentIds.length) {
      const garments = await this.garmentRepository.find(
        this.garmentService.withVisibility({ id: { $in: garmentIds } }, userId),
      );
      outfit.garments.set(garments);
    }

    if (userId != null) {
      outfit.owner = this.userRepository.getReference(userId, {
        wrapped: true,
      });
    }

    await this.outfitRepository.getEntityManager().persistAndFlush(outfit);
    return outfit;
  }

  async update(
    id: number,
    dto: UpdateOutfitDto,
    userId?: number,
  ): Promise<Outfit> {
    const outfit = await this.findOne(id, userId);

    wrap(outfit).assign({
      name: dto.name ?? outfit.name,
      notes: dto.notes ?? outfit.notes,
      slots: dto.slots ?? outfit.slots,
    });

    if (dto.slots !== undefined) {
      const garmentIds = dto.slots
        .map((s) => s.garmentId)
        .filter((id): id is number => id !== null);
      const garments = await this.garmentRepository.find(
        this.garmentService.withVisibility({ id: { $in: garmentIds } }, userId),
      );
      // Something since sold or donated stays in the outfits it was part of.
      const gone = outfit.garments
        .getItems()
        .filter((g) => g.goneAt && garmentIds.includes(g.id));
      outfit.garments.set([...garments, ...gone]);
    }

    await this.outfitRepository.getEntityManager().flush();
    return outfit;
  }

  async remove(id: number, userId?: number): Promise<void> {
    const outfit = await this.findOne(id, userId);
    await this.outfitRepository.getEntityManager().removeAndFlush(outfit);
  }

  parseSlotsFromBody(
    category: string | string[] | undefined,
    garmentId: string | string[] | undefined,
  ): OutfitSlot[] {
    const cats = Array.isArray(category)
      ? category
      : category
        ? [category]
        : [];
    const ids = Array.isArray(garmentId)
      ? garmentId
      : garmentId
        ? [garmentId]
        : [];
    return cats.map((cat, i) => ({
      category: cat,
      garmentId: ids[i] ? Number(ids[i]) : null,
    }));
  }

  /** The builder's trays of clothes, one per category, in dressing order. */
  buildTrays(garments: Garment[], i18n: I18nContext) {
    const trays = new Map<string, Garment[]>();
    for (const garment of garments) {
      const category = normalizeCategory(garment.category);
      trays.set(category, [...(trays.get(category) ?? []), garment]);
    }
    return byWearingOrder([...trays.keys()]).map((category) => ({
      category,
      label: this.garmentService.resolveCategoryLabel(category, i18n),
      garments: trays.get(category)!,
    }));
  }

  /** An outfit's pieces in the order they were picked. */
  pickedPieces(outfit: Outfit): Garment[] {
    const order = (outfit.slots ?? []).map((slot) => slot.garmentId);
    const rank = ({ id }: Garment) => {
      const index = order.indexOf(id);
      return index < 0 ? order.length : index;
    };
    return outfit.garments.getItems().sort((a, b) => rank(a) - rank(b));
  }
}
