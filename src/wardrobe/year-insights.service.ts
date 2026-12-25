import { EntityManager } from '@mikro-orm/core';
import { Injectable } from '@nestjs/common';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { WearLog } from '../dal/entity/wear-log.entity';

const MONTHS = 12;
const TOP_COUNT = 5;

interface Wear {
  garmentId: number;
  date: Date;
}

/** Wear and spending figures for the past 12 months. */
@Injectable()
export class YearInsightsService {
  constructor(private readonly em: EntityManager) {}

  async getPastYear(userId?: number, locale = 'en', now = new Date()) {
    const owned = { owner: userId != null ? { id: userId } : null };
    const [garments, entries, logs] = await Promise.all([
      this.em.find(
        Garment,
        { ...owned, wishlist: false },
        { populate: ['photo'] },
      ),
      this.em.find(
        OutfitCalendar,
        { ...owned, wornAt: { $ne: null } },
        { populate: ['outfit', 'outfit.garments'] },
      ),
      this.em.find(WearLog, owned),
    ]);

    // Whole months, so the first bar is never a partial one.
    const since = new Date(now.getFullYear(), now.getMonth() - MONTHS + 1, 1);
    const yearAgo = new Date(now);
    yearAgo.setFullYear(yearAgo.getFullYear() - 1);

    // Someone else wearing a shared garment means it isn't going unworn.
    const shared = garments.filter((garment) => garment.shared);
    const sharedWears = shared.length ? await this.findWears(shared) : [];

    const ownedIds = new Set(garments.map((garment) => garment.id));
    const wears = this.toWears(entries, logs).filter((wear) =>
      ownedIds.has(wear.garmentId),
    );

    const recent = wears.filter(
      (wear) => wear.date >= since && wear.date <= now,
    );
    const counts = new Map<number, number>();
    const lastWorn = new Map<number, Date>();
    for (const wear of recent) {
      counts.set(wear.garmentId, (counts.get(wear.garmentId) ?? 0) + 1);
    }
    for (const wear of [...wears, ...sharedWears]) {
      const last = lastWorn.get(wear.garmentId);
      if (!last || wear.date > last) lastWorn.set(wear.garmentId, wear.date);
    }

    const bought = garments.filter(
      (garment) =>
        garment.purchasedAt && this.localDay(garment.purchasedAt) >= since,
    );
    const unworn = garments
      .filter((garment) => {
        const last = lastWorn.get(garment.id) ?? this.addedOn(garment);
        // Without any date there is no telling how long it has been unworn.
        return last != null && last < yearAgo;
      })
      .map((garment) => ({
        ...this.toRow(garment),
        lastWornAt: lastWorn.get(garment.id),
      }))
      .sort(
        (a, b) =>
          (a.lastWornAt?.getTime() ?? 0) - (b.lastWornAt?.getTime() ?? 0),
      );

    return {
      months: this.byMonth(recent, since, locale),
      wearCount: recent.length,
      garmentsWorn: counts.size,
      garmentCount: garments.length,
      boughtCount: bought.length,
      spent: bought.reduce((sum, g) => sum + (g.purchasePrice ?? 0), 0),
      mostWorn: garments
        .filter((garment) => counts.has(garment.id))
        .sort((a, b) => counts.get(b.id)! - counts.get(a.id)!)
        .slice(0, TOP_COUNT)
        .map((garment) => ({
          ...this.toRow(garment),
          wearCount: counts.get(garment.id)!,
        })),
      unworn,
    };
  }

  /** Every wear of these garments, whoever wore them. */
  private async findWears(garments: Garment[]): Promise<Wear[]> {
    const ids = garments.map((garment) => garment.id);
    const [entries, logs] = await Promise.all([
      this.em.find(
        OutfitCalendar,
        { wornAt: { $ne: null }, outfit: { garments: { id: { $in: ids } } } },
        { populate: ['outfit', 'outfit.garments'], populateWhere: 'all' },
      ),
      this.em.find(WearLog, { garment: { $in: ids } }),
    ]);
    return this.toWears(entries, logs);
  }

  private toWears(entries: OutfitCalendar[], logs: WearLog[]): Wear[] {
    return [
      ...entries.flatMap((entry) =>
        entry.outfit
          .unwrap()
          .garments.getItems()
          .map((garment) => ({ garmentId: garment.id, date: entry.wornAt! })),
      ),
      ...logs.map((log) => ({ garmentId: log.garment.id, date: log.date })),
    ];
  }

  private byMonth(wears: Wear[], since: Date, locale: string) {
    const months = Array.from({ length: MONTHS }, (_, i) => {
      const start = new Date(since.getFullYear(), since.getMonth() + i, 1);
      return {
        label: start.toLocaleDateString(locale, { month: 'short' }),
        count: 0,
        percent: 0,
      };
    });
    for (const { date } of wears) {
      const index =
        (date.getFullYear() - since.getFullYear()) * 12 +
        date.getMonth() -
        since.getMonth();
      months[index].count++;
    }
    const max = Math.max(...months.map((month) => month.count), 1);
    for (const month of months) {
      month.percent = Math.round((month.count / max) * 100);
    }
    return months;
  }

  /** When a garment arrived: its purchase date, or its cover photo's upload. */
  private addedOn(garment: Garment): Date | undefined {
    if (garment.purchasedAt) return this.localDay(garment.purchasedAt);
    const uploaded = new Date(garment.photo?.createdOn ?? '');
    return Number.isNaN(uploaded.getTime()) ? undefined : uploaded;
  }

  private localDay(day: string): Date {
    return new Date(`${day}T00:00:00`);
  }

  private toRow(garment: Garment) {
    return {
      id: garment.id,
      name: garment.name,
      category: garment.category,
      photo: garment.photo?.fileName,
    };
  }
}
