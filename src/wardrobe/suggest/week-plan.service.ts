import { EntityManager } from '@mikro-orm/core';
import { Injectable } from '@nestjs/common';
import type { Garment } from '../../dal/entity/garment.entity';
import { OutfitCalendar } from '../../dal/entity/outfit-calendar.entity';
import { Outfit } from '../../dal/entity/outfit.entity';
import { User } from '../../dal/entity/user.entity';
import { ProfileService } from '../../profile/profile.service';
import { GarmentStatus } from '../garment-status.enum';
import { GarmentService } from '../garment.service';
import { addDays, dateString, todayAsUtcDate } from '../local-date';
import {
  explainDay,
  findRepeats,
  isSame,
  suggestForDay,
  type Uses,
} from './day-outfit';
import type { Slot } from './garment-look';
import type { DressLevel, Reason } from './outfit-engine';
import { OutfitSuggestionService } from './outfit-suggestion.service';
import {
  type DayWeather,
  type WeatherProblem,
  WeatherService,
} from './weather.service';

export const PLAN_DAYS = 7;
const EXTRAS: Slot[] = ['outerwear', 'footwear', 'accessory', 'bag'];
/** How far around the planned days to look for the same clothes. */
const LOOK_AROUND_DAYS = 30;

/** Choices made on the page, by date (YYYY-MM-DD). Nothing is stored. */
export interface PlanChoices {
  /** Garment ids of the outfits on show. */
  outfits: Map<string, number[]>;
  /** Garments already turned down. */
  seen: Map<string, number[]>;
  dress: Map<string, DressLevel>;
  /** The day to find another outfit for. */
  swap?: string;
}

export interface PlannedDay {
  date: string;
  weather?: DayWeather;
  /** Outfits already in the calendar, which are never changed. */
  planned: { id: number; name?: string; garments: Garment[] }[];
  /** The suggestion. Empty when the day is planned or nothing is free. */
  garments: Garment[];
  reasons: Reason[];
  /** Garments worn again sooner than usual. */
  repeats: number[];
  /** This person's earlier opinion of the suggestion. */
  liked?: boolean;
  /** A swap was asked for, but there was nothing else to offer. */
  noOther?: boolean;
}

export interface WeekPlan {
  days: PlannedDay[];
  hasGarments: boolean;
  hasPlace: boolean;
  weatherProblem?: WeatherProblem;
}

@Injectable()
export class WeekPlanService {
  constructor(
    private readonly em: EntityManager,
    private readonly garmentService: GarmentService,
    private readonly profileService: ProfileService,
    private readonly suggestionService: OutfitSuggestionService,
    private readonly weatherService: WeatherService,
  ) {}

  /** Suggest an outfit for every free day of the week starting on `from`. */
  async plan(
    userId: number | undefined,
    from: string,
    choices: PlanChoices,
  ): Promise<WeekPlan> {
    const dates = Array.from({ length: PLAN_DAYS }, (_, i) => addDays(from, i));
    const wardrobe = await this.suggestionService.loadWardrobe(userId);
    const { latitude, longitude } = wardrobe.settings;
    const hasPlace = latitude != null && longitude != null;
    const [entries, forecast] = await Promise.all([
      this.findEntries(
        userId,
        addDays(from, -LOOK_AROUND_DAYS),
        addDays(dates[PLAN_DAYS - 1], LOOK_AROUND_DAYS),
      ),
      hasPlace ? this.weatherService.daily({ latitude, longitude }) : undefined,
    ]);

    const uses: Uses = new Map();
    const use = (date: string, ids: number[]) =>
      ids.forEach((id) => uses.set(id, [...(uses.get(id) ?? []), date]));
    for (const [id, worn] of wardrobe.lastWorn) {
      use(dateString(todayAsUtcDate(worn)), [id]);
    }
    for (const { date, ids } of [...entries.own, ...entries.others]) {
      use(date, ids);
    }

    const byId = new Map(wardrobe.garments.map((g) => [g.id, g]));
    const pieces = wardrobe.garments.map((g) => wardrobe.describe(g, null));
    const free = dates.filter(
      (date) => !entries.own.some((entry) => entry.date === date),
    );
    // What stays goes first, so that new outfits avoid those clothes.
    const kept = new Map<string, number[]>();
    for (const date of free) {
      const ids = choices.outfits.get(date);
      if (date === choices.swap || !ids?.length) continue;
      const taken = takenOn(date, entries.others);
      if (ids.some((id) => !byId.has(id) || taken.has(id))) continue;
      kept.set(date, ids);
      use(date, ids);
    }

    const days = dates.map((date): PlannedDay => {
      const day: PlannedDay = {
        date,
        weather: forecast?.days.get(date),
        planned: entries.own
          .filter((entry) => entry.date === date)
          .map(({ outfit }) => ({
            id: outfit.id,
            name: outfit.name,
            garments: outfit.garments.getItems(),
          })),
        garments: [],
        reasons: [],
        repeats: [],
      };
      if (!free.includes(date)) return day;
      const show = (ids: number[], noOther = false): PlannedDay => {
        const outfit = ids.map((id) => pieces.find((p) => p.id === id)!);
        return {
          ...day,
          garments: ids.map((id) => byId.get(id)!),
          reasons: explainDay(outfit, uses, date, day.weather, wardrobe.taste),
          repeats: findRepeats(outfit, uses, date),
          liked: wardrobe.likedBefore(ids),
          noOther,
        };
      };
      const ids = kept.get(date);
      if (ids) return show(ids);

      const taken = takenOn(date, entries.others);
      const replace =
        date === choices.swap ? (choices.outfits.get(date) ?? []) : [];
      const outfit = suggestForDay(
        pieces.filter(({ id }) => !taken.has(id)),
        uses,
        {
          date,
          weather: day.weather,
          dress: choices.dress.get(date),
          replace,
          avoid: choices.seen.get(date),
          taste: wardrobe.taste,
        },
      );
      // A coat or shoes alone is not an outfit.
      if (!outfit?.pieces.some(({ slot }) => !EXTRAS.includes(slot))) {
        return day;
      }
      const found = outfit.pieces.map(({ id }) => id);
      use(date, found);
      return show(found, replace.length > 0 && isSame(outfit, replace));
    });

    return {
      days,
      hasGarments: wardrobe.garments.length > 0,
      hasPlace,
      weatherProblem: forecast?.problem,
    };
  }

