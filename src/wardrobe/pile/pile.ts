/** Clothes on their way out of the wardrobe: what they are for, and when. */

export const PILE_KINDS = ['sell', 'donate'] as const;
export type PileKind = (typeof PILE_KINDS)[number];

export function isPileKind(value: unknown): value is PileKind {
  return PILE_KINDS.includes(value as PileKind);
}

/** The steps second-hand shops ask for, best first. */
export const CONDITIONS = ['new', 'like_new', 'good', 'fair'] as const;
export type Condition = (typeof CONDITIONS)[number];

export function isCondition(value: unknown): value is Condition {
  return CONDITIONS.includes(value as Condition);
}

/** What the person changed in a listing. The rest is written by Raeve. */
export interface ListingEdits {
  title?: string;
  text?: string;
}
