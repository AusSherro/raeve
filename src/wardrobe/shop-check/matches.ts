import type { Slot } from '../suggest/garment-look';
import {
  matchScore,
  type Piece,
  suggestOutfit,
} from '../suggest/outfit-engine';
import type { Taste } from '../suggest/taste';

/** Clothes a piece is worn with, the ones that matter most first. */
const PARTNERS: Partial<Record<Slot, Slot[]>> = {
  top: ['bottom', 'outerwear', 'footwear'],
  bottom: ['top', 'outerwear', 'footwear'],
  dress: ['footwear', 'outerwear'],
  outerwear: ['top', 'bottom', 'dress'],
  footwear: ['bottom', 'top', 'dress'],
  bag: ['top', 'bottom', 'dress', 'outerwear'],
  accessory: ['top', 'bottom', 'dress', 'outerwear'],
};
/** Puffer jackets aren't worn with linen shorts. */
const WARMTH_GAP = 3;

export interface SlotMatch {
  slot: Slot;
  matching: number;
  total: number;
}

/** Whether two pieces can be worn together, as far as is known. */
export function goesWith(a: Piece, b: Piece): boolean {
  if (
    a.warmth != null &&
    b.warmth != null &&
    Math.abs(a.warmth - b.warmth) >= WARMTH_GAP
  ) {
    return false;
  }
  return matchScore([a, b]) >= 0;
}

/** How many of the clothes it would be worn with go with a piece. */
export function countMatches(find: Piece, wardrobe: Piece[]): SlotMatch[] {
  return (PARTNERS[find.slot] ?? []).flatMap((slot) => {
    // Without a colour there is nothing to go by.
    const owned = wardrobe.filter(
      (piece) => piece.slot === slot && piece.colors.length,
    );
    if (!owned.length) return [];
    const matching = owned.filter((piece) => goesWith(find, piece)).length;
    return [{ slot, matching, total: owned.length }];
  });
}

/**
 * Different complete outfits around one piece, best first. Each has another
 * main garment than the ones before it.
 */
export function outfitsWith(
  find: Piece,
  wardrobe: Piece[],
  most: number,
  taste?: Taste,
): Piece[][] {
  // How long ago something was worn doesn't matter for next year's outfits.
  let choices = wardrobe
    .filter((piece) => goesWith(find, piece))
    .map((piece) => ({ ...piece, daysSinceWorn: null }));
  const outfits: Piece[][] = [];
  const used = new Set<number>();
  while (outfits.length < most) {
    const outfit = suggestOutfit([find, ...choices], {
      keep: [find.id],
      avoid: [...used],
      taste,
      random: () => 0,
    })?.pieces;
    if (!outfit || !isComplete(outfit)) break;
    outfits.push(outfit);
    const others = outfit.filter(({ id }) => id !== find.id);
    others.forEach(({ id }) => used.add(id));
    const main =
      others.find(({ slot }) => ['dress', 'top', 'bottom'].includes(slot)) ??
      others.find(({ slot }) => slot === 'footwear') ??
      others[0];
    if (!main) break;
    choices = choices.filter(({ id }) => id !== main.id);
  }
  return outfits;
}

function isComplete(outfit: Piece[]): boolean {
  const has = (slot: Slot) => outfit.some((piece) => piece.slot === slot);
  return outfit.length > 1 && (has('dress') || (has('top') && has('bottom')));
}
