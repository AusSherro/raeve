import { EntityManager, FilterQuery } from '@mikro-orm/core';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { PlannedEvent } from '../dal/entity/planned-event.entity';
import { User } from '../dal/entity/user.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { CalendarService } from './calendar.service';
import { EVENT_KINDS, type EventKind } from './event-kind';
import { GarmentCategory } from './garment-category.enum';
import { GarmentStatus } from './garment-status.enum';
import { dateString, isDateString, todayAsUtcDate } from './local-date';

const MAX_TEXT_LENGTH = 255;
const MAX_NOTES_LENGTH = 10_000;
/** Nobody minds the same shoes twice, but a dress in the photos is noticed. */
const NOTICED: string[] = [
  GarmentCategory.DRESSES,
  GarmentCategory.TOPS,
  GarmentCategory.BOTTOMS,
  GarmentCategory.OUTERWEAR,
];

export interface PlannedEventInput {
  name?: string;
  date?: string;
  kind?: string;
  place?: string;
  notes?: string;
}

export interface EventOption {
  outfit: Outfit;
  /** Its calendar entry on the day, when it is the one that was picked. */
  entry?: OutfitCalendar;
  worn: boolean;
}

/** An event with what the calendar says about each of its outfits. */
export interface EventPlan {
  event: PlannedEvent;
  options: EventOption[];
  /** What was worn, or else what was picked. */
  chosen: Outfit[];
}

export interface OptionHistory {
  /** The last other day this whole outfit was worn, as YYYY-MM-DD. */
  lastWorn?: string;
  /** Clothes in it that were already seen at an event of this kind. */
  repeat?: { event: PlannedEvent; garments: Garment[] };
  /** In the wash, lent out, packed, or sold or given away since. */
  notReady: Garment[];
  notOwned: Garment[];
}

@Injectable()
export class EventService {
  constructor(
    private readonly em: EntityManager,
    private readonly calendarService: CalendarService,
  ) {}

  /** Every event with its outfits, soonest first. */
  async findAll(userId?: number): Promise<EventPlan[]> {
    const events = await this.em.find(PlannedEvent, this.ownedBy(userId), {
      populate: ['outfits', 'outfits.garments', 'outfits.garments.photo'],
      orderBy: { date: 'ASC', id: 'ASC' },
    });
    if (!events.length) return [];
    const wears = await this.findWears(
      events.flatMap((event) => event.outfits.getItems()),
      userId,
    );
    return events.map((event) => toPlan(event, wears));
  }

  /** One event, everything known about its options, and the ones like it. */
  async compare(id: number, userId?: number) {
    await this.findOne(id, userId);
    const plans = await this.findAll(userId);
    const plan = plans.find(({ event }) => event.id === id)!;
    const { event, options } = plan;
    const lastTime = plans
      .filter(
        (other) =>
          other.event.kind === event.kind &&
          other.event.date < event.date &&
          other.chosen.length,
      )
      .reverse();
    const wears = await this.findWears(
      options.map(({ outfit }) => outfit),
      userId,
    );
    const history = new Map(
      options.map(({ outfit }) => [
        outfit.id,
        historyOf(outfit, event.date, wears, lastTime),
      ]),
    );
    return { plan, history, lastTime };
  }

  async findOne(id: number, userId?: number): Promise<PlannedEvent> {
    const event = await this.em.findOne(PlannedEvent, id, {
      populate: ['outfits'],
    });
    if (!event) throw new NotFoundException('Event not found');
    if ((event.owner?.id ?? null) !== (userId ?? null)) {
      throw new ForbiddenException();
    }
    return event;
  }

  async create(
    input: PlannedEventInput,
    userId?: number,
  ): Promise<PlannedEvent> {
    const event = this.em.create(PlannedEvent, {
      ...cleanInput(input),
      owner:
        userId != null
          ? this.em.getReference(User, userId, { wrapped: true })
          : undefined,
    });
    await this.em.persistAndFlush(event);
    return event;
  }