  /**
   * Put the outfits in the calendar. A day that has been planned since is left
   * alone, and one whose clothes are no longer free is counted as missed.
   */
  async save(
    userId: number | undefined,
    outfits: Map<string, number[]>,
  ): Promise<{ saved: string[]; missed: number }> {
    const dates = [...outfits.keys()].sort();
    if (!dates.length) return { saved: [], missed: 0 };
    return this.em.transactional(async (em) => {
      const { own, others } = await this.findEntries(
        userId,
        dates[0],
        dates[dates.length - 1],
      );
      const available = new Map(
        (
          await this.garmentService.findAll(userId, {
            status: GarmentStatus.AVAILABLE,
          })
        ).map((garment) => [garment.id, garment]),
      );
      const owner = userId != null ? em.getReference(User, userId) : undefined;
      const existing: Outfit[] = await em.find(
        Outfit,
        { owner: owner ?? null },
        { populate: ['garments'] },
      );

      const saved: string[] = [];
      let missed = 0;
      for (const date of dates) {
        if (own.some((entry) => entry.date === date)) continue;
        const ids = [...new Set(outfits.get(date))];
        const taken = takenOn(date, others);
        const garments = ids.flatMap((id) =>
          taken.has(id) ? [] : (available.get(id) ?? []),
        );
        if (!ids.length || garments.length < ids.length) {
          missed++;
          continue;
        }
        // Wearing the same thing again shouldn't fill the outfits page.
        let outfit = existing.find((one) => hasExactly(one, ids));
        if (!outfit) {
          outfit = em.create(Outfit, {
            name: nameFor(garments),
            slots: garments.map(({ category, id }) => ({
              category,
              garmentId: id,
            })),
            owner,
          });
          outfit.garments.set(garments);
          existing.push(outfit);
        }
        em.persist(
          em.create(OutfitCalendar, { date: new Date(date), outfit, owner }),
        );
        saved.push(date);
      }
      return { saved, missed };
    });
  }

  /** Calendar entries by day: this person's, and other household profiles'. */
  private async findEntries(
    userId: number | undefined,
    first: string,
    last: string,
  ) {
    const owners = !(userId != null && this.profileService.isEnabled())
      ? { owner: userId ?? null }
      : { $or: [{ owner: userId }, { owner: { isProfile: true } }] };
    const entries = await this.em.find(
      OutfitCalendar,
      {
        ...owners,
        date: { $gte: new Date(first), $lt: new Date(addDays(last, 1)) },
      },
      {
        populate: ['outfit', 'outfit.garments', 'outfit.garments.photo'],
        orderBy: { id: 'ASC' },
      },
    );
    const own: Entry[] = [];
    const others: Entry[] = [];
    for (const entry of entries) {
      const outfit = entry.outfit.unwrap();
      (entry.owner?.id === userId ? own : others).push({
        date: dateString(entry.date),
        outfit,
        ids: outfit.garments.getItems().map(({ id }) => id),
      });
    }
    return { own, others };
  }
}

interface Entry {
  date: string;
  outfit: Outfit;
  ids: number[];
}

/** Shared clothes someone else in the household wears that day. */
function takenOn(date: string, others: Entry[]): Set<number> {
  return new Set(
    others.filter((entry) => entry.date === date).flatMap(({ ids }) => ids),
  );
}

function hasExactly(outfit: Outfit, ids: number[]): boolean {
  const garments = outfit.garments.getItems();
  return (
    garments.length === ids.length &&
    garments.every(({ id }) => ids.includes(id))
  );
}

/** Such as "Linen shirt + Black jeans". Pieces come in the order worn. */
function nameFor(garments: Garment[]): string | undefined {
  const names = garments.flatMap(({ name }) => name?.trim() || []);
  return names.slice(0, 2).join(' + ') || undefined;
}
