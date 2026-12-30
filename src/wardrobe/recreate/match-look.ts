import type { Garment } from '../../dal/entity/garment.entity';
import type { GarmentCategory } from '../garment-category.enum';
import type { GarmentColor } from '../garment-color.enum';
import type { Slot } from '../suggest/garment-look';
import { type Piece, suggestOutfit } from '../suggest/outfit-engine';
import type { Taste } from '../suggest/taste';
import {
  type Closeness,
  closeness,
  type Features,
  judge,
  kindLikeness,
} from './closest';

/** Something worn in the photo. */
export interface WornPiece extends Features {
  slot: Slot;
  category: GarmentCategory;
  color?: GarmentColor;
  /** Such as "Blue striped shirt", in the reader's language. */
  name?: string;
  /** Cut out of the photo. An AI service may see more than can be cut out. */
  image?: Buffer;
}

export interface OwnedPiece {
  garment: Garment;
  piece: Piece;
  features: Features;
}

export interface Match {
  worn: WornPiece;
  /** The garments that come closest, best first. */
  options: Garment[];
  chosen?: Garment;
  /** How close the chosen garment is, or `none` without one. */
  level: Closeness | 'none';
  /** Taken out by the person, so there is nothing to look for. */
  leftOut: boolean;
}

export interface MatchedLook {
  matches: Match[];
  /** Added because the photo doesn't show, say, any trousers. */
  extra: Garment[];
}

/** Garment ids by the place of the piece in the photo; 0 leaves it out. */
export type Picks = Map<number, number>;

const MOST_OPTIONS = 5;
/** Better left out than replaced with something quite different. */
const OPTIONAL: Slot[] = ['outerwear', 'bag', 'accessory'];
/** Cardigans, blazers and shirt jackets are easily taken for each other. */
const LAYERS: Slot[] = ['top', 'outerwear'];
const OTHER_LAYER = 0.88;

/** Find the closest garment for each piece in the photo, each only once. */
export function matchLook(
  look: WornPiece[],
  owned: OwnedPiece[],
  picks: Picks,
  taste?: Taste,
): MatchedLook {
  const used = new Set([...picks.values()].filter(Boolean));
  const matches = look.map((worn, index): Match => {
    const ranked = rank(worn, look, owned);
    const picked = picks.get(index);
    const best =
      picked === undefined
        ? ranked.find(
            ({ garment, level }) =>
              !used.has(garment.id) &&
              (level !== 'far' || !OPTIONAL.includes(worn.slot)),
          )
        : ranked.find(({ garment }) => garment.id === picked);
    if (best) used.add(best.garment.id);
    const options = ranked.slice(0, MOST_OPTIONS);
    if (best && !options.includes(best)) options.splice(-1, 1, best);
    return {
      worn,
      options: options.map(({ garment }) => garment),
      chosen: best?.garment,
      level: best?.level ?? 'none',
      leftOut: picked === 0,
    };
  });
  return { matches, extra: complete(look, matches, owned, taste) };
}

function rank(worn: WornPiece, look: WornPiece[], owned: OwnedPiece[]) {
  // With both layers in the photo, there is no doubt about which is which.
  const isOnlyLayer =
    LAYERS.includes(worn.slot) &&
    look.filter(({ slot }) => LAYERS.includes(slot)).length === 1;
  return owned
    .filter(
      ({ piece, features }) =>
        (piece.slot === worn.slot ||
          (isOnlyLayer &&
            LAYERS.includes(piece.slot) &&
            !!kindLikeness(worn.type, features.type))) &&
        // A belt is no stand-in for a hat.
        (worn.slot !== 'accessory' || kindLikeness(worn.type, features.type)),
    )
    .map(({ garment, piece, features }) => ({
      garment,
      level: judge(worn, features),
      score:
        closeness(worn, features) *
        (piece.slot === worn.slot ? 1 : OTHER_LAYER),
    }))
    .sort((a, b) => b.score - a.score);
}

/** A photo cut off at the waist still needs something below it. */
function complete(
  look: WornPiece[],
  matches: Match[],
  owned: OwnedPiece[],
  taste?: Taste,
): Garment[] {
  const chosen = matches.flatMap(({ chosen }) => chosen ?? []);
  const kept = owned.filter(({ garment }) => chosen.includes(garment));
  const has = (slot: Slot) =>
    look.some((worn) => worn.slot === slot) ||
    kept.some(({ piece }) => piece.slot === slot);
  if (has('dress') || has('top') === has('bottom')) return [];
  const needed = has('top') ? 'bottom' : 'top';
  const choices = owned.filter(({ piece }) => piece.slot === needed);
  if (!kept.length || !choices.length) return [];
  const outfit = suggestOutfit(
    [...kept, ...choices].map(({ piece }) => piece),
    {
      keep: kept.map(({ piece }) => piece.id),
      taste,
      random: () => 0,
    },
  );
  const found = outfit?.pieces.find(({ slot }) => slot === needed);
  return choices
    .filter(({ piece }) => piece.id === found?.id)
    .map(({ garment }) => garment);
}