  /** Change an event. An outfit already picked for it moves to the new day. */
  async update(
    id: number,
    input: PlannedEventInput,
    userId?: number,
  ): Promise<void> {
    const event = await this.findOne(id, userId);
    const cleaned = cleanInput(input);
    if (cleaned.date !== event.date) {
      const picked = await this.findPicked(event, userId);
      for (const entry of picked) entry.date = new Date(cleaned.date);
    }
    Object.assign(event, cleaned);
    await this.em.flush();
  }

  /** Delete an event, and the plan to wear something to it. */
  async remove(id: number, userId?: number): Promise<void> {
    const event = await this.findOne(id, userId);
    this.em.remove(await this.findPicked(event, userId));
    await this.em.removeAndFlush(event);
  }

  async addOutfits(
    id: number,
    outfitIds: number[],
    userId?: number,
  ): Promise<void> {
    const event = await this.findOne(id, userId);
    const outfits = await this.em.find(Outfit, {
      ...this.ownedBy(userId),
      id: { $in: outfitIds },
    });
    event.outfits.add(outfits);
    await this.em.flush();
  }

  async removeOutfit(
    id: number,
    outfitId: number,
    userId?: number,
  ): Promise<void> {
    const event = await this.findOne(id, userId);
    const outfit = findOption(event, outfitId);
    const picked = await this.findPicked(event, userId);
    this.em.remove(picked.filter((entry) => entry.outfit.id === outfitId));
    event.outfits.remove(outfit);
    await this.em.flush();
  }

  /** Outfits that aren't an option yet. */
  async findChoices(id: number, userId?: number): Promise<Outfit[]> {
    const event = await this.findOne(id, userId);
    const options = new Set(event.outfits.getItems().map((one) => one.id));
    const outfits = await this.calendarService.findOutfitsForUser(userId);
    // Sold clothes can't be worn again, but may have been to a past event.
    const isOver = event.date < dateString(todayAsUtcDate());
    return outfits.filter(
      ({ id, garments }) =>
        !options.has(id) &&
        garments.length &&
        (isOver || !garments.getItems().some(({ goneAt }) => goneAt)),
    );
  }

  /**
   * Put one option in the calendar, in place of any other that was picked. For
   * a day that is over this records what was worn.
   */
  async pick(id: number, outfitId: number, userId?: number): Promise<void> {
    const event = await this.findOne(id, userId);
    findOption(event, outfitId);
    const entries = await this.findEntries(event, userId);
    this.em.remove(
      entries.filter((entry) => entry.outfit.id !== outfitId && !entry.wornAt),
    );
    await this.em.flush();
    const entry =
      entries.find((one) => one.outfit.id === outfitId) ??
      (await this.calendarService.create(
        { date: new Date(event.date), outfitId },
        userId,
      ));
    if (event.date < dateString(todayAsUtcDate()) && !entry.wornAt) {
      await this.calendarService.toggleWorn(entry.id, userId);
    }
  }

  async unpick(id: number, outfitId: number, userId?: number): Promise<void> {
    const event = await this.findOne(id, userId);
    findOption(event, outfitId);
    const entries = await this.findEntries(event, userId);
    this.em.remove(entries.filter((entry) => entry.outfit.id === outfitId));
    await this.em.flush();
  }

  /** This event's outfits that are in the calendar on its day. */
  private findEntries(
    event: PlannedEvent,
    userId?: number,
  ): Promise<OutfitCalendar[]> {
    const day = new Date(event.date);
    const next = new Date(day);
    next.setUTCDate(next.getUTCDate() + 1);
    return this.em.find(OutfitCalendar, {
      owner: userId ?? null,
      date: { $gte: day, $lt: next },
      outfit: { $in: event.outfits.getItems().map((outfit) => outfit.id) },
    });
  }

