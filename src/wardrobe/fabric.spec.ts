import { type CareKind, careTips, fabricFeel, readFibres } from './fabric';
import { garmentCare } from './garment-care';

const feel = (text: string) => fabricFeel(readFibres(text)!);
const care = (text: string, kind: CareKind = 'clothes') =>
  careTips(readFibres(text), kind).map(({ key }) => key);

describe('readFibres', () => {
  it.each([
    ['linen', { linen: 1 }],
    ['80% wool, 20% nylon', { wool: 0.8, synthetic: 0.2 }],
    ['80% merino wool 20% polyester', { wool: 0.8, synthetic: 0.2 }],
    ['Cotton 60% / Polyester 40%', { cotton: 0.6, synthetic: 0.4 }],
    ['Linen/cotton blend', { linen: 0.5, cotton: 0.5 }],
    ['59% rayon, 41% linen; Lining: 100% silk', { viscose: 0.59, linen: 0.41 }],
    ['Main: 100% cotton. Trim: 100% leather', { cotton: 1 }],
    ['80 % Wolle, 20 % Baumwolle', { wool: 0.8, cotton: 0.2 }],
    ['Coton et lin', { cotton: 0.5, linen: 0.5 }],
    ['Лён 55%, хлопок 45%', { linen: 0.55, cotton: 0.45 }],
    ['Нейлон', { synthetic: 1 }],
    ['faux leather', { synthetic: 1 }],
    ['Button-down cotton', { cotton: 1 }],
  ])('reads "%s"', (text, shares) => {
    const main = Object.fromEntries(readFibres(text)!.main);
    expect(Object.keys(main).sort()).toEqual(Object.keys(shares).sort());
    for (const [fibre, share] of Object.entries(shares)) {
      expect(main[fibre as keyof typeof main]).toBeCloseTo(share);
    }
  });

  it('makes nothing of words it does not know', () => {
    expect(readFibres('soft and stretchy')).toBeNull();
    expect(readFibres('')).toBeNull();
  });
});

describe('fabricFeel', () => {
  it('knows linen is cool, wool is warm and cotton could be either', () => {
    expect(feel('linen')).toMatchObject({ mostly: 'linen', breathes: true });
    expect(feel('linen').warmth).toBeLessThan(2);
    expect(feel('80% wool, 20% nylon').warmth).toBeGreaterThan(3.6);
    expect(feel('cotton').warmth).toBeUndefined();
    expect(feel('95% cotton, 5% cashmere').warmth).toBeUndefined();
  });

  it('treats anything padded as warm', () => {
    expect(feel('100% nylon. Filling: 100% polyester').warmth).toBeGreaterThan(
      4,
    );
    expect(feel('Shell: nylon; Fill: 90% down 10% feather').mostly).toBe(
      'down',
    );
  });
});

describe('careTips', () => {
  it('follows the most delicate fibre of a blend', () => {
    expect(care('cotton')).toEqual(['WASH_30', 'DRY_LINE', 'IRON_WARM']);
    expect(care('90% cotton, 10% cashmere')).toEqual([
      'WASH_WOOL',
      'DRY_FLAT',
      'STEAM',
    ]);
    expect(care('polyester fleece')).toEqual(['WASH_30', 'DRY_LINE']);
  });

  it('keeps coats and leather out of the wash', () => {
    expect(care('wool', 'tailored')).toEqual(['DRY_CLEAN']);
    expect(care('leather')).toEqual(['WIPE']);
    expect(care('suede', 'carried')).toEqual(['BRUSH']);
    expect(care('leather and wool')).toEqual(['DRY_CLEAN']);
  });

  it('says nothing about shoes and bags it is unsure of', () => {
    expect(care('canvas', 'carried')).toEqual([]);
    expect(garmentCare({ category: 'footwear', fabric: 'cotton' })).toEqual([]);
  });

  it("leaves it to the shop's own instructions when the notes have them", () => {
    const shirt = { category: 'tops', fabric: 'linen' };
    expect(garmentCare({ ...shirt, notes: 'From Mum' })).toHaveLength(3);
    expect(
      garmentCare({ ...shirt, notes: 'From Mum\nMachine wash cold' }),
    ).toEqual([]);
  });
});
