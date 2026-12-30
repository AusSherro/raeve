import Joi from 'joi';
import { DEFAULT_TAGS } from '../garment-tags';

/** The part of an outfit a garment fills. */
export const SLOTS = [
  'top',
  'bottom',
  'dress',
  'outerwear',
  'footwear',
  'bag',
  'accessory',
  'other',
] as const;
export type Slot = (typeof SLOTS)[number];

export const PATTERNS = [
  'solid',
  'subtle',
  'stripes',
  'check',
  'floral',
  'graphic',
  'animal',
  'other',
] as const;
export type Pattern = (typeof PATTERNS)[number];

/** What an AI service saw in a garment's photo. */
export interface GarmentLookData {
  slot: Slot;
  /** `#rrggbb`, most visible first. */
  colors: string[];
  pattern: Pattern;
  styles: string[];
  /** 1 is gym or lounge wear, 5 is black tie. */
  formality: number;
  /** 1 is for hot days, 5 is for freezing ones. */
  warmth: number;
  waterproof: boolean;
  description: string;
}

/**
 * Kept to the JSON Schema features every supported service accepts, so number
 * ranges and the hex format are checked by `parseLook` instead.
 */
export const LOOK_JSON_SCHEMA = {
  type: 'object',
  properties: {
    slot: { type: 'string', enum: [...SLOTS] },
    colors: { type: 'array', items: { type: 'string' } },
    pattern: { type: 'string', enum: [...PATTERNS] },
    styles: {
      type: 'array',
      items: { type: 'string', enum: DEFAULT_TAGS.style },
    },
    formality: { type: 'integer', enum: [1, 2, 3, 4, 5] },
    warmth: { type: 'integer', enum: [1, 2, 3, 4, 5] },
    waterproof: { type: 'boolean' },
    description: { type: 'string' },
  },
  required: [
    'slot',
    'colors',
    'pattern',
    'styles',
    'formality',
    'warmth',
    'waterproof',
    'description',
  ],
  additionalProperties: false,
} as const;

export const LOOK_PROMPT = `Describe the garment in this photo so an app can match it with other clothes. Ignore the background, any person wearing it, and other items.

- slot: where it is worn. Knitwear and shirts are "top". Jumpsuits are "dress". Only coats and jackets are "outerwear". Hats, caps, scarves and belts are "accessory".
- colors: one to three #rrggbb values for the fabric as it looks in daylight, most visible first.
- pattern: name any print or weave you can see: "stripes", "check" (also plaid and tartan), "floral", "graphic" (logos, pictures, geometric shapes), "animal", or "other". "solid" for one plain colour. "subtle" only for a texture or tiny pattern you can barely see.
- styles: up to three that fit.
- formality: 1 gym or lounge, 2 casual, 3 smart casual, 4 business or cocktail, 5 black tie.
- warmth: 1 hot days, 2 warm, 3 mild, 4 cold, 5 freezing.
- waterproof: true only if it is clearly made for rain.
- description: up to eight plain words, such as "cropped navy wool cardigan".`;

export const lookSchema = Joi.object<GarmentLookData>({
  slot: Joi.string()
    .valid(...SLOTS)
    .required(),
  colors: Joi.array()
    .items(
      Joi.string()
        .lowercase()
        .pattern(/^#[0-9a-f]{6}$/),
    )
    .min(1)
    .required(),
  pattern: Joi.string()
    .valid(...PATTERNS)
    .required(),
  styles: Joi.array().items(Joi.string().max(40)).required(),
  formality: Joi.number().integer().min(1).max(5).required(),
  warmth: Joi.number().integer().min(1).max(5).required(),
  waterproof: Joi.boolean().required(),
  description: Joi.string().allow('').required(),
}).unknown(true);

/** Check a service's reply. Throws when it isn't a usable description. */
export function parseLook(reply: string): GarmentLookData {
  const result = lookSchema.validate(JSON.parse(reply), {
    stripUnknown: true,
  });
  if (result.error) throw result.error;
  const look = result.value;
  return {
    ...look,
    colors: look.colors.slice(0, 3),
    styles: look.styles.slice(0, 3),
    description: look.description.trim().slice(0, 120),
  };
}
