import { hexToOklch } from '../photo-colors';
import {
  colorHarmony,
  isNeutral,
  type Piece,
  suggestOutfit,
} from './outfit-engine';

const piece = (id: number, slot: Piece['slot'], extra?: Partial<Piece>) => ({
  id,
  slot,
  colors: ['#222222'],
  daysSinceWorn: 14,
  ...extra,
});
const ids = (pieces?: Piece[]) => pieces?.map(({ id }) => id).sort();
/** Ask many times, since each suggestion includes some chance. */
const repeat = <T>(run: () => T): T[] => Array.from({ length: 60 }, run);

describe('colour rules', () => {
  it('treats black, tan, navy and denim as neutral, but not red', () => {
    for (const hex of ['#111111', '#c8b08a', '#1f2a44', '#5b7fa6']) {
      expect(isNeutral(hexToOklch(hex))).toBe(true);
    }
    expect(isNeutral(hexToOklch('#c81e1e'))).toBe(false);
  });

  it('prefers red with navy over red with purple or green', () => {
    const red = hexToOklch('#c81e1e');
    const withNavy = colorHarmony(red, hexToOklch('#1f2a44'));
    expect(withNavy).toBeGreaterThan(colorHarmony(red, hexToOklch('#6a3d9a')));
    expect(withNavy).toBeGreaterThan(colorHarmony(red, hexToOklch('#1a9a3a')));
  });
});

