import { GarmentColor } from '../garment-color.enum';
import type { Slot } from '../suggest/garment-look';
import { findSimilar, type Likeness, typeFromName } from './similar';

/** A photo reading at a chosen likeness to `[1, 0]`. */
const seen = (alike: number) => [alike, Math.sqrt(1 - alike ** 2)];

const garment = (
  type: string | undefined,
  hex: string | undefined,
  more: Partial<Likeness> & { slot?: Slot } = {},
): Likeness => ({
  piece: {
    id: 1,
    slot: more.slot ?? 'top',
    colors: hex ? [hex] : [],
    daysSinceWorn: null,
  },
  type,
  ...more,
});

const NAVY = '#1f2a55';
const SKY = '#9cc4ee';

describe('findSimilar', () => {
  const find = garment('shirt', NAVY, { seen: seen(1) });

  it('finds the same kind of garment in the same shade', () => {
    const twin = garment('blouse', NAVY, { seen: seen(0.75) });
    const others = [
      garment('hoodie', NAVY, { seen: seen(0.75) }),
      garment('shirt', SKY, { seen: seen(0.75) }),
      garment('shirt', NAVY, { seen: seen(0.6) }),
      garment(undefined, NAVY, { seen: seen(0.75) }),
      garment('shirt', NAVY, { slot: 'outerwear', seen: seen(0.99) }),
    ];
    expect(findSimilar(find, [...others, twin])).toEqual([twin]);
  });

  it('trusts photos that are nearly the same, closest first', () => {
    const close = garment(undefined, undefined, { seen: seen(0.88) });
    const closest = garment('hoodie', '#151a33', { seen: seen(0.95) });
    const sky = garment('shirt', SKY, { seen: seen(0.95) });
    expect(findSimilar(find, [close, sky, closest])).toEqual([closest, close]);
  });

  it('compares patterns before the colours in them', () => {
    const stripes = { pattern: 'stripes', seen: seen(0.9) };
    const breton = garment('t_shirt', '#eeeeee', { ...stripes, seen: seen(1) });
    const navy = garment('t_shirt', NAVY, stripes);
    const plain = garment('t_shirt', '#eeeeee', { seen: seen(0.9) });
    expect(findSimilar(breton, [plain, navy])).toEqual([navy]);
  });

  it('goes by name and colour without photos', () => {
    const blue = { color: GarmentColor.BLUE };
    const shirt = garment('shirt', undefined, blue);
    expect(
      findSimilar(shirt, [
        shirt,
        garment('shirt', undefined, { color: GarmentColor.RED }),
        garment('shirt', undefined),
        garment(undefined, undefined, blue),
      ]),
    ).toEqual([shirt]);
  });
});

describe('typeFromName', () => {
  it.each([
    ['Classic Oxford Shirt', 'shirt'],
    ['Organic T-Shirt', 't_shirt'],
    ['Linen shirt dress', 'dress'],
    ['Dress shirt', 'shirt'],
    ['Slim Jeans', 'jeans'],
    ['Something else', undefined],
    [undefined, undefined],
  ])('reads %s as %s', (name, type) => {
    expect(typeFromName(name)).toBe(type);
  });
});
