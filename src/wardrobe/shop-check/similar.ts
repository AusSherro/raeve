import { GarmentColor } from '../garment-color.enum';
import { hexToOklch, type Oklch, toGarmentColor } from '../photo-colors';
import type { Piece } from '../suggest/outfit-engine';

/** One garment, as far as telling it apart from another goes. */
export interface Likeness {
  piece: Piece;
  /** Such as `t_shirt`. */
  type?: string;
  color?: GarmentColor | null;
  /** Such as `stripes`. Left out for plain garments. */
  pattern?: string;
  /** What the photo reading model saw, scaled to length 1. */
  seen?: number[];
}

/**
 * How alike two photos must be, from 0 to 1. Set by eye on pairs from 341
 * photos of single garments: from 0.86 they could pass for each other whatever
 * they are called, unless a plain colour differs; from 0.7 they do if type and
 * colour are known to be the same.
 */
const TWINS = 0.86;
const ALIKE = 0.7;

/** Kinds that do the same job in a wardrobe. */
const SAME_KIND = [
  ['shirt', 'blouse'],
  ['sweater', 'sweatshirt'],
  ['trousers', 'joggers'],
  ['hat', 'cap'],
];

/** Names in shops and wardrobes, for garments without a readable photo. */
const TYPE_WORDS: [RegExp, string][] = [
  [/denim jacket|jean jacket/i, 'denim_jacket'],
  [/leather jacket/i, 'leather_jacket'],
  [/puffer/i, 'puffer'],
  [/blazer/i, 'blazer'],
  [/\bcoat\b|trench|parka/i, 'coat'],
  [/jacket|bomber/i, 'jacket'],
  [/\bpolo\b/i, 'polo'],
  [/t-?shirt|\btee\b/i, 't_shirt'],
  [/\btank|singlet|\bcami/i, 'tank'],
  [/hoodie/i, 'hoodie'],
  [/sweatshirt/i, 'sweatshirt'],
  [/cardigan/i, 'cardigan'],
  [/jumper|sweater|pullover/i, 'sweater'],
  [/blouse/i, 'blouse'],
  [/jumpsuit|playsuit|romper/i, 'jumpsuit'],
  [/dress(?!\s*(shirt|shoe|pant))/i, 'dress'],
  [/shirt/i, 'shirt'],
  [/jeans?\b/i, 'jeans'],
  [/leggings?/i, 'leggings'],
  [/joggers?|track ?pants?|sweatpants?/i, 'joggers'],
  [/\bshorts\b/i, 'shorts'],
  [/skirt/i, 'skirt'],
  [/trousers?|chinos?|pants?\b/i, 'trousers'],
  [/sneakers?|trainers?/i, 'sneakers'],
  [/boots?\b/i, 'boots'],
  [/sandals?/i, 'sandals'],
  [/heels?\b/i, 'heels'],
  [/backpack/i, 'backpack'],
  [/scarf/i, 'scarf'],
  [/\bbelt/i, 'belt'],
  [/beanie/i, 'beanie'],
];

export const typeFromName = (name?: string | null): string | undefined =>
  TYPE_WORDS.find(([words]) => words.test(name ?? ''))?.[1];

export const toLength1 = (seen: number[]): number[] => {
  const length = Math.hypot(...seen);
  return seen.map((value) => value / length);
};

/** The garments that could stand in for `find`, closest first. */
export function findSimilar<T extends Likeness>(find: Likeness, owned: T[]) {
  return owned
    .map((garment) => ({ garment, score: likeness(find, garment) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ garment }) => garment);
}

/** 0 when they are different things to own. */
function likeness(a: Likeness, b: Likeness): number {
  if (a.piece.slot !== b.piece.slot) return 0;
  const { seen } = b;
  const alike =
    a.seen && seen
      ? a.seen.reduce((sum, value, i) => sum + value * seen[i], 0)
      : undefined;
  // Unread photos say nothing about patterns.
  if (alike !== undefined && a.pattern !== b.pattern) return 0;
  const sameShade = isSameShade(a, b);
  if (alike !== undefined && alike >= TWINS) {
    // Which colour of a striped shirt counts as its own is a toss-up.
    return a.pattern || sameShade !== false ? alike : 0;
  }
  if (!isSameKind(a.type, b.type) || !sameShade) return 0;
  if (alike !== undefined) return alike >= ALIKE ? alike : 0;
  return ALIKE;
}

export function isSameKind(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return (
    a === b || SAME_KIND.some((kinds) => kinds.includes(a) && kinds.includes(b))
  );
}

/** Undefined when the colour of either isn't known. */
function isSameShade(a: Likeness, b: Likeness): boolean | undefined {
  const name = ({ color, piece }: Likeness) =>
    color ?? (piece.colors.length ? toGarmentColor(piece.colors[0]) : null);
  if (!name(a) || !name(b)) return undefined;
  const isSameName = name(a) === name(b);
  if (isSameName && name(a) === GarmentColor.PATTERN) return true;
  if (!a.piece.colors.length || !b.piece.colors.length) return isSameName;
  const [one, two] = [a, b].map(({ piece }) => hexToOklch(piece.colors[0]));
  const lighter = Math.abs(one.l - two.l);
  // Sky blue and navy have the same name, but not the same use. Navy and black
  // have different names, but can be hard to tell apart.
  return isSameName
    ? lighter < 0.3
    : lighter < 0.1 && colorDistance(one, two) < 0.04;
}

/** How far apart two colours are, leaving out how light they are. */
export function colorDistance(a: Oklch, b: Oklch): number {
  const turn = ((a.h - b.h) * Math.PI) / 180;
  return Math.sqrt(a.c ** 2 + b.c ** 2 - 2 * a.c * b.c * Math.cos(turn));
}
