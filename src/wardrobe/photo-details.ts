import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GarmentCategory } from './garment-category.enum';
import { GarmentColor } from './garment-color.enum';

/** What could be told about a garment from its photo. */
export interface PhotoDetails {
  category: GarmentCategory;
  /** Such as `t_shirt`. Left out when it could be one of several. */
  type?: string;
  color?: GarmentColor;
  /** Left out when the garment is plain, or when unsure. */
  pattern?: string;
}

interface Word {
  id: string;
  category?: GarmentCategory;
  vector: number[];
}

/**
 * Descriptions such as "a photo of a hoodie", in the same kind of numbers that
 * photos are turned into. How they were made: see models/README.md.
 */
interface Words {
  types: Word[];
  colors: Word[];
  patterns: Word[];
  notClothes: Word[];
}

const PLAIN = 'solid';
/** Patterns that can leave no single colour to name. */
const COLORFUL = new Set([
  'stripes',
  'check',
  'floral',
  'dots',
  'animal',
  'camo',
]);
/**
 * How sure to be before suggesting something. Measured on 713 photos of single
 * garments (category and type) and 100 of them (colour and pattern).
 */
const SURE = {
  category: 0.5,
  type: 0.4,
  color: 0.4,
  pattern: 0.6,
  /** Small logos look like prints, and don't belong in a name. */
  graphic: 0.8,
};

let words: Words | undefined;
const loadWords = (): Words =>
  (words ??= JSON.parse(
    readFileSync(join(process.cwd(), 'models', 'garment-words.json'), 'utf8'),
  ) as Words);

/** Null when the photo doesn't seem to show a garment. */
export function describePhoto(seen: number[]): PhotoDetails | null {
  const { types, colors, patterns, notClothes } = loadWords();
  const kinds = compare(seen, [...types, ...notClothes]);
  const categories = new Map<GarmentCategory, number>();
  for (const { word, share } of kinds) {
    if (!word.category) continue;
    const sum = categories.get(word.category) ?? 0;
    categories.set(word.category, sum + share);
  }
  const [category, sure] = [...categories].sort((a, b) => b[1] - a[1])[0];
  if (sure < SURE.category) return null;

  const type = kinds.find(({ word }) => word.category === category)!;
  const [color] = compare(seen, colors);
  const [pattern] = compare(seen, patterns);
  const patterned =
    pattern.word.id !== PLAIN &&
    pattern.share >=
      (pattern.word.id === 'graphic' ? SURE.graphic : SURE.pattern);

  return {
    category,
    type: type.share >= SURE.type ? nameType(type, kinds) : undefined,
    color: nameColor(color, patterned && COLORFUL.has(pattern.word.id)),
    pattern: patterned ? pattern.word.id : undefined,
  };
}

/** Shirts are easily taken for blouses, but blouses hardly ever for shirts. */
function nameType(best: Match, kinds: Match[]): string {
  const shirt = kinds.find(({ word }) => word.id === 'shirt');
  const either = best.word.id === 'blouse' && !!shirt && shirt.share >= 0.05;
  return either ? 'shirt' : best.word.id;
}

function nameColor(
  { word, share }: Match,
  colorful: boolean,
): GarmentColor | undefined {
  if (share >= SURE.color) return word.id as GarmentColor;
  return colorful ? GarmentColor.PATTERN : undefined;
}

interface Match {
  word: Word;
  share: number;
}

/** How well each word fits, adding up to 1, best first. */
function compare(seen: number[], candidates: Word[]): Match[] {
  const length = Math.hypot(...seen);
  const scores = candidates.map(
    ({ vector }) =>
      (100 * vector.reduce((sum, value, i) => sum + value * seen[i], 0)) /
      length,
  );
  const top = Math.max(...scores);
  const powers = scores.map((score) => Math.exp(score - top));
  const total = powers.reduce((sum, value) => sum + value, 0);
  return candidates
    .map((word, i) => ({ word, share: powers[i] / total }))
    .sort((a, b) => b.share - a.share);
}
