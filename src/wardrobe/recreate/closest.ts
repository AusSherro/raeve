import { hexToOklch } from '../photo-colors';
import { colorDistance, isSameKind } from '../shop-check/similar';

/** What is known about a garment, in a photo of an outfit or at home. */
export interface Features {
  /** Such as `t_shirt`. */
  type?: string;
  /** `#rrggbb`, main colour first. */
  colors: string[];
  /** Such as `stripes`, or PLAIN. Left out when it isn't known. */
  pattern?: string;
  /** What the photo reading model saw, scaled to length 1. */
  seen?: number[];
}

export const PLAIN = 'plain';

/** How well a garment stands in for the one in the photo. */
export type Closeness = 'close' | 'near' | 'far';

/** Kinds that give an outfit the same shape, if not the same look. */
const FAMILIES = [
  ['t_shirt', 'polo', 'tank', 'blouse', 'long_sleeve'],
  ['shirt', 'blouse', 'long_sleeve', 'polo'],
  ['long_sleeve', 'sweater', 'sweatshirt', 'hoodie', 'cardigan'],
  ['jacket', 'denim_jacket', 'leather_jacket', 'vest'],
  ['coat', 'blazer'],
  ['cardigan', 'jacket', 'blazer'],
  ['coat', 'puffer'],
  ['jeans', 'trousers', 'joggers', 'leggings'],
  ['dress', 'jumpsuit'],
  ['heels', 'sandals', 'shoes'],
  ['sneakers', 'shoes'],
  ['boots', 'shoes'],
  ['hat', 'cap', 'beanie'],
  ['handbag', 'backpack'],
];

/** How much each part counts. Colour is what people notice first. */
const WEIGHTS = { color: 0.45, kind: 0.3, pattern: 0.1, photo: 0.15 };
/** Photos of clothes are about this much alike, from unrelated to the same. */
const PHOTO_RANGE = [0.45, 0.85];
/** At this distance, two colours count as half the same. */
const HALF_COLOR = 0.13;
/** Light and shade in a photo change how light a colour looks. */
const LIGHTNESS_WEIGHT = 0.75;

/** From 0 to 1. Whatever isn't known about either is left out. */
export function closeness(wanted: Features, owned: Features): number {
  const parts: [number, number | undefined][] = [
    [WEIGHTS.color, colorLikeness(wanted.colors, owned.colors)],
    [WEIGHTS.kind, kindLikeness(wanted.type, owned.type)],
    [WEIGHTS.pattern, patternLikeness(wanted.pattern, owned.pattern)],
    [WEIGHTS.photo, photoLikeness(wanted.seen, owned.seen)],
  ];
  let sum = 0;
  let weights = 0;
  for (const [weight, value] of parts) {
    if (value === undefined) continue;
    sum += weight * value;
    weights += weight;
  }
  return weights ? sum / weights : 0;
}

const CLOSE = 0.72;
const NEAR = 0.52;

/**
 * A garment of another colour or another kind is never called close, however
 * much the rest agrees.
 */
export function judge(wanted: Features, owned: Features): Closeness {
  const score = closeness(wanted, owned);
  const color = colorLikeness(wanted.colors, owned.colors) ?? 1;
  const kind = kindLikeness(wanted.type, owned.type) ?? 1;
  if (score >= CLOSE && color >= 0.5 && kind >= 0.9) return 'close';
  return score >= NEAR ? 'near' : 'far';
}

export function kindLikeness(a?: string, b?: string): number | undefined {
  if (!a || !b) return undefined;
  if (a === b) return 1;
  if (isSameKind(a, b)) return 0.9;
  const related = FAMILIES.some(
    (kinds) => kinds.includes(a) && kinds.includes(b),
  );
  return related ? 0.6 : 0;
}

const patternLikeness = (a?: string, b?: string) =>
  a && b ? Number(a === b) : undefined;

/** Mostly the main colour; the others separate a striped tee from a plain one. */
function colorLikeness(a: string[], b: string[]): number | undefined {
  if (!a.length || !b.length) return undefined;
  const main = sameColor(a[0], b[0]);
  const nearest = (hex: string, others: string[]) =>
    Math.max(...others.map((other) => sameColor(hex, other)));
  // Which of two colours covers more of a garment is often a toss-up.
  const swapped = (nearest(a[0], b) + nearest(b[0], a)) / 2;
  return 0.7 * main + 0.3 * swapped;
}

/** From 0 to 1, for two `#rrggbb` colours. */
export function sameColor(one: string, two: string): number {
  const [a, b] = [hexToOklch(one), hexToOklch(two)];
  const distance = Math.hypot(
    (a.l - b.l) * LIGHTNESS_WEIGHT,
    colorDistance(a, b) * 1.5,
  );
  return 0.5 ** ((distance / HALF_COLOR) ** 2);
}

function photoLikeness(a?: number[], b?: number[]): number | undefined {
  if (!a || !b) return undefined;
  const alike = a.reduce((sum, value, i) => sum + value * b[i], 0);
  const [low, high] = PHOTO_RANGE;
  return Math.max(0, Math.min(1, (alike - low) / (high - low)));
}
