import { byWearingOrder, hangKind, lookSlot } from './garment-presentation';

describe('garment presentation', () => {
  it.each([
    ['tops', 'hanger'],
    ['dresses', 'hanger'],
    ['outerwear', 'hanger'],
    ['bottoms', 'clips'],
    ['bags', 'hook'],
    ['accessories', 'hook'],
    ['footwear', 'floor'],
  ])('displays %s on a %s', (category, kind) => {
    expect(hangKind(category)).toBe(kind);
  });

  it('clips custom and missing categories', () => {
    expect(hangKind('kimonos')).toBe('clips');
    expect(hangKind(undefined)).toBe('clips');
  });

  it('puts clothes on the body and everything else beside it', () => {
    expect(lookSlot('tops')).toBe('body');
    expect(lookSlot('bottoms')).toBe('body');
    expect(lookSlot('kimonos')).toBe('body');
    expect(lookSlot('footwear')).toBe('side');
    expect(lookSlot('outerwear')).toBe('side');
  });
});

describe('byWearingOrder', () => {
  it('goes from head to toe and keeps your own categories last', () => {
    expect(
      byWearingOrder(['accessories', 'capes', 'footwear', 'swimwear', 'tops']),
    ).toEqual(['tops', 'footwear', 'accessories', 'capes', 'swimwear']);
  });
});
