import { fabricFeel, readFibres } from '../fabric';
import { GarmentCategory } from '../garment-category.enum';
import { GarmentColor } from '../garment-color.enum';
import type { GarmentTags } from '../garment-tags';
import { toGarmentColor } from '../photo-colors';
import type { GarmentLookData, Slot } from './garment-look';
import type { Piece } from './outfit-engine';

/** The garment details the owner typed in, which always win over a guess. */
export interface OwnerDetails {
  id: number;
  name?: string | null;
  category: string;
  color?: GarmentColor | null;
  fabric?: string | null;
  tags?: GarmentTags | null;
}

const CATEGORY_SLOTS: Record<string, Slot> = {
  [GarmentCategory.TOPS]: 'top',
  [GarmentCategory.BOTTOMS]: 'bottom',
  [GarmentCategory.DRESSES]: 'dress',
  [GarmentCategory.OUTERWEAR]: 'outerwear',
  [GarmentCategory.FOOTWEAR]: 'footwear',
  [GarmentCategory.BAGS]: 'bag',
  [GarmentCategory.ACCESSORIES]: 'accessory',
};

/** Words that place a custom category such as "Jeans". First match wins. */
const SLOT_WORDS: [RegExp, Slot][] = [
  [/dress(?!\s*(shirt|shoe|pant))|jumpsuit|romper|gown/i, 'dress'],
  [/shoe|boot|sneaker|trainer|sandal|heel|loafer|slipper/i, 'footwear'],
  [/jacket|coat|blazer|parka|outer/i, 'outerwear'],
  [
    /jean|pant|trouser|skirt|legging|chino|jogger|culotte|tights|\bshorts\b/i,
    'bottom',
  ],
  [
    /shirt|tee|blouse|knit|jumper|sweater|pullover|hoodie|cardigan|polo|henley|singlet|\btanks?\b|\bcami|bodysuit|\btops?\b/i,
    'top',
  ],
  [/bag|purse|tote|backpack/i, 'bag'],
  [
    /hat|cap|beanie|scarf|belt|jewel|watch|necklace|earring|glove|tie\b/i,
    'accessory',
  ],
];

const COLOR_HEX: Partial<Record<GarmentColor, string>> = {
  [GarmentColor.RED]: '#c0272d',
  [GarmentColor.PINK]: '#f29bb7',
  [GarmentColor.ORANGE]: '#ee7d22',
  [GarmentColor.YELLOW]: '#f2c832',
  [GarmentColor.GREEN]: '#3f7d4a',
  [GarmentColor.BLUE]: '#2f5fa8',
  [GarmentColor.PURPLE]: '#6b4596',
  [GarmentColor.BLACK]: '#141414',
  [GarmentColor.WHITE]: '#fafafa',
  [GarmentColor.GREY]: '#8c8c8c',
  [GarmentColor.BEIGE]: '#dccbb0',
  [GarmentColor.BROWN]: '#6e4a2f',
  [GarmentColor.GOLD]: '#c9a94e',
  [GarmentColor.SILVER]: '#c4c6c9',
};

const TAG_FORMALITY: Record<string, number> = {
  formal: 5,
  wedding: 4.5,
  'special-event': 4.5,
  work: 3.5,
  'date-night': 3.5,
  party: 3.5,
  'smart-casual': 3,
  preppy: 3,
  casual: 2,
  everyday: 2,
  travel: 2,
  streetwear: 2,
  grunge: 2,
  athleisure: 1,
  gym: 1,
  lounge: 1,
};

const TAG_WARMTH: Record<string, number> = {
  summer: 1.5,
  spring: 2.7,
  transitional: 3,
  autumn: 3.3,
  winter: 4.5,
};

const NAME_WARMTH: [RegExp, number][] = [
  [/puffer|parka|down\b|shearling|fleece|thermal/i, 5],
  [/wool|knit|jumper|sweater|cashmere|hoodie|corduroy|\bcoat\b/i, 4],
  [/linen|tank|cami|singlet|\bshorts\b|sleeveless/i, 1.5],
];

