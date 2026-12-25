import type { GarmentColor } from '../garment-color.enum';
import { toGarmentColor } from '../photo-colors';
import type { Piece } from './outfit-engine';

export interface RatedPiece {
  /** Null when a restored backup no longer has the garment. */
  garmentId: number | null;
  /** The main colour when it was rated. */
  color?: GarmentColor;
}

export interface Rating {
  liked: boolean;
  pieces: RatedPiece[];
}

/** How much a trait is liked, from -1 to 1. Traits without ratings are absent. */
export type Taste = Map<string, number>;

/**
 * Ratings needed before a trait counts for much. A pair of garments is what a
 * thumb is really about, while a colour may just happen to have been there.
 */
const DOUBT = { piece: 3, pair: 1, color: 4, colorPair: 4 };
const DISLIKED = { piece: 0.6, pair: 1.2, color: 0.4, colorPair: 0.6 };
/**
 * Likes only tip the balance, and more by colour than by garment. Any stronger,
 * and a handful of favourites would push everything else out.
 */
const LIKED = { piece: 0.06, pair: 0.1, color: 0.12, colorPair: 0.2 };
/** One thumbs up is enough to mention a piece as a favourite. */
const FAVOURITE = 1 / (1 + DOUBT.piece);

/** Work out what someone likes from the outfits they rated. */
export function learnTaste(ratings: Rating[]): Taste {
  const tallies = new Map<string, { sum: number; count: number }>();
  for (const { liked, pieces } of ratings) {
    // Two black pieces are still only one opinion about black.
    const traits = new Set([
      ...pieces.flatMap(pieceTraits),
      ...pairsOf(pieces).flatMap(([a, b]) => pairTraits(a, b)),
    ]);
    for (const trait of traits) {
      const tally = tallies.get(trait) ?? { sum: 0, count: 0 };
      tally.sum += liked ? 1 : -1;
      tally.count++;
      tallies.set(trait, tally);
    }
  }
  return new Map(
    [...tallies].map(([trait, { sum, count }]) => [
      trait,
      sum / (count + DOUBT[kindOf(trait)]),
    ]),
  );
}

/** How much someone likes a piece, whatever it is worn with. */
export function pieceTaste(taste: Taste, piece: Piece): number {
  return weigh(taste, pieceTraits(toRatedPiece(piece)));
}

/** How much someone likes these pieces together. */
export function matchTaste(taste: Taste, outfit: Piece[]): number {
  const pairs = pairsOf(outfit.map(toRatedPiece));
  if (!taste.size || !pairs.length) return 0;
  const total = pairs.reduce(
    (sum, [a, b]) => sum + weigh(taste, pairTraits(a, b)),
    0,
  );
  return total / pairs.length;
}

/** The best liked piece of an outfit, if there is one worth mentioning. */
export function findFavourite(
  taste: Taste,
  outfit: Piece[],
): Piece | undefined {
  const liking = ({ id }: Piece) => taste.get(`piece:${id}`) ?? 0;
  const [best] = [...outfit].sort((a, b) => liking(b) - liking(a));
  return best && liking(best) >= FAVOURITE ? best : undefined;
}

export function toRatedPiece({ id, colors }: Piece): RatedPiece {
  return {
    garmentId: id,
    color: colors.length ? toGarmentColor(colors[0]) : undefined,
  };
}

/** Whether two sets of pieces are the same outfit, in any order. */
export function isSameOutfit(a: RatedPiece[], b: RatedPiece[]): boolean {
  const ids = new Set(a.map(({ garmentId }) => garmentId));
  return (
    a.length === b.length &&
    b.every(({ garmentId }) => garmentId != null && ids.has(garmentId))
  );
}

function weigh(taste: Taste, traits: string[]): number {
  return traits.reduce((sum, trait) => {
    const liking = taste.get(trait) ?? 0;
    return sum + liking * (liking > 0 ? LIKED : DISLIKED)[kindOf(trait)];
  }, 0);
}

function pieceTraits({ garmentId, color }: RatedPiece): string[] {
  return [
    ...(garmentId != null ? [`piece:${garmentId}`] : []),
    ...(color ? [`color:${color}`] : []),
  ];
}

function pairTraits(a: RatedPiece, b: RatedPiece): string[] {
  return [
    ...(a.garmentId != null && b.garmentId != null
      ? [`pair:${[a.garmentId, b.garmentId].sort((x, y) => x - y).join('+')}`]
      : []),
    ...(a.color && b.color
      ? [`colorPair:${[a.color, b.color].sort().join('+')}`]
      : []),
  ];
}

function kindOf(trait: string): keyof typeof DOUBT {
  return trait.slice(0, trait.indexOf(':')) as keyof typeof DOUBT;
}

function pairsOf<T>(items: T[]): [T, T][] {
  return items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));
}
