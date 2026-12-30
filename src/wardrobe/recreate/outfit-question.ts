import Joi from 'joi';
import { GarmentCategory } from '../garment-category.enum';
import { SLOTS, type Slot } from '../suggest/garment-look';
import type { PhotoQuestion } from '../suggest/look-provider';

/** One thing an AI service saw someone wear. */
export interface OutfitItem {
  slot: Slot;
  type: string;
  /** `#rrggbb`, most visible first. */
  colors: string[];
  pattern: string;
  /** In the reader's language, such as "cropped navy cardigan". */
  name: string;
}

/** Slots that say what kind of garment to look for. */
export const SLOT_CATEGORIES: Partial<Record<Slot, GarmentCategory>> = {
  top: GarmentCategory.TOPS,
  bottom: GarmentCategory.BOTTOMS,
  dress: GarmentCategory.DRESSES,
  outerwear: GarmentCategory.OUTERWEAR,
  footwear: GarmentCategory.FOOTWEAR,
  bag: GarmentCategory.BAGS,
  accessory: GarmentCategory.ACCESSORIES,
};

/** The words photo-details.ts uses, so that both can be compared. */
const TYPES = [
  't_shirt',
  'long_sleeve',
  'polo',
  'shirt',
  'blouse',
  'tank',
  'sweater',
  'hoodie',
  'sweatshirt',
  'cardigan',
  'jacket',
  'denim_jacket',
  'leather_jacket',
  'coat',
  'puffer',
  'blazer',
  'vest',
  'jeans',
  'trousers',
  'joggers',
  'leggings',
  'shorts',
  'skirt',
  'dress',
  'jumpsuit',
  'sneakers',
  'boots',
  'heels',
  'sandals',
  'shoes',
  'hat',
  'cap',
  'beanie',
  'scarf',
  'belt',
  'tie',
  'gloves',
  'sunglasses',
  'watch',
  'jewellery',
  'handbag',
  'backpack',
  'other',
];
const PATTERNS = [
  'plain',
  'stripes',
  'check',
  'floral',
  'dots',
  'graphic',
  'animal',
  'camo',
  'other',
];
/** More than anyone wears; a longer answer lists the whole photo. */
const MOST_ITEMS = 10;

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          slot: { type: 'string', enum: [...SLOTS] },
          type: { type: 'string', enum: TYPES },
          colors: { type: 'array', items: { type: 'string' } },
          pattern: { type: 'string', enum: PATTERNS },
          name: { type: 'string' },
        },
        required: ['slot', 'type', 'colors', 'pattern', 'name'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

const itemsSchema = Joi.object<{ items: OutfitItem[] }>({
  items: Joi.array()
    .items(
      Joi.object({
        slot: Joi.string()
          .valid(...SLOTS)
          .required(),
        type: Joi.string().max(40).required(),
        colors: Joi.array()
          .items(
            Joi.string()
              .lowercase()
              .pattern(/^#[0-9a-f]{6}$/),
          )
          .required(),
        pattern: Joi.string().max(40).required(),
        name: Joi.string().allow('').required(),
      }).unknown(true),
    )
    .required(),
}).unknown(true);

const prompt = (
  language: string,
) => `This is a photo or screenshot of an outfit that someone wants to put together from their own wardrobe. List what makes up the outfit, one item per garment. If several people are shown, take the one the photo is about. If the clothes are laid out without a person, list those. Ignore buttons, text and other pictures around the photo.

Include layers that are partly hidden, such as a T-shirt under a jacket. Leave out jewellery, watches and anything too small to matter. An empty list is right when there are no clothes.

- slot: where it is worn. Knitwear and shirts are "top". Jumpsuits are "dress". Coats, jackets and blazers are "outerwear".
- type: the closest one, or "other".
- colors: one to three #rrggbb values for the fabric as it looks in daylight, most visible first.
- pattern: "plain" for one colour, or a pattern that reads as plain from a few steps away.
- name: two to five plain words in ${language}, starting with a capital, such as "Cropped navy cardigan" would be in English.`;

function parse(reply: string): OutfitItem[] {
  const result = itemsSchema.validate(JSON.parse(reply), {
    stripUnknown: true,
  });
  if (result.error) throw result.error;
  return result.value.items
    .filter(({ slot }) => SLOT_CATEGORIES[slot])
    .slice(0, MOST_ITEMS)
    .map((item) => ({
      ...item,
      colors: item.colors.slice(0, 3),
      name: item.name.trim().slice(0, 80),
    }));
}

/** Ask what someone in a photo is wearing. `lang` is a code such as `en`. */
export const outfitQuestion = (lang: string): PhotoQuestion<OutfitItem[]> => ({
  name: 'outfit',
  prompt: prompt(
    new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? 'English',
  ),
  schema: SCHEMA,
  parse,
});