describe('suggestOutfit', () => {
  it('returns null for an empty wardrobe', () => {
    expect(suggestOutfit([])).toBeNull();
  });

  it('wears a dress or a top with a bottom, never both', () => {
    const wardrobe = [
      piece(1, 'top'),
      piece(2, 'bottom'),
      piece(3, 'dress'),
      piece(4, 'footwear'),
    ];
    const seen = new Set(
      repeat(() => String(ids(suggestOutfit(wardrobe)?.pieces))),
    );
    expect([...seen].sort()).toEqual(['1,2,4', '3,4']);
  });

  it('still suggests something when only half an outfit is owned', () => {
    expect(ids(suggestOutfit([piece(1, 'top')])?.pieces)).toEqual([1]);
    expect(ids(suggestOutfit([piece(1, 'other')])?.pieces)).toEqual([1]);
  });

  it('avoids clashing colours when a better match exists', () => {
    const wardrobe = [
      piece(1, 'top', { colors: ['#c81e1e'] }),
      piece(2, 'bottom', { colors: ['#6a3d9a'] }),
      piece(3, 'bottom', { colors: ['#1f2a44'] }),
    ];
    for (const result of repeat(() => suggestOutfit(wardrobe))) {
      expect(ids(result?.pieces)).toEqual([1, 3]);
    }
  });

  it('keeps gym wear away from black tie', () => {
    const wardrobe = [
      piece(1, 'dress', { formality: 5 }),
      piece(2, 'footwear', { formality: 1 }),
      piece(3, 'footwear', { formality: 4 }),
    ];
    for (const result of repeat(() => suggestOutfit(wardrobe))) {
      expect(ids(result?.pieces)).toEqual([1, 3]);
    }
  });

  it('follows the requested dress level', () => {
    const wardrobe = [
      piece(1, 'dress', { formality: 2 }),
      piece(2, 'dress', { formality: 5 }),
    ];
    for (const result of repeat(() =>
      suggestOutfit(wardrobe, { dress: 'formal' }),
    )) {
      expect(ids(result?.pieces)).toEqual([2]);
    }
  });

  it('dresses for the temperature and skips the coat in heat', () => {
    const wardrobe = [
      piece(1, 'top', { warmth: 1 }),
      piece(2, 'top', { warmth: 5 }),
      piece(3, 'bottom'),
      piece(4, 'outerwear', { warmth: 5 }),
    ];
    const hot = { low: 24, high: 33, rainChance: 0 };
    const cold = { low: -4, high: 3, rainChance: 0 };
    for (const result of repeat(() =>
      suggestOutfit(wardrobe, { weather: hot }),
    ))
      expect(ids(result?.pieces)).toEqual([1, 3]);
    for (const result of repeat(() =>
      suggestOutfit(wardrobe, { weather: cold }),
    )) {
      expect(ids(result?.pieces)).toEqual([2, 3, 4]);
      expect(result?.reasons).toContainEqual({ kind: 'cold' });
    }
  });

  it('brings the raincoat when rain is likely', () => {
    const wardrobe = [
      piece(1, 'dress'),
      piece(2, 'outerwear', { warmth: 3 }),
      piece(3, 'outerwear', { warmth: 3, waterproof: true }),
    ];
    const weather = { low: 10, high: 15, rainChance: 90 };
    for (const result of repeat(() => suggestOutfit(wardrobe, { weather }))) {
      expect(ids(result?.pieces)).toEqual([1, 3]);
      expect(result?.reasons).toContainEqual({ kind: 'rain' });
    }
  });

  it('picks linen for the heat and wool for the cold, and says so', () => {
    const wardrobe = [
      piece(1, 'top', { warmth: 1.3, breathes: true, fabric: 'linen' }),
      piece(2, 'top', { warmth: 4.2, fabric: 'wool' }),
      piece(3, 'top', { breathes: false, fabric: 'synthetic' }),
      piece(4, 'bottom'),
    ];
    const on = (low: number, high: number) =>
      Array.from({ length: 400 }, () =>
        suggestOutfit(wardrobe, { weather: { low, high, rainChance: 0 } }),
      );
    const share = (results: ReturnType<typeof on>, id: number) =>
      results.filter((result) => ids(result?.pieces)?.includes(id)).length /
      results.length;
    const hot = on(22, 34);
    const cold = on(-20, -8);
    expect(share(hot, 1)).toBeGreaterThan(0.6);
    expect(share(hot, 2)).toBe(0);
    expect(share(cold, 2)).toBeGreaterThan(0.8);
    expect(share(cold, 1)).toBe(0);
    expect(hot.flatMap((result) => result!.reasons)).toContainEqual({
      kind: 'fabric_hot',
      fabric: 'linen',
    });
    expect(cold.flatMap((result) => result!.reasons)).toContainEqual({
      kind: 'fabric_cold',
      fabric: 'wool',
    });
  });

  it('leaves suede shoes at home in the rain', () => {
    const wardrobe = [
      piece(1, 'dress'),
      piece(2, 'footwear', { rainShy: true }),
      piece(3, 'footwear'),
    ];
    const weather = { low: 14, high: 19, rainChance: 90 };
    for (const result of repeat(() => suggestOutfit(wardrobe, { weather }))) {
      expect(ids(result?.pieces)).toEqual([1, 3]);
    }
  });

  it('prefers clothes that have been resting', () => {
    const wardrobe = [
      piece(1, 'dress', { daysSinceWorn: 1 }),
      piece(2, 'dress', { daysSinceWorn: null }),
    ];
    for (const result of repeat(() => suggestOutfit(wardrobe))) {
      expect(ids(result?.pieces)).toEqual([2]);
    }
  });

  it('always includes the pieces to keep', () => {
    const wardrobe = [
      piece(1, 'top', { colors: ['#c81e1e'], daysSinceWorn: 0 }),
      piece(2, 'top'),
      piece(3, 'bottom'),
      piece(4, 'dress'),
      piece(5, 'accessory', { colors: ['#1a9a3a'] }),
    ];
    for (const result of repeat(() =>
      suggestOutfit(wardrobe, { keep: [1, 5] }),
    )) {
      expect(ids(result?.pieces)).toEqual([1, 3, 5]);
    }
  });

  it('stays quick with a large wardrobe', () => {
    const slots: Piece['slot'][] = [
      'top',
      'bottom',
      'dress',
      'outerwear',
      'footwear',
      'bag',
      'accessory',
    ];
    const wardrobe = Array.from({ length: 1000 }, (_, id) =>
      piece(id, slots[id % slots.length]),
    );
    const start = performance.now();
    suggestOutfit(wardrobe);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
