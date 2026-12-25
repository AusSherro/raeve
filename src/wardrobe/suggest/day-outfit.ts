import { daysApart } from '../local-date';
import type { Slot } from './garment-look';
import {
  type DressLevel,
  explain,
  idealWarmth,
  type Piece,
  suggestOutfit,
  type Suggestion,
} from './outfit-engine';
import type { Taste } from './taste';
import type { DayWeather } from './weather.service';

/** Fewest days before wearing a piece again. Other slots may repeat freely. */
const MIN_REST: Partial<Record<Slot, number>> = { top: 7, dress: 7, bottom: 3 };
/** A jumper this far off would be unbearable in the heat. */
const MAX_WARMTH_GAP = 2;
const BODY_SLOTS: Slot[] = ['dress', 'top', 'bottom'];

/** Days each piece is worn or planned, as YYYY-MM-DD by garment id. */
export type Uses = Map<number, string[]>;

export interface DayRequest {
  date: string;
  weather?: DayWeather | null;
  dress?: DressLevel;
  /** The outfit to replace with a different one. */
  replace?: number[];
  /** Other pieces already turned down for this day. */
  avoid?: number[];
  taste?: Taste;
  random?: () => number;
}

type UndatedPiece = Omit<Piece, 'daysSinceWorn'>;

/** An outfit for one day that takes the days around it into account. */
export function suggestForDay(
  pieces: UndatedPiece[],
  uses: Uses,
  { date, replace = [], avoid = [], ...options }: DayRequest,
): Suggestion | null {
  const rested = pieces.map((piece) => ({
    ...piece,
    daysSinceWorn: closestUse(uses.get(piece.id), date),
  }));
  const suggest = (without?: number): Suggestion | null => {
    const choices = withoutMisfits(
      rested.filter(({ id }) => id !== without),
      options.weather,
    );
    return suggestOutfit(withFallback(choices), {
      ...options,
      avoid: [...replace, ...avoid],
    });
  };

  const first = suggest();
  if (!first || !replace.length || !isSame(first, replace)) return first;
  // The best match won again, so take away one piece at a time.
  for (const { id } of first.pieces) {
    const other = suggest(id);
    if (other && bodyCover(other.pieces) >= bodyCover(first.pieces)) {
      return other;
    }
  }
  return first;
}

/** Why an outfit that is already in `uses` for this day was chosen. */
export function explainDay(
  outfit: UndatedPiece[],
  uses: Uses,
  date: string,
  weather?: DayWeather | null,
  taste?: Taste,
): Suggestion['reasons'] {
  return explain(
    outfit.map((piece) => {
      const dates = [...(uses.get(piece.id) ?? [])];
      dates.splice(dates.indexOf(date), 1);
      return { ...piece, daysSinceWorn: closestUse(dates, date) };
    }),
    weather,
    taste,
  );
}

/** Pieces worn again sooner than usual, because little else was free. */
export function findRepeats(
  outfit: UndatedPiece[],
  uses: Uses,
  date: string,
): number[] {
  return outfit
    .filter(({ id, slot }) =>
      uses
        .get(id)
        ?.some((used) => used < date && daysApart(used, date) < minRest(slot)),
    )
    .map(({ id }) => id);
}

export function isSame(outfit: Suggestion, ids: number[]): boolean {
  return (
    outfit.pieces.length === ids.length &&
    outfit.pieces.every(({ id }) => ids.includes(id))
  );
}

function closestUse(dates: string[] | undefined, date: string): number | null {
  return dates?.length
    ? Math.min(...dates.map((used) => daysApart(used, date)))
    : null;
}

function isRested({ slot, daysSinceWorn }: Piece): boolean {
  return daysSinceWorn == null || daysSinceWorn >= minRest(slot);
}

function minRest(slot: Slot): number {
  return MIN_REST[slot] ?? 0;
}

/** Leave out clothes far too warm or thin, where there is something better. */
function withoutMisfits(pieces: Piece[], weather?: DayWeather | null) {
  if (!weather) return pieces;
  const ideal = idealWarmth(weather);
  const suits = ({ slot, warmth }: Piece) =>
    warmth == null ||
    !BODY_SLOTS.includes(slot) ||
    Math.abs(warmth - ideal) <= MAX_WARMTH_GAP;
  return pieces.filter(
    (piece) =>
      suits(piece) ||
      !pieces.some((other) => other.slot === piece.slot && suits(other)),
  );
}

/** 2 for a dress or a top with a bottom, 1 for half of that, 0 for neither. */
function bodyCover(pieces: Piece[]): number {
  const has = (slot: Slot) => pieces.some((piece) => piece.slot === slot);
  return has('dress') ? 2 : Number(has('top')) + Number(has('bottom'));
}

/** A small wardrobe has to repeat something: whatever has rested longest. */
function withFallback(all: Piece[]): Piece[] {
  const fresh = all.filter(isRested);
  if (bodyCover(fresh) === 2) return fresh;
  return [
    ...fresh,
    ...BODY_SLOTS.filter(
      (slot) => !fresh.some((piece) => piece.slot === slot),
    ).flatMap((slot) => {
      const choices = all.filter((piece) => piece.slot === slot);
      const longest = Math.max(...choices.map((p) => p.daysSinceWorn ?? 0));
      return choices.filter((p) => p.daysSinceWorn === longest);
    }),
  ];
}
