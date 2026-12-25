import type { GarmentPiece } from '../file/cleanup/worn-clothes';
import { GarmentCategory } from './garment-category.enum';

/** Pieces of a worn outfit that a category can stand for, best first. */
const SUITABLE: Record<string, GarmentPiece[]> = {
  [GarmentCategory.TOPS]: ['upper', 'full'],
  [GarmentCategory.OUTERWEAR]: ['full', 'upper'],
  [GarmentCategory.DRESSES]: ['full', 'upper'],
  [GarmentCategory.BOTTOMS]: ['lower'],
};

const CATEGORIES: Record<GarmentPiece, GarmentCategory> = {
  upper: GarmentCategory.TOPS,
  lower: GarmentCategory.BOTTOMS,
  full: GarmentCategory.DRESSES,
};

/** Empty for categories that don't say which piece is meant. */
export const suitablePieces = (category?: string | null): GarmentPiece[] =>
  SUITABLE[category ?? ''] ?? [];

export const pieceCategory = (piece: GarmentPiece): GarmentCategory =>
  CATEGORIES[piece];
