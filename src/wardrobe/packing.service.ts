import { EntityManager, FilterQuery } from '@mikro-orm/core';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Collection } from '../dal/entity/collection.entity';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { PackingItem } from '../dal/entity/packing-item.entity';
import { PackingList } from '../dal/entity/packing-list.entity';
import { User } from '../dal/entity/user.entity';
import { GarmentStatus } from './garment-status.enum';
import { GarmentService } from './garment.service';
import { changeStatus } from './laundry';
import { LaundryService } from './laundry.service';
import { isDateString } from './local-date';

const MAX_TEXT_LENGTH = 255;
const MAX_NOTES_LENGTH = 10_000;

export interface PackingListInput {
  name?: string;
  startDate?: string;
  endDate?: string;
  notes?: string;
}

/** What to put on a list. Outfits and collections add all of their garments. */
export interface PackingAdditions {
  garmentIds?: number[];
  outfitIds?: number[];
  collectionIds?: number[];
  label?: string;
}

@Injectable()
export class PackingService {
  constructor(
    private readonly em: EntityManager,
    private readonly laundryService: LaundryService,
    private readonly garmentService: GarmentService,
  ) {}

  /** Newest trips first; lists without dates come last. */
  async findAll(userId?: number): Promise<PackingList[]> {
    const lists = await this.em.find(PackingList, this.ownedBy(userId), {
      populate: ['items'],
    });
    return lists.sort(
      (a, b) =>
        (b.startDate ?? '').localeCompare(a.startDate ?? '') || b.id - a.id,
    );
  }

  async findOne(id: number, userId?: number): Promise<PackingList> {
    const list = await this.em.findOne(PackingList, id, {
      populate: ['items', 'items.garment', 'items.garment.photo'],
    });
    if (!list) throw new NotFoundException('Packing list not found');
    if ((list.owner?.id ?? null) !== (userId ?? null)) {
      throw new ForbiddenException();
    }
    return list;
  }

  async create(input: PackingListInput, userId?: number): Promise<PackingList> {
    const list = this.em.create(PackingList, {
      ...this.cleanInput(input),
      owner:
        userId != null
          ? this.em.getReference(User, userId, { wrapped: true })
          : undefined,
    });
    await this.em.persistAndFlush(list);
    return list;
  }

  async update(
    id: number,
    input: PackingListInput,
    userId?: number,
  ): Promise<void> {
    const list = await this.findOne(id, userId);
    Object.assign(list, this.cleanInput(input));
    await this.em.flush();
  }

  /** Delete a list. Anything still packed for it goes back in the wardrobe. */
  async remove(id: number, userId?: number): Promise<void> {
    const list = await this.findOne(id, userId);
    await this.releaseGarments(list.items.getItems());
    await this.em.removeAndFlush(list);
  }

  /** Add garments or a free-text item, skipping garments already listed. */
  async addItems(
    id: number,
    additions: PackingAdditions,
    userId?: number,
  ): Promise<number> {
    const list = await this.findOne(id, userId);
    const listed = new Set(
      list.items.getItems().map((item) => item.garment?.id),
    );
    const garments = await this.resolveGarments(additions, userId);
    let added = 0;
    for (const garment of garments) {
      if (listed.has(garment.id)) continue;
      this.em.persist(this.em.create(PackingItem, { list, garment }));
      added++;
    }
    const label = additions.label?.trim().slice(0, MAX_TEXT_LENGTH);
    if (label) {
      this.em.persist(this.em.create(PackingItem, { list, label }));
      added++;
    }
    await this.em.flush();
    return added;
  }

  /** Tick or untick an item, keeping the garment's status in step. */
  async setPacked(
    id: number,
    itemId: number,
    packed: boolean,
    userId?: number,
  ): Promise<PackingList> {
    const list = await this.findOne(id, userId);
    const item = this.findItem(list, itemId);
    if (item.packed === packed) return list;
    if (packed) {
      item.packed = true;
      if (item.garment) changeStatus(item.garment, GarmentStatus.PACKED);
    } else {
      await this.releaseGarments([item]);
    }
    await this.em.flush();
    return list;
  }

  async removeItem(id: number, itemId: number, userId?: number): Promise<void> {
    const list = await this.findOne(id, userId);
    const item = this.findItem(list, itemId);
    await this.releaseGarments([item]);
    await this.em.removeAndFlush(item);
  }

  /**
   * Back from the trip: untick everything so the list can be used again.
   * Garments due for a wash go to the laundry, or all of them if asked.
   */
  async unpack(
    id: number,
    allToLaundry: boolean,
    userId?: number,
  ): Promise<void> {
    const list = await this.findOne(id, userId);
    await this.releaseGarments(list.items.getItems(), allToLaundry);
    await this.em.flush();
  }

