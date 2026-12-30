import type { I18nContext } from 'nestjs-i18n';
import type { Garment } from '../../dal/entity/garment.entity';
import type { Reason } from './outfit-engine';
import { ratingView } from './rating-view';
import { DRESS_LEVELS, reasonText } from './shuffle-view';
import type { PlanChoices, PlannedDay, WeekPlan } from './week-plan.service';

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
/** These talk about today. Each day shows its own forecast instead. */
const TODAY_ONLY: Reason['kind'][] = ['cold', 'mild', 'hot'];
const MAX_REASONS = 1;

/** The page's form carries the whole plan, so there is nothing to store. */
export function buildWeekPlanView(
  plan: WeekPlan,
  page: {
    from: string;
    today: string;
    choices: PlanChoices;
    events: { id: number; name: string; date: string }[];
    /** Days ticked for saving. Undefined ticks them all. */
    ticked?: string[];
    missed: boolean;
  },
  i18n: I18nContext,
) {
  const { from, today, choices, events, ticked, missed } = page;
  return {
    from,
    missed,
    hasGarments: plan.hasGarments,
    hasPlace: plan.hasPlace,
    weatherProblem: plan.weatherProblem,
    canSave: plan.days.some(({ garments }) => garments.length),
    allPlanned: plan.days.every(({ planned }) => planned.length),
    days: plan.days.map((day) => {
      const { date, garments } = day;
      const utc = new Date(date);
      const dress = choices.dress.get(date);
      const eventsOnDay = events.filter((event) => event.date === date);
      return {
        date,
        dayName: i18n.t(`lang.CALENDAR_DAY_${WEEKDAYS[utc.getUTCDay()]}`),
        dayNum: utc.getUTCDate(),
        isToday: date === today,
        weather: day.weather,
        events: eventsOnDay,
        planned: day.planned.map((outfit) => ({
          ...outfit,
          garments: outfit.garments.map(toPiece),
        })),
        garments: garments.map(toPiece),
        value: pair(
          date,
          garments.map(({ id }) => id),
        ),
        rating: ratingView(
          garments.map(({ id }) => id),
          day.liked,
          date,
        ),
        seen: pair(date, seenFor(day, choices)),
        // A swapped day is wanted, even if it was unticked before.
        // A day with an event has its own outfit to choose, so it starts empty.
        ticked:
          (ticked ? ticked.includes(date) : !eventsOnDay.length) ||
          date === choices.swap,
        notes: notesFor(day, i18n),
        dressOptions: [undefined, ...DRESS_LEVELS].map((level) => ({
          value: `${date}:${level ?? ''}`,
          label: i18n.t(`lang.DRESS_${(level ?? 'any').toUpperCase()}`),
          selected: level === dress,
        })),
      };
    }),
  };
}

function toPiece({ id, name, category, color, photo }: Garment) {
  return { id, name: name || category, category, color, photo };
}

function pair(date: string, ids: number[]): string {
  return `${date}:${ids.join(',')}`;
}

/** What to steer away from if this day is swapped again. */
function seenFor({ date }: PlannedDay, choices: PlanChoices): number[] {
  const seen = choices.seen.get(date) ?? [];
  if (date !== choices.swap) return seen;
  // The newest come last, and only those are kept if the list gets long.
  return [...new Set([...seen, ...(choices.outfits.get(date) ?? [])])].slice(
    -30,
  );
}

function notesFor(day: PlannedDay, i18n: I18nContext): string[] {
  const { garments, reasons, repeats, noOther } = day;
  const repeated = garments.find(({ id }) => repeats.includes(id));
  return [
    ...(noOther ? [i18n.t('lang.PLAN_NO_OTHER')] : []),
    ...(repeated
      ? [
          i18n.t('lang.PLAN_REPEAT', {
            args: { name: repeated.name || repeated.category },
          }),
        ]
      : []),
    ...reasons
      .filter(({ kind }) => !TODAY_ONLY.includes(kind))
      .map((reason) => reasonText(reason, garments, i18n)),
  ].slice(0, MAX_REASONS);
}
