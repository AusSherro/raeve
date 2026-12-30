import type { Fibre } from '../fabric';
import { hexToOklch, type Oklch } from '../photo-colors';
import type { Slot } from './garment-look';
import { findFavourite, matchTaste, pieceTaste, type Taste } from './taste';
import type { DayWeather } from './weather.service';

/** Everything the engine knows about one garment. Unknown facts are left out. */
export interface Piece {
  id: number;
  slot: Slot;
  /** `#rrggbb`, main colour first. */
  colors: string[];
  /** Has a pattern that is noticeable from a few steps away. */
  busy?: boolean;
  /** 1 (lounge) to 5 (black tie). */
  formality?: number;
  /** 1 (hot days) to 5 (freezing). */
  warmth?: number;
  waterproof?: boolean;
  /** Lets the heat out (natural fabrics) or doesn't (synthetic ones). */
  breathes?: boolean;
  /** Marked by water, such as suede. */
  rainShy?: boolean;
  /** What it is mostly made of. */
  fabric?: Fibre;
  /** Null when never worn. */
  daysSinceWorn: number | null;
}

export type DressLevel = 'casual' | 'smart' | 'formal';

export interface SuggestOptions {
  weather?: DayWeather | null;
  dress?: DressLevel;
  /** Pieces that must be in the outfit. */
  keep?: number[];
  /** Pieces from the last suggestion, used again only if little else fits. */
  avoid?: number[];
  /** What the wearer likes, learned from their ratings. */
  taste?: Taste;
  /** Replaceable for tests. */
  random?: () => number;
}

export type Reason =
  | { kind: 'neutral' | 'tonal' | 'contrast' }
  | { kind: 'accent' | 'rested' | 'liked'; pieceId: number }
  | { kind: 'cold' | 'mild' | 'hot' | 'rain' }
  | { kind: 'fabric_cold' | 'fabric_hot'; fabric: Fibre };

export interface Suggestion {
  pieces: Piece[];
  reasons: Reason[];
}

const WEAR_ORDER: Slot[] = [
  'dress',
  'top',
  'bottom',
  'outerwear',
  'footwear',
  'accessory',
  'bag',
  'other',
];
const EXTRA_SLOTS: Slot[] = ['outerwear', 'accessory', 'bag'];
/** Enough to find a good match without comparing a huge wardrobe in full. */
const MAX_PER_SLOT = 16;
const MAX_SHOES = 10;
const MAX_FINALISTS = 30;
/** How much worse an outfit may score for the sake of a finishing touch. */
const EXTRA_BONUS = 0.15;
const RESTED_DAYS = 30;
const COAT_BELOW = 16;
const NO_COAT_ABOVE = 22;
const RAIN_LIKELY = 55;
/** Days with an ideal warmth beyond these are cold or hot. */
const COLD_FROM = 3.6;
const HOT_UNTIL = 2;
/** Fabrics worth naming as the reason, on a hot and on a cold day. */
const COOL_FABRICS: Fibre[] = ['linen', 'hemp'];
const WARM_FABRICS: Fibre[] = ['wool', 'cashmere', 'fleece', 'down'];
const DRESS_TARGET: Record<DressLevel, number> = {
  casual: 2,
  smart: 3.2,
  formal: 4.5,
};

