import { EntityManager } from '@mikro-orm/core';
import { Injectable } from '@nestjs/common';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { tally, toWears, type Wear } from './wears';

const MONTHS = 12;
const PATCH_COLORS = 4;

/** Wear and spending figures for the past 12 months. */
@Injectable()
export class YearInsightsService {
  constructor(private readonly em: EntityManager) {}

  async getPastYear(userId?: number, locale = 'en', now = new Date()) {
    const owned = { owner: userId != null ? { id: userId } : null };
    const [garments, entries, logs] = await Promise.all([
      this.em.find(
        Garment,
        { ...owned, wishlist: false, goneAt: null },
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
    const wears = toWears(entries, logs).filter((wear) =>
      ownedIds.has(wear.garmentId),
    );

    const recent = wears.filter(
      (wear) => wear.date >= since && wear.date <= now,
    );
    const wornThisYear = new Set(recent.map((wear) => wear.garmentId));
    const lastWorn = new Map<number, Date>();
    for (const wear of [...wears, ...sharedWears]) {
      const last = lastWorn.get(wear.garmentId);
      if (!last || wear.date > last) lastWorn.set(wear.garmentId, wear.date);
    }

    const wearCounts = tally(wears);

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

    const months = this.byMonth(recent, garments, since, now, locale);
    const firstWorn = months.findIndex((month) => month.count);
    return {
      months,
      // A new wardrobe's history is short; don't draw a year of empty months.
      shownMonths: firstWorn < 0 ? [] : months.slice(firstWorn),
      wearCount: recent.length,
      garmentsWorn: wornThisYear.size,
      garmentCount: garments.length,
      boughtCount: bought.length,
      // Everything bought this year is already the wardrobe's own total.
      boughtSome: bought.length > 0 && bought.length < garments.length,
      spent: bought.reduce((sum, g) => sum + (g.purchasePrice ?? 0), 0),
      garments: garments.map((garment) => ({
        ...this.toRow(garment),
        color: garment.color,
        wearCount: wearCounts.get(garment.id) ?? 0,
        lastWornAt: lastWorn.get(garment.id),
      })),
      wornGarments: garments
        .filter((garment) => wornThisYear.has(garment.id))
        .map((garment) => this.toRow(garment)),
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
    return toWears(entries, logs);
  }

  /** Every day of the year, with what was worn on it and in which colours. */
  private byMonth(
    wears: Wear[],
    garments: Garment[],
    since: Date,
    now: Date,
    locale: string,
  ) {
    const colorOf = new Map(garments.map((g) => [g.id, g.color ?? 'other']));
    const wornOn = new Map<string, number[]>();
    for (const { date, garmentId } of wears) {
      const day = date.toDateString();
      wornOn.set(day, [...(wornOn.get(day) ?? []), garmentId]);
    }
    return Array.from({ length: MONTHS }, (_, i) => {
      const start = new Date(since.getFullYear(), since.getMonth() + i, 1);
      const length = new Date(
        start.getFullYear(),
        start.getMonth() + 1,
        0,
      ).getDate();
      const days = Array.from({ length }, (_, d) => {
        const date = new Date(start.getFullYear(), start.getMonth(), d + 1);
        const worn = wornOn.get(date.toDateString()) ?? [];
        return {
          label: date.toLocaleDateString(locale, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          }),
          future: date > now,
          garmentIds: worn,
          colors: [...new Set(worn.map((id) => colorOf.get(id)))].slice(
            0,
            PATCH_COLORS,
          ),
        };
      });
      return {
        label: start.toLocaleDateString(locale, { month: 'short' }),
        count: days.reduce((sum, day) => sum + day.garmentIds.length, 0),
        days,
      };
    });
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
