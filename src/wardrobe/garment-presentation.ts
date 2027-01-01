import { GarmentCategory } from './garment-category.enum';
import { categorySlot, garmentSlot } from './suggest/describe-piece';
import type { Slot } from './suggest/garment-look';

/** How a garment is displayed on the rail. */
export type HangKind = 'hanger' | 'clips' | 'hook' | 'floor';

/** Which side of a composed look a garment belongs to. */
export type LookSlot = 'body' | 'side';

const HANG_KINDS: Partial<Record<Slot, HangKind>> = {
  top: 'hanger',
  dress: 'hanger',
  outerwear: 'hanger',
  bag: 'hook',
  accessory: 'hook',
  footwear: 'floor',
};

const SIDE = new Set<Slot>(['outerwear', 'bag', 'accessory', 'footwear']);

/** Clip hangers hold anything, so categories that say nothing get them. */
export function hangKind(category?: string | null): HangKind {
  const slot = categorySlot(category ?? '');
  return (slot && HANG_KINDS[slot]) ?? 'clips';
}

/** Head to toe, then what you carry; categories of your own come last. */
const WEARING_ORDER = [
  'tops',
  'bottoms',
  'dresses',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
];

export function byWearingOrder(categories: string[]): string[] {
  const place = (category: string) =>
    (WEARING_ORDER.indexOf(category) + 1 || WEARING_ORDER.length + 1) - 1;
  return [...categories].sort((a, b) => place(a) - place(b));
}

export interface Named {
  category?: string | null;
  name?: string | null;
}

/** Where a garment is worn, also for categories of your own such as "Jeans". */
export function wornAs(garment: Named): Slot {
  return garmentSlot(garment) ?? 'other';
}

export function lookSlot(garment: Named): LookSlot {
  return SIDE.has(wornAs(garment)) ? 'side' : 'body';
}

/** Worn over (high) or under (low) other tops. First match wins. */
const LAYER_WORDS: [RegExp, number][] = [
  [/cardigan|hoodie|hooded|zip[- ]?up|shacket|overshirt|\bvest\b/i, 4],
  [
    /jumper|sweat|pullover|knit|fleece|cashmere|(crew|roll|turtle|polo)[- ]?neck/i,
    3,
  ],
  [/singlet|\btanks?\b|\bcami|bodysuit|thermal|under/i, 0],
  [/t-?shirt|\btees?\b/i, 1],
];

/** How far out a top is worn: a tee goes under a jumper, never over it. */
export function layerDepth({ category, name }: Named): number {
  const words = `${name ?? ''} ${category ?? ''}`;
  return LAYER_WORDS.find(([pattern]) => pattern.test(words))?.[1] ?? 2;
}

/**
 * What goes in the middle of a composed look. Two or more tops are layered,
 * the innermost first; equal ones stay in the order they were added.
 */
export function lookBody<T extends Named>(
  garments: Iterable<T> = [],
): { layers?: T[]; pieces: T[] } {
  const pieces = [...garments].filter((one) => lookSlot(one) === 'body');
  const tops = pieces.filter((one) => wornAs(one) === 'top');
  if (tops.length < 2) return { pieces };
  return {
    layers: tops.sort((a, b) => layerDepth(a) - layerDepth(b)),
    pieces: pieces.filter((one) => wornAs(one) !== 'top'),
  };
}

const NEUTRAL = new Set([
  'white',
  'beige',
  'brown',
  'black',
  'grey',
  'silver',
  'pattern',
  'other',
]);

/** The biggest areas of colour come first. */
const TINT_ORDER: string[] = [
  GarmentCategory.DRESSES,
  GarmentCategory.BOTTOMS,
  GarmentCategory.TOPS,
  GarmentCategory.OUTERWEAR,
];

/** The garment colour that a look's card takes after: a real one if it can. */
export function lookTint(
  garments: Iterable<{ category?: string; color?: string | null }> | undefined,
): string {
  const rank = (category?: string) => {
    const index = TINT_ORDER.indexOf(category ?? '');
    return index < 0 ? TINT_ORDER.length : index;
  };
  const colors = [...(garments ?? [])]
    .sort((a, b) => rank(a.category) - rank(b.category))
    .flatMap(({ color }) => (color ? [color] : []));
  return colors.find((color) => !NEUTRAL.has(color)) ?? colors[0] ?? '';
}
