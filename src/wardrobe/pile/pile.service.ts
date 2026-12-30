import { EntityManager } from '@mikro-orm/core';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Garment } from '../../dal/entity/garment.entity';
import { OutfitCalendar } from '../../dal/entity/outfit-calendar.entity';
import { WearLog } from '../../dal/entity/wear-log.entity';
import { GarmentService } from '../garment.service';
import { toWears, type Wear } from '../wears';
import type { Condition, ListingEdits, PileKind } from './pile';
import { findUnworn } from './unworn';

export interface ListingDetails {
  price?: number;
  condition?: Condition;
  edits?: ListingEdits;
}

/** The clothes a person is selling or donating, always their own. */
@Injectable()
export class PileService {
  constructor(
    private readonly em: EntityManager,
    private readonly garmentService: GarmentService,
  ) {}

  /** What is on the pile, what has left, and what might join it. */
  async overview(userId?: number, now = new Date()) {
    const garments = await this.em.find(
      Garment,
      { owner: userId ?? null, wishlist: false },
      { populate: ['photo', 'photos'], orderBy: { id: 'DESC' } },
    );
    const here = garments.filter((garment) => !garment.goneAt);
    const gone = garments
      .filter((garment) => garment.goneAt)
      .sort((a, b) => b.goneAt!.getTime() - a.goneAt!.getTime());
    return {
      sell: here.filter(({ pile }) => pile === 'sell'),
      donate: here.filter(({ pile }) => pile === 'donate'),
      gone,
      earned: gone
        .filter(({ pile }) => pile === 'sell')
        .reduce((sum, { pilePrice }) => sum + (pilePrice ?? 0), 0),
      unworn: findUnworn(here, await this.findWears(here), now),
      ownsClothes: here.length > 0,
    };
  }

  /** A garment on the pile, or one that already left it. */
  async findOne(id: number, userId?: number): Promise<Garment> {
    const garment = await this.garmentService.findOneOwned(id, userId);
    if (!garment.pile) throw new BadRequestException('Not on the pile');
    return garment;
  }

  async add(id: number, kind: PileKind, userId?: number): Promise<void> {
    const garment = await this.garmentService.findOneOwned(id, userId);
    if (garment.wishlist || garment.goneAt) {
      throw new BadRequestException('Not in the wardrobe');
    }
    garment.pile = kind;
    await this.em.flush();
  }

  /** Back into the wardrobe, also after it was marked as sold or donated. */
  async takeBack(id: number, userId?: number): Promise<void> {
    const garment = await this.garmentService.findOneOwned(id, userId);
    garment.pile = null;
    garment.goneAt = null;
    // Otherwise the page would ask about it again straight away
    garment.keptAt = new Date();
    await this.em.flush();
  }

  /** It stays, so don't ask about it again for a good while. */
  async keep(id: number, userId?: number): Promise<void> {
    const garment = await this.garmentService.findOneOwned(id, userId);
    garment.keptAt = new Date();
    await this.em.flush();
  }

  /** Sold or donated: it leaves the wardrobe but nothing is deleted. */
  async markGone(
    id: number,
    userId?: number,
    price?: number | null,
  ): Promise<Garment> {
    const garment = await this.findOne(id, userId);
    if (price !== undefined) garment.pilePrice = price;
    garment.goneAt ??= new Date();
    await this.em.flush();
    return garment;
  }

  async saveListing(
    garment: Garment,
    { price, condition, edits }: ListingDetails,
  ): Promise<void> {
    garment.pilePrice = price ?? null;
    garment.condition = condition ?? null;
    garment.listing = edits ?? null;
    await this.em.flush();
  }

  /** Every wear of these garments, whoever wore them. */
  private async findWears(garments: Garment[]): Promise<Wear[]> {
    const ids = garments.map((garment) => garment.id);
    if (!ids.length) return [];
    const [entries, logs] = await Promise.all([
      this.em.find(
        OutfitCalendar,
        { wornAt: { $ne: null }, outfit: { garments: { id: { $in: ids } } } },
        { populate: ['outfit', 'outfit.garments'], populateWhere: 'all' },
      ),
      this.em.find(WearLog, { garment: { $in: ids } }),
    ]);
    return toWears(entries, logs);
  }
}