/** Pick one complete outfit, or null when there is nothing to choose from. */
export function suggestOutfit(
  pieces: Piece[],
  options: SuggestOptions = {},
): Suggestion | null {
  const random = options.random ?? Math.random;
  const avoid = new Set(options.avoid);
  const noise = new Map(pieces.map((piece) => [piece.id, random() * 0.7]));
  const own = (piece: Piece) =>
    pieceScore(piece, options) +
    noise.get(piece.id)! -
    (avoid.has(piece.id) ? 0.5 : 0);
  const score = (outfit: Piece[]) =>
    matchScore(outfit) +
    (options.taste ? matchTaste(options.taste, outfit) : 0) +
    average(outfit.map(own)) * 1.4;

  const slots = shortlist(pieces, options.keep ?? [], own);
  let outfits = baseOutfits(slots);
  if (!outfits.length) return lastResort(pieces, random);

  const shoes = slots.get('footwear') ?? [];
  if (shoes.length) {
    outfits = outfits.flatMap((outfit) =>
      shoes.map((shoe) => [...outfit, shoe]),
    );
  }
  const kept = new Set(options.keep);
  const best = outfits
    .map((outfit) => ({ outfit, value: score(outfit) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, MAX_FINALISTS)
    .map(({ outfit }) => addExtras(outfit, slots, kept, options, score))
    .map((outfit) => ({ outfit, value: score(outfit) }))
    .reduce((a, b) => (b.value > a.value ? b : a)).outfit;

  best.sort((a, b) => WEAR_ORDER.indexOf(a.slot) - WEAR_ORDER.indexOf(b.slot));
  return {
    pieces: best,
    reasons: explain(best, options.weather, options.taste),
  };
}

/** The best few pieces per slot. A kept piece is the only choice in its slot. */
function shortlist(
  pieces: Piece[],
  keep: number[],
  own: (piece: Piece) => number,
): Map<Slot, Piece[]> {
  const slots = new Map<Slot, Piece[]>();
  for (const piece of pieces) {
    slots.set(piece.slot, [...(slots.get(piece.slot) ?? []), piece]);
  }
  const kept = pieces.filter((piece) => keep.includes(piece.id));
  for (const [slot, choices] of slots) {
    const fixed = kept.filter((piece) => piece.slot === slot);
    slots.set(
      slot,
      fixed.length
        ? fixed.slice(0, 1)
        : choices
            .sort((a, b) => own(b) - own(a))
            .slice(0, slot === 'footwear' ? MAX_SHOES : MAX_PER_SLOT),
    );
  }
  if (kept.some(({ slot }) => slot === 'dress')) {
    slots.delete('top');
    slots.delete('bottom');
  } else if (kept.some(({ slot }) => slot === 'top' || slot === 'bottom')) {
    slots.delete('dress');
  }
  return slots;
}

/** A dress, or a top with a bottom. Half an outfit if that is all there is. */
function baseOutfits(slots: Map<Slot, Piece[]>): Piece[][] {
  const dresses = (slots.get('dress') ?? []).map((dress) => [dress]);
  const tops = slots.get('top') ?? [];
  const bottoms = slots.get('bottom') ?? [];
  if (tops.length && bottoms.length) {
    return [
      ...dresses,
      ...tops.flatMap((top) => bottoms.map((bottom) => [top, bottom])),
    ];
  }
  if (dresses.length) return dresses;
  return [...tops, ...bottoms].map((piece) => [piece]);
}

function addExtras(
  outfit: Piece[],
  slots: Map<Slot, Piece[]>,
  kept: Set<number>,
  options: SuggestOptions,
  score: (outfit: Piece[]) => number,
): Piece[] {
  let result = outfit;
  for (const slot of EXTRA_SLOTS) {
    const choices = (slots.get(slot) ?? []).filter(
      (piece) =>
        kept.has(piece.id) ||
        slot !== 'outerwear' ||
        coatFits(piece, options.weather),
    );
    if (!choices.length) continue;
    const best = choices
      .map((piece) => [...result, piece])
      .reduce((a, b) => (score(b) > score(a) ? b : a));
    const required =
      slot === 'outerwear' || choices.some(({ id }) => kept.has(id));
    // A bag or scarf that spoils the outfit is better left at home.
    if (required || score(best) + EXTRA_BONUS >= score(result)) result = best;
  }
  return result;
}

/** Whether a coat belongs in today's outfit. Without a forecast, it does. */
function coatFits(coat: Piece, weather?: DayWeather | null): boolean {
  if (!weather) return true;
  const rain = weather.rainChance >= RAIN_LIKELY;
  if (weather.high >= NO_COAT_ABOVE) {
    return rain && coat.waterproof === true && (coat.warmth ?? 5) <= 3;
  }
  return rain || weather.low < COAT_BELOW;
}

/** Wardrobes with only unusual categories still get something to look at. */
function lastResort(pieces: Piece[], random: () => number): Suggestion | null {
  const bySlot = new Map<Slot, Piece[]>();
  for (const piece of pieces) {
    bySlot.set(piece.slot, [...(bySlot.get(piece.slot) ?? []), piece]);
  }
  if (!bySlot.size) return null;
  return {
    pieces: WEAR_ORDER.flatMap((slot) => {
      const choices = bySlot.get(slot);
      return choices ? [choices[Math.floor(random() * choices.length)]] : [];
    }),
    reasons: [],
  };
}

/** How well a piece suits the day on its own. */
function pieceScore(piece: Piece, options: SuggestOptions): number {
  let score = restScore(piece.daysSinceWorn);
  if (options.taste) score += pieceTaste(options.taste, piece);
  if (options.dress && piece.formality != null) {
    score -= Math.abs(piece.formality - DRESS_TARGET[options.dress]) * 0.7;
  }
  const { weather } = options;
  if (weather && isClothing(piece)) {
    const ideal = idealWarmth(weather);
    if (piece.warmth != null) {
      score += 0.4 - Math.abs(piece.warmth - ideal) * 0.45;
    } else if (ideal >= COLD_FROM) {
      // Something known to be warm is the safer choice in the cold.
      score -= 0.5;
    }
  }
  if (
    weather &&
    weather.rainChance >= RAIN_LIKELY &&
    piece.waterproof &&
    (piece.slot === 'outerwear' || piece.slot === 'footwear')
  ) {
    score += 0.8;
  }
  if (weather && piece.breathes != null && isClothing(piece)) {
    if (idealWarmth(weather) <= HOT_UNTIL)
      score += piece.breathes ? 0.2 : -0.25;
  }
  if (weather && weather.rainChance >= RAIN_LIKELY && piece.rainShy) {
    score -= 0.8;
  }
  return score;
}

function restScore(days: number | null): number {
  if (days == null || days >= RESTED_DAYS) return 0.3;
  if (days <= 2) return -0.9;
  return days <= 7 ? -0.4 : 0;
}

/** The clothing warmth, 1 to 5, that suits a day. */
export function idealWarmth(weather: DayWeather): number {
  const feels = weather.high * 0.6 + weather.low * 0.4;
  return Math.min(5, Math.max(1, 5 - feels / 7.5));
}

function isClothing({ slot }: Piece): boolean {
  return ['top', 'bottom', 'dress', 'outerwear'].includes(slot);
}

/** How well the pieces go together. */
export function matchScore(outfit: Piece[]): number {
  let harmony = 0;
  let pairs = 0;
  for (let i = 0; i < outfit.length; i++) {
    for (let j = i + 1; j < outfit.length; j++) {
      const value = pairHarmony(outfit[i], outfit[j]);
      if (value == null) continue;
      harmony += value;
      pairs++;
    }
  }
  const busy = outfit.filter((piece) => piece.busy).length;
  return (
    (pairs ? harmony / pairs : 0) * 1.6 -
    Math.max(0, busy - 1) * 0.8 -
    formalityClash(outfit)
  );
}

function formalityClash(outfit: Piece[]): number {
  const levels = outfit.flatMap(({ formality }) => formality ?? []);
  if (levels.length < 2) return 0;
  const gap = Math.max(...levels) - Math.min(...levels);
  return Math.max(0, gap - 1) * 0.7;
}

/** From -1 (clash) to 1 (great together). Undefined if a colour is unknown. */
function pairHarmony(a: Piece, b: Piece): number | undefined {
  if (!a.colors.length || !b.colors.length) return undefined;
  const main = colorHarmony(hexToOklch(a.colors[0]), hexToOklch(b.colors[0]));
  // A shirt that picks up the colour of the trousers ties the two together.
  const echoes = [
    ...a.colors.slice(1).map((hex) => [hex, b.colors[0]]),
    ...b.colors.slice(1).map((hex) => [hex, a.colors[0]]),
  ].some(([one, two]) => isSameColor(hexToOklch(one), hexToOklch(two)));
  return Math.min(1, main + (echoes ? 0.35 : 0));
}

export function colorHarmony(a: Oklch, b: Oklch): number {
  const neutrals = Number(isNeutral(a)) + Number(isNeutral(b));
  if (neutrals === 2) return 0.55;
  if (neutrals === 1) return 0.7;

  const hueGap = hueDistance(a, b);
  if (hueGap < 25) return Math.abs(a.l - b.l) > 0.1 ? 0.65 : 0.4;
  if (hueGap < 60) return 0.25;
  if (hueGap < 110) return -0.6;
  if (hueGap < 150) return -0.2;
  // Opposite colours work when at least one of them is muted.
  return Math.min(a.c, b.c) < 0.12 ? 0.45 : -0.3;
}

/** Black, white, grey, tan, brown, navy and denim go with anything. */
export function isNeutral({ l, c, h }: Oklch): boolean {
  if (c < 0.045 || (l < 0.35 && c < 0.09)) return true;
  if (h >= 40 && h < 110 && c < 0.09) return true;
  return h >= 230 && h < 285 && c < 0.09;
}

function hueDistance(a: Oklch, b: Oklch): number {
  const gap = Math.abs(a.h - b.h);
  return Math.min(gap, 360 - gap);
}

function isSameColor(a: Oklch, b: Oklch): boolean {
  if (isNeutral(a) || isNeutral(b)) {
    return isNeutral(a) && isNeutral(b) && Math.abs(a.l - b.l) < 0.12;
  }
  return hueDistance(a, b) < 20 && Math.abs(a.l - b.l) < 0.2;
}

export function explain(
  outfit: Piece[],
  weather?: DayWeather | null,
  taste?: Taste,
): Reason[] {
  const rested = outfit.find(
    (piece) =>
      isClothing(piece) &&
      (piece.daysSinceWorn == null || piece.daysSinceWorn >= RESTED_DAYS),
  );
  const favourite = taste && findFavourite(taste, outfit);
  return [
    explainColors(outfit),
    weather ? explainWeather(outfit, weather) : undefined,
    favourite && { kind: 'liked' as const, pieceId: favourite.id },
    rested && { kind: 'rested' as const, pieceId: rested.id },
  ].filter((reason): reason is Reason => reason != null);
}

function explainColors(outfit: Piece[]): Reason | undefined {
  const known = outfit
    .filter(({ colors }) => colors.length)
    .map((piece) => ({ piece, color: hexToOklch(piece.colors[0]) }));
  if (known.length < 2) return undefined;
  const vivid = known.filter(({ color }) => !isNeutral(color));
  if (!vivid.length) return { kind: 'neutral' };
  if (vivid.length === 1) {
    return { kind: 'accent', pieceId: vivid[0].piece.id };
  }
  const gaps = vivid
    .slice(1)
    .map(({ color }) => hueDistance(vivid[0].color, color));
  if (gaps.every((gap) => gap < 25)) return { kind: 'tonal' };
  return gaps.some((gap) => gap >= 150) ? { kind: 'contrast' } : undefined;
}

function explainWeather(
  outfit: Piece[],
  weather: DayWeather,
): Reason | undefined {
  const coat = outfit.find(({ slot }) => slot === 'outerwear');
  if (weather.rainChance >= RAIN_LIKELY && coat?.waterproof) {
    return { kind: 'rain' };
  }
  const levels = outfit
    .filter(isClothing)
    .flatMap(({ warmth }) => warmth ?? []);
  if (!levels.length) return undefined;
  // Only claim the outfit suits the day when what we know supports it.
  const ideal = idealWarmth(weather);
  if (Math.abs(average(levels) - ideal) > 1.2) return undefined;
  const wearing = (fabrics: Fibre[]) =>
    outfit
      .filter(isClothing)
      .find(({ fabric }) => fabric && fabrics.includes(fabric))?.fabric;
  if (ideal >= COLD_FROM) {
    const fabric = wearing(WARM_FABRICS);
    return fabric ? { kind: 'fabric_cold', fabric } : { kind: 'cold' };
  }
  if (ideal > HOT_UNTIL) return { kind: 'mild' };
  const fabric = wearing(COOL_FABRICS);
  return fabric ? { kind: 'fabric_hot', fabric } : { kind: 'hot' };
}

function average(values: number[]): number {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
}
