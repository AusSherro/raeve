import { GarmentCategory } from './garment-category.enum';

/** How a garment is displayed on the rail. */
export type HangKind = 'hanger' | 'clips' | 'hook' | 'floor';

/** Which side of a composed look a garment belongs to. */
export type LookSlot = 'body' | 'side';

const HANG_KINDS: Record<string, HangKind> = {
  [GarmentCategory.TOPS]: 'hanger',
  [GarmentCategory.DRESSES]: 'hanger',
  [GarmentCategory.OUTERWEAR]: 'hanger',
  [GarmentCategory.BAGS]: 'hook',
  [GarmentCategory.ACCESSORIES]: 'hook',
  [GarmentCategory.FOOTWEAR]: 'floor',
};

const SIDE_CATEGORIES = new Set<string>([
  GarmentCategory.OUTERWEAR,
  GarmentCategory.BAGS,
  GarmentCategory.ACCESSORIES,
  GarmentCategory.FOOTWEAR,
]);

/** Clip hangers hold anything, so custom categories fall back to them. */
export function hangKind(category?: string | null): HangKind {
  return HANG_KINDS[category ?? ''] ?? 'clips';
}

export function lookSlot(category?: string | null): LookSlot {
  return SIDE_CATEGORIES.has(category ?? '') ? 'side' : 'body';
}