  /** The same without what has been worn, which is a record to keep. */
  private async findPicked(event: PlannedEvent, userId?: number) {
    const entries = await this.findEntries(event, userId);
    return entries.filter((entry) => !entry.wornAt);
  }

  private async findWears(outfits: Outfit[], userId?: number): Promise<Wears> {
    const outfit = { $in: [...new Set(outfits.map((one) => one.id))] };
    const owner = userId ?? null;
    const [entries, logs] = await Promise.all([
      this.em.find(OutfitCalendar, { owner, outfit }),
      this.em.find(WearLog, { owner, outfit }),
    ]);
    return { entries, logs };
  }

  private ownedBy(userId?: number) {
    return {
      owner: userId != null ? { id: userId } : null,
    } satisfies FilterQuery<PlannedEvent>;
  }
}

interface Wears {
  entries: OutfitCalendar[];
  logs: WearLog[];
}

function toPlan(event: PlannedEvent, { entries, logs }: Wears): EventPlan {
  const options = event.outfits
    .getItems()
    .sort((a, b) => a.id - b.id)
    .map((outfit): EventOption => {
      const entry = entries.find(
        (one) =>
          one.outfit.id === outfit.id && dateString(one.date) === event.date,
      );
      const logged = logs.some(
        (log) => log.outfit?.id === outfit.id && dayOf(log.date) === event.date,
      );
      return { outfit, entry, worn: !!entry?.wornAt || logged };
    });
  const worn = options.filter((option) => option.worn);
  const picked = options.filter((option) => option.entry);
  return {
    event,
    options,
    chosen: (worn.length ? worn : picked).map(({ outfit }) => outfit),
  };
}

function historyOf(
  outfit: Outfit,
  date: string,
  { entries, logs }: Wears,
  lastTime: EventPlan[],
): OptionHistory {
  const days = [
    ...entries
      .filter((entry) => entry.outfit.id === outfit.id && entry.wornAt)
      .map((entry) => dayOf(entry.wornAt!)),
    ...logs
      .filter((log) => log.outfit?.id === outfit.id)
      .map((log) => dayOf(log.date)),
  ].filter((day) => day !== date);
  const garments = outfit.garments.getItems();
  const repeats = lastTime.map((plan) => {
    const seen = new Set(
      plan.chosen.flatMap((one) => one.garments.getItems().map(({ id }) => id)),
    );
    return {
      event: plan.event,
      garments: garments.filter(
        ({ id, category }) => seen.has(id) && NOTICED.includes(category),
      ),
    };
  });
  return {
    lastWorn: days.sort().at(-1),
    repeat: repeats.find((one) => one.garments.length),
    notReady: garments.filter(
      ({ status, wishlist, goneAt }) =>
        !wishlist && (goneAt || status !== GarmentStatus.AVAILABLE),
    ),
    notOwned: garments.filter(({ wishlist }) => wishlist),
  };
}

/** The day a moment fell on, by the server's clock. */
function dayOf(moment: Date): string {
  return dateString(todayAsUtcDate(moment));
}

function findOption(event: PlannedEvent, outfitId: number): Outfit {
  const outfit = event.outfits.getItems().find(({ id }) => id === outfitId);
  if (!outfit) throw new NotFoundException('Outfit not found');
  return outfit;
}

function cleanInput(input: PlannedEventInput) {
  const name = input.name?.trim().slice(0, MAX_TEXT_LENGTH);
  if (!name) throw new BadRequestException('Name is required');
  if (!isDateString(input.date)) throw new BadRequestException('Invalid date');
  return {
    name,
    date: input.date,
    kind: EVENT_KINDS.includes(input.kind as EventKind)
      ? (input.kind as EventKind)
      : 'other',
    place: input.place?.trim().slice(0, MAX_TEXT_LENGTH) || undefined,
    notes: input.notes?.trim().slice(0, MAX_NOTES_LENGTH) || undefined,
  };
}
