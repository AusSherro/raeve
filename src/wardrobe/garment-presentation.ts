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
