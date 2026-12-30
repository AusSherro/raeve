import type { I18nContext } from 'nestjs-i18n';
import type { Outfit } from '../dal/entity/outfit.entity';
import type { EventPlan } from './event.service';
import type { MonthWeek } from './calendar.service';

/** An event as its card on the calendar page shows it. */
export function toEventCard({ event, options, chosen }: EventPlan) {
  const date = new Date(event.date);
  return {
    id: event.id,
    name: event.name,
    date: event.date,
    kind: event.kind,
    place: event.place,
    dayNum: date.getUTCDate(),
    decided: chosen.length > 0,
    looks: (chosen.length ? chosen : options.map(({ outfit }) => outfit))
      .slice(0, 3)
      .map(toLook),
  };
}

export type EventCard = ReturnType<typeof toEventCard>;

export function toLook({ id, name, garments }: Outfit) {
  return { id, name: name || null, garments: garments.getItems() };
}

/** Write each event on its day in the week and the month. */
export function addEventsToCalendar<Day extends { dateParam: string }>(
  days: Day[],
  weeks: MonthWeek[],
  events: EventCard[],
) {
  const on = (date: string) => events.filter((event) => event.date === date);
  return {
    days: days.map((day) => ({ ...day, events: on(day.dateParam) })),
    calendarWeeks: weeks.map((week) => ({
      ...week,
      days: week.days.map((day) => ({
        ...day,
        event: on(day.date)
          .map(({ name }) => name)
          .join(', '),
      })),
    })),
  };
}

export function kindLabel(kind: string, i18n: I18nContext): string {
  return i18n.t(`lang.EVENT_KIND_${kind.toUpperCase()}`);
}
