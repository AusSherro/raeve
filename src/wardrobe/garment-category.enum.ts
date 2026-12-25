/**
 * Built-in categories are stored in lower case. Phones capitalise the first
 * letter, and "Tops" must not become a second category beside "tops".
 */
export function normalizeCategory(category: string): string {
  const trimmed = category.trim();
  const key = trimmed.toLowerCase();
  const builtIn = Object.values(GarmentCategory) as string[];
  return builtIn.includes(key) ? key : trimmed;
}

export enum GarmentCategory {
  ACCESSORIES = 'accessories',
  BAGS = 'bags',
  OUTERWEAR = 'outerwear',
  DRESSES = 'dresses',
  TOPS = 'tops',
  BOTTOMS = 'bottoms',
  FOOTWEAR = 'footwear',
  OTHER = 'other',
}
