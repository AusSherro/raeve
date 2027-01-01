import {
  byWearingOrder,
  hangKind,
  lookSlot,
  lookTint,
  wornAs,
} from './garment-presentation';

describe('garment presentation', () => {
  it.each([
    ['tops', 'hanger'],
    ['dresses', 'hanger'],
    ['outerwear', 'hanger'],
    ['bottoms', 'clips'],
    ['bags', 'hook'],
    ['accessories', 'hook'],
    ['footwear', 'floor'],
    ['Jumpers', 'hanger'],
    ['Polos', 'hanger'],
    ['Singlets', 'hanger'],
    ['Tank tops', 'hanger'],
    ['Camis', 'hanger'],
    ['Joggers', 'clips'],
    ['Jeans', 'clips'],
    ['Sneakers', 'floor'],
  ])('displays %s on a %s', (category, kind) => {
    expect(hangKind(category)).toBe(kind);
  });

  it('clips missing categories and those that say nothing', () => {
    expect(hangKind('kimonos')).toBe('clips');
    expect(hangKind(undefined)).toBe('clips');
  });

  it('puts clothes on the body and everything else beside it', () => {
    expect(lookSlot({ category: 'tops' })).toBe('body');
    expect(lookSlot({ category: 'bottoms' })).toBe('body');
    expect(lookSlot({ category: 'kimonos' })).toBe('body');
    expect(lookSlot({ category: 'footwear' })).toBe('side');
    expect(lookSlot({ category: 'outerwear' })).toBe('side');
  });

  it('knows where clothes in your own categories are worn', () => {
    expect(wornAs({ category: 'Jeans' })).toBe('bottom');
    expect(wornAs({ category: 'other', name: 'Black jeans' })).toBe('bottom');
    expect(wornAs({ category: 'tops', name: 'Jean shirt' })).toBe('top');
    expect(wornAs({ category: 'kimonos' })).toBe('other');
    expect(lookSlot({ category: 'Sneakers' })).toBe('side');
  });

  it("tints a look's card with its biggest real colour", () => {
    const top = { category: 'tops', color: 'red' };
    const jeans = { category: 'bottoms', color: 'blue' };
    expect(lookTint([top, jeans])).toBe('blue');
    expect(lookTint([top, { category: 'bottoms', color: 'black' }])).toBe(
      'red',
    );
    expect(lookTint([{ category: 'tops', color: 'white' }])).toBe('white');
    expect(lookTint([{ category: 'tops' }])).toBe('');
    expect(lookTint(undefined)).toBe('');
  });
});

describe('byWearingOrder', () => {
  it('goes from head to toe and keeps your own categories last', () => {
    expect(
      byWearingOrder(['accessories', 'capes', 'footwear', 'swimwear', 'tops']),
    ).toEqual(['tops', 'footwear', 'accessories', 'capes', 'swimwear']);
  });
});
