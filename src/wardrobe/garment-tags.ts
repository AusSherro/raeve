/**
 * Tag categories and their predefined values.
 * Users can also add custom tags to any category.
 */

export const TAG_CATEGORIES = [
  'style',
  'season',
  'occasion',
  'silhouette',
  'colourPalette',
] as const;

export type TagCategory = (typeof TAG_CATEGORIES)[number];

export interface GarmentTags {
  style?: string[];
  season?: string[];
  occasion?: string[];
  silhouette?: string[];
  colourPalette?: string[];
}

/** Predefined tag suggestions per category. */
export const DEFAULT_TAGS: Record<TagCategory, string[]> = {
  style: [
    'casual',
    'formal',
    'smart-casual',
    'boho',
    'streetwear',
    'minimalist',
    'vintage',
    'preppy',
    'athleisure',
    'cottagecore',
    'grunge',
    'romantic',
  ],
  season: ['spring', 'summer', 'autumn', 'winter', 'transitional'],
  occasion: [
    'work',
    'date-night',
    'party',
    'wedding',
    'gym',
    'travel',
    'lounge',
    'everyday',
    'special-event',
  ],
  silhouette: [
    'oversized',
    'fitted',
    'relaxed',
    'cropped',
    'a-line',
    'straight',
    'flared',
    'bodycon',
    'boxy',
    'tailored',
  ],
  colourPalette: [
    'earth-tones',
    'pastels',
    'monochrome',
    'jewel-tones',
    'neutrals',
    'brights',
    'muted',
    'warm-tones',
    'cool-tones',
  ],
};