/** Combine what the owner said with what was seen in the photo. */
export function describePiece(
  garment: OwnerDetails,
  seen: { look?: GarmentLookData; photoColors?: string[] },
  daysSinceWorn: number | null,
): Piece {
  const { look } = seen;
  const fibres = readFibres(garment.fabric);
  const feel = fibres ? fabricFeel(fibres) : {};
  return {
    id: garment.id,
    slot: findSlot(garment, look),
    colors: findColors(garment.color, look?.colors ?? seen.photoColors ?? []),
    busy: look
      ? look.pattern !== 'solid' && look.pattern !== 'subtle'
      : garment.color === GarmentColor.PATTERN || undefined,
    formality: blend(
      tagAverage(garment.tags, ['style', 'occasion'], TAG_FORMALITY),
      look?.formality,
    ),
    warmth: findWarmth(garment, look, feel.warmth),
    waterproof:
      look?.waterproof ??
      (/rain|waterproof|gumboot|gore-?tex/i.test(
        `${garment.name ?? ''} ${garment.fabric ?? ''}`,
      ) ||
        undefined),
    breathes: feel.breathes,
    rainShy: feel.rainShy,
    fabric: feel.mostly,
    daysSinceWorn,
  };
}

function findSlot(garment: OwnerDetails, look?: GarmentLookData): Slot {
  return categorySlot(garment.category) ?? look?.slot ?? 'other';
}

/**
 * A tag says it outright. Otherwise the fabric counts as much as the photo, or
 * as the name: a linen jumper is lighter than a wool one.
 */
function findWarmth(
  garment: OwnerDetails,
  look: GarmentLookData | undefined,
  fromFabric: number | undefined,
): number | undefined {
  const fromTags = tagAverage(garment.tags, ['season'], TAG_WARMTH);
  const seen =
    look?.warmth ??
    NAME_WARMTH.find(([words]) => words.test(garment.name ?? ''))?.[1];
  const guesses = [seen, fromFabric].filter((guess) => guess != null);
  return blend(
    fromTags,
    guesses.length
      ? guesses.reduce((sum, guess) => sum + guess, 0) / guesses.length
      : undefined,
  );
}

/** What kind of clothing a category stands for, if its name says so. */
export function categorySlot(name: string): Slot | undefined {
  const category = name.trim();
  return (
    CATEGORY_SLOTS[category.toLowerCase()] ??
    SLOT_WORDS.find(([words]) => words.test(category))?.[1]
  );
}

/** The category, or else the name: "other" says nothing, "Black jeans" does. */
export function garmentSlot(garment: {
  category?: string | null;
  name?: string | null;
}): Slot | undefined {
  return (
    categorySlot(garment.category ?? '') ?? categorySlot(garment.name ?? '')
  );
}

/**
 * Lead with the colour the owner chose. The photo supplies the exact shade
 * when it agrees, and the other colours either way.
 */
function findColors(
  chosen: GarmentColor | null | undefined,
  seen: string[],
): string[] {
  const chosenHex = chosen && COLOR_HEX[chosen];
  if (!chosenHex) return seen;
  const shade = seen.find((hex) => toGarmentColor(hex) === chosen);
  const main = shade ?? chosenHex;
  return [main, ...seen.filter((hex) => hex !== main)];
}

function tagAverage(
  tags: GarmentTags | null | undefined,
  categories: (keyof GarmentTags)[],
  levels: Record<string, number>,
): number | undefined {
  const values = categories
    .flatMap((category) => tags?.[category] ?? [])
    .flatMap((tag) => levels[tag] ?? []);
  if (!values.length) return undefined;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Tags are deliberate, so they count for more than the photo. */
function blend(fromTags?: number, fromPhoto?: number): number | undefined {
  if (fromTags == null) return fromPhoto;
  if (fromPhoto == null) return fromTags;
  return fromTags * 0.7 + fromPhoto * 0.3;
}
