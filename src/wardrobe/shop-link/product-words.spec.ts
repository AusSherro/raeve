import { readCategory, readColor, readColorFromName } from './product-words';

describe('product words', () => {
  it.each([
    ['Navy', 'blue'],
    ['Washed Black', 'black'],
    ['Olive Green / Ecru', 'green'],
    ['White/Black', 'white'],
    ['GREY MARLE', 'grey'],
    ['Oatmeal', 'beige'],
    ['Blue Stripe', 'pattern'],
    ['Light Wash Denim', 'blue'],
    ['Style 4', undefined],
  ])('reads the colour %s as %s', (text, color) =>
    expect(readColor(text)).toBe(color),
  );

  it('reads a colour from a name only when it is clear', () => {
    expect(readColorFromName('Linen Shirt - Navy')).toBe('blue');
    expect(readColorFromName('Black and White Tee')).toBeUndefined();
    expect(readColorFromName('Wild Rose Blouse')).toBeUndefined();
  });

  it.each([
    ['Relaxed Linen Shirt', 'tops'],
    ['Denim Shirt Dress', 'dresses'],
    ['Slim Dress Shirt', 'tops'],
    ['Leather Dress Shoes', 'footwear'],
    ['Chelsea Boots with Leather Belt', 'footwear'],
    ['T-Shirt', 'tops'],
    ['Wide Leg Trousers - Shirt fabric', 'bottoms'],
    ['Women > Accessories > Scarves & Hats', 'accessories'],
    ['Wool Coat', 'outerwear'],
    ['Weekender Tote', 'bags'],
    ['Gift Card', undefined],
  ])('reads %s as %s', (text, category) =>
    expect(readCategory(text)).toBe(category),
  );
});
