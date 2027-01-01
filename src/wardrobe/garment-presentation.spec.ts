import {
  byWearingOrder,
  hangKind,
  lookBody,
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

describe('lookBody', () => {
  const named = (name: string, category = 'tops') => ({ name, category });

  it('layers several tops, the innermost first', () => {
    const jumper = named('Red jumper');
    const tee = named('White Tee');
    const jeans = named('Jeans', 'bottoms');
    const shoes = named('Runners', 'footwear');
    expect(lookBody([jumper, jeans, tee, shoes])).toEqual({
      layers: [tee, jumper],
      pieces: [jeans],
    });
    const layers = ['Zip hoodie', 'Sweatshirt', 'Oxford', 'T-shirt', 'Tank'];
    expect(
      lookBody(layers.map((name) => named(name))).layers?.map(
        (one) => one.name,
      ),
    ).toEqual(layers.reverse());
    // A category of your own says it too
    expect(
      lookBody([named('Red', 'Jumpers'), named('White', 'Tees')]).layers?.map(
        (one) => one.name,
      ),
    ).toEqual(['White', 'Red']);
  });

  it('leaves one top where it was', () => {
    const look = [named('Jeans', 'bottoms'), named('Red jumper')];
    expect(lookBody(look)).toEqual({ pieces: look });
    expect(lookBody(undefined)).toEqual({ pieces: [] });
  });
});

describe('byWearingOrder', () => {
  it('goes from head to toe and keeps your own categories last', () => {
    expect(
      byWearingOrder(['accessories', 'capes', 'footwear', 'swimwear', 'tops']),
    ).toEqual(['tops', 'footwear', 'accessories', 'capes', 'swimwear']);
  });
});
