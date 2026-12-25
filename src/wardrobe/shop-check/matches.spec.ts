import type { Slot } from '../suggest/garment-look';
import type { Piece } from '../suggest/outfit-engine';
import { countMatches, goesWith, outfitsWith } from './matches';

const NAVY = '#1f2a44';
const WHITE = '#fafafa';
const RED = '#c0272d';
const GREEN = '#3f9d4a';

let nextId = 1;
const piece = (slot: Slot, color?: string, more: Partial<Piece> = {}) => ({
  id: nextId++,
  slot,
  colors: color ? [color] : [],
  daysSinceWorn: null,
  ...more,
});

describe('goesWith', () => {
  it('turns down clashing colours', () => {
    expect(goesWith(piece('top', RED), piece('bottom', NAVY))).toBe(true);
    expect(goesWith(piece('top', RED), piece('bottom', GREEN))).toBe(false);
  });

  it('keeps winter coats away from summer clothes', () => {
    const shorts = piece('bottom', NAVY, { warmth: 1.5 });
    expect(goesWith(shorts, piece('outerwear', NAVY, { warmth: 5 }))).toBe(
      false,
    );
    expect(goesWith(shorts, piece('outerwear', NAVY))).toBe(true);
  });
});

describe('countMatches', () => {
  it('counts per kind of garment, leaving out unknown colours', () => {
    const wardrobe = [
      piece('bottom', NAVY),
      piece('bottom', GREEN),
      piece('bottom'),
      piece('top', WHITE),
      piece('footwear', WHITE),
    ];
    expect(countMatches(piece('top', RED), wardrobe)).toEqual([
      { slot: 'bottom', matching: 1, total: 2 },
      { slot: 'footwear', matching: 1, total: 1 },
    ]);
  });
});

describe('outfitsWith', () => {
  it('makes complete outfits, each with another main garment', () => {
    const find = piece('top', RED);
    const bottoms = [piece('bottom', NAVY), piece('bottom', WHITE)];
    const outfits = outfitsWith(
      find,
      [...bottoms, piece('bottom', GREEN), piece('top', WHITE)],
      4,
    );
    expect(outfits).toHaveLength(2);
    expect(outfits.every((outfit) => outfit.includes(find))).toBe(true);
    const ids = outfits.map(
      (outfit) => outfit.find(({ slot }) => slot === 'bottom')!.id,
    );
    expect(ids.sort()).toEqual(bottoms.map(({ id }) => id));
  });

  it('builds outfits around shoes and dresses too', () => {
    const wardrobe = [
      piece('top', WHITE),
      piece('bottom', NAVY),
      piece('footwear', WHITE),
    ];
    expect(outfitsWith(piece('footwear', NAVY), wardrobe, 4)).toHaveLength(1);
    expect(outfitsWith(piece('dress', NAVY), wardrobe, 4)).toHaveLength(1);
  });

  it('makes none from half an outfit', () => {
    expect(outfitsWith(piece('top', RED), [], 4)).toEqual([]);
    expect(
      outfitsWith(piece('top', RED), [piece('footwear', WHITE)], 4),
    ).toEqual([]);
  });
});