  /** Outfits planned on the calendar during the trip with garments that are
   *  not on the list yet. */
  async findPlannedOutfits(
    list: PackingList,
    userId?: number,
  ): Promise<Outfit[]> {
    if (!list.startDate) return [];
    const start = new Date(`${list.startDate}T00:00:00Z`);
    const end = new Date(`${list.endDate ?? list.startDate}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    const entries = await this.em.find(
      OutfitCalendar,
      { ...this.ownedBy(userId), date: { $gte: start, $lt: end } },
      {
        populate: ['outfit', 'outfit.garments', 'outfit.garments.photo'],
        orderBy: { date: 'ASC' },
      },
    );
    const listed = new Set(
      list.items.getItems().map((item) => item.garment?.id),
    );
    const outfits = new Set(entries.map((entry) => entry.outfit.unwrap()));
    return [...outfits].filter((outfit) =>
      outfit.garments
        .getItems()
        .some((garment) => !garment.wishlist && !listed.has(garment.id)),
    );
  }

  /** Everything the "add" panel offers, minus garments already listed. */
  async findChoices(list: PackingList, userId?: number) {
    const owned = this.ownedBy(userId);
    const [garments, outfits, collections, planned] = await Promise.all([
      this.em.find(
        Garment,
        this.garmentService.withVisibility({ wishlist: false }, userId),
        { populate: ['photo'], orderBy: { category: 'ASC', id: 'DESC' } },
      ),
      this.em.find(Outfit, owned, { orderBy: { id: 'DESC' } }),
      this.em.find(Collection, owned, { orderBy: { name: 'ASC' } }),
      this.findPlannedOutfits(list, userId),
    ]);
    const listed = new Set(
      list.items.getItems().map((item) => item.garment?.id),
    );
    return {
      garments: garments.filter((garment) => !listed.has(garment.id)),
      outfits,
      collections,
      planned,
    };
  }

  private async resolveGarments(
    additions: PackingAdditions,
    userId?: number,
  ): Promise<Garment[]> {
    const owned = this.ownedBy(userId);
    const garments = new Map<number, Garment>();
    const collect = (found: Iterable<Garment>) => {
      for (const garment of found) {
        // A wishlist item can be in an outfit, but it can't be packed yet.
        if (!garment.wishlist) garments.set(garment.id, garment);
      }
    };
    if (additions.garmentIds?.length) {
      collect(
        await this.em.find(
          Garment,
          this.garmentService.withVisibility(
            { id: { $in: additions.garmentIds } },
            userId,
          ),
        ),
      );
    }
    if (additions.outfitIds?.length) {
      const outfits = await this.em.find(
        Outfit,
        { ...owned, id: { $in: additions.outfitIds } },
        { populate: ['garments'] },
      );
      for (const outfit of outfits) collect(outfit.garments);
    }
    if (additions.collectionIds?.length) {
      const collections = await this.em.find(
        Collection,
        { ...owned, id: { $in: additions.collectionIds } },
        { populate: ['outfits', 'outfits.garments'] },
      );
      for (const collection of collections) {
        for (const outfit of collection.outfits) collect(outfit.garments);
      }
    }
    return [...garments.values()];
  }

  /** Untick items and put their garments back, unless another list still has
   *  the garment packed or its status was changed by hand. */
  private async releaseGarments(
    items: PackingItem[],
    allToLaundry = false,
  ): Promise<void> {
    const packed = items.filter((item) => item.packed);
    if (!packed.length) return;
    const [isDue, elsewhere] = await Promise.all([
      this.laundryService.dueCheck(
        packed.flatMap((item) => item.garment ?? []),
      ),
      this.em.find(PackingItem, {
        id: { $nin: packed.map((item) => item.id) },
        garment: { $in: packed.flatMap((item) => item.garment?.id ?? []) },
        packed: true,
      }),
    ]);
    const stillPacked = new Set(elsewhere.map((item) => item.garment?.id));
    for (const item of packed) {
      item.packed = false;
      const garment = item.garment;
      if (garment?.status !== GarmentStatus.PACKED) continue;
      if (stillPacked.has(garment.id)) continue;
      changeStatus(
        garment,
        allToLaundry || isDue(garment)
          ? GarmentStatus.LAUNDRY
          : GarmentStatus.AVAILABLE,
      );
    }
  }

  private findItem(list: PackingList, itemId: number): PackingItem {
    const item = list.items.getItems().find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Packing item not found');
    return item;
  }

  private cleanInput(input: PackingListInput) {
    const name = input.name?.trim().slice(0, MAX_TEXT_LENGTH);
    if (!name) throw new BadRequestException('Name is required');
    const startDate = this.cleanDate(input.startDate);
    const endDate = this.cleanDate(input.endDate);
    if (endDate && (!startDate || endDate < startDate)) {
      throw new BadRequestException('The trip must end after it starts');
    }
    return {
      name,
      startDate,
      endDate,
      notes: input.notes?.trim().slice(0, MAX_NOTES_LENGTH) || undefined,
    };
  }

  private cleanDate(value?: string): string | undefined {
    if (!value) return undefined;
    if (!isDateString(value)) throw new BadRequestException('Invalid date');
    return value;
  }

  private ownedBy(userId?: number) {
    return {
      owner: userId != null ? { id: userId } : null,
    } satisfies FilterQuery<PackingList>;
  }
}
