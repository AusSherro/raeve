import { GarmentColor } from '../garment-color.enum';
import { describePiece } from './describe-piece';
import type { GarmentLookData } from './garment-look';

const look: GarmentLookData = {
  slot: 'bottom',
  colors: ['#1f2a44', '#ffffff'],
  pattern: 'stripes',
  styles: ['casual'],
  formality: 2,
  warmth: 3,
  waterproof: false,
  description: 'striped navy trousers',
};

describe('describePiece', () => {
  it('uses the photo when the owner gave no details', () => {
    const piece = describePiece({ id: 1, category: 'Misc' }, { look }, null);
    expect(piece).toMatchObject({
      slot: 'bottom',
      colors: ['#1f2a44', '#ffffff'],
      busy: true,
      formality: 2,
      warmth: 3,
    });
  });

  it("puts the owner's colour and category first", () => {
    const piece = describePiece(
      { id: 1, category: 'tops', color: GarmentColor.RED },
      { look },
      null,
    );
    expect(piece.slot).toBe('top');
    expect(piece.colors).toEqual(['#c0272d', '#1f2a44', '#ffffff']);
  });

  it("takes the exact shade from the photo when it matches the owner's", () => {
    const { colors } = describePiece(
      { id: 1, category: 'tops', color: GarmentColor.BLUE },
      { photoColors: ['#ffffff', '#1f2a44'] },
      null,
    );
    expect(colors).toEqual(['#1f2a44', '#ffffff']);
  });

  it('works from tags and names alone', () => {
    const piece = describePiece(
      {
        id: 1,
        name: 'Wool jumper',
        category: 'Knitwear',
        tags: { style: ['casual'] },
      },
      {},
      3,
    );
    expect(piece).toMatchObject({ slot: 'top', formality: 2, warmth: 4 });
    expect(piece.colors).toEqual([]);
  });

  it('takes warmth from the fabric, and lets a season tag win', () => {
    const warmth = (extra: Partial<Parameters<typeof describePiece>[0]>) =>
      describePiece({ id: 1, category: 'tops', ...extra }, {}, null).warmth!;
    expect(warmth({ fabric: 'linen' })).toBeLessThan(2);
    expect(warmth({ fabric: 'merino' })).toBeGreaterThan(4);
    expect(warmth({ name: 'Jumper', fabric: 'linen' })).toBeLessThan(
      warmth({ name: 'Jumper', fabric: 'wool' }),
    );
    expect(
      warmth({ fabric: 'wool', tags: { season: ['summer'] } }),
    ).toBeLessThan(2.5);
  });

  it.each([
    ['Jeans', 'bottom'],
    ['Dress shirts', 'top'],
    ['Maxi dresses', 'dress'],
    ['Sneakers', 'footwear'],
    ['Costumes', 'other'],
  ])('places the custom category %s', (category, slot) => {
    expect(describePiece({ id: 1, category }, {}, null).slot).toBe(slot);
  });
});
