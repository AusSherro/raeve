import { ACCESSORIES } from '../file/cleanup/accessories';
import type { GarmentPiece } from '../file/cleanup/worn-clothes';
import { GarmentCategory } from './garment-category.enum';

/** Pieces of a worn outfit that a category can stand for, best first. */
const SUITABLE: Record<string, GarmentPiece[]> = {
  [GarmentCategory.TOPS]: ['upper', 'full'],
  [GarmentCategory.OUTERWEAR]: ['full', 'upper'],
  [GarmentCategory.DRESSES]: ['full', 'upper'],
  [GarmentCategory.BOTTOMS]: ['lower'],
  [GarmentCategory.FOOTWEAR]: ['shoes'],
  [GarmentCategory.BAGS]: ['bag'],
  [GarmentCategory.ACCESSORIES]: ['hat'],
};

const CATEGORIES: Record<GarmentPiece, GarmentCategory> = {
  upper: GarmentCategory.TOPS,
  lower: GarmentCategory.BOTTOMS,
  full: GarmentCategory.DRESSES,
  shoes: GarmentCategory.FOOTWEAR,
  bag: GarmentCategory.BAGS,
  hat: GarmentCategory.ACCESSORIES,
};

/** Empty for categories that don't say which piece is meant. */
export const suitablePieces = (category?: string | null): GarmentPiece[] =>
  SUITABLE[category ?? ''] ?? [];

export const pieceCategory = (piece: GarmentPiece): GarmentCategory =>
  CATEGORIES[piece];

/** A top may turn out to be a coat, but shoes are always footwear. */
const POSSIBLE: Partial<Record<GarmentPiece, GarmentCategory[]>> = {
  upper: [
    GarmentCategory.TOPS,
    GarmentCategory.OUTERWEAR,
    GarmentCategory.DRESSES,
  ],
  full: [
    GarmentCategory.DRESSES,
    GarmentCategory.OUTERWEAR,
    GarmentCategory.TOPS,
    GarmentCategory.BOTTOMS,
  ],
};

export const canBe = (piece: GarmentPiece, category: string): boolean =>
  ((POSSIBLE[piece] ?? [pieceCategory(piece)]) as string[]).includes(category);

/** Clothes, as opposed to shoes, bags and hats. */
export const isClothing = (piece: GarmentPiece): boolean =>
  !(ACCESSORIES as readonly string[]).includes(piece);
