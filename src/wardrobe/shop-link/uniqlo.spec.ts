import { readProduct } from './read-product';

const address = 'https://www.uniqlo.com/au/en/products/E100000-000/00';
const photo = (name: string) => `https://image.uniqlo.com/${name}_3x4.jpg`;
const money = (value: number) => ({
  currency: { code: 'AUD', symbol: '$' },
  value,
});

const product = {
  name: 'Boxy Crew Neck T-Shirt',
  productId: 'E100000-000',
  priceGroup: '00',
  prices: { base: money(24.9), promo: null as unknown },
  composition: '53% Cotton, 47% Polyester',
  washingInformation: 'Cold machine wash , Dry clean',
  careInstruction: '<br>',
  breadcrumbs: { category: { name: 't shirts' } },
  colors: [
    { displayCode: '00', name: 'WHITE', filterCode: 'WHITE' },
    { displayCode: '17', name: 'RED', filterCode: 'RED' },
    { displayCode: '69', name: 'NAVY', filterCode: 'BLUE' },
  ],
  representative: { color: { displayCode: '17' } },
  images: {
    main: Object.fromEntries(
      ['00', '17', '66', '69'].map((code) => [code, { image: photo(code) }]),
    ),
    sub: [
      { image: photo('sub66'), colorCode: '66' },
      { image: photo('sub69'), colorCode: '69' },
    ],
  },
};

const read = (changes: object = {}, link = address) =>
  readProduct(
    `<meta property="og:type" content="website">
     <script> window.__PRELOADED_STATE__ = ${JSON.stringify({
       entity: {
         pdpEntity: {
           'E200000-000-00': {
             product: { ...product, productId: 'E200000-000', name: 'Other' },
           },
           'E100000-000-00': { product: { ...product, ...changes } },
         },
       },
     })};</script>
     <p>I hand wash mine, 100% Wool</p>`,
    new URL(link),
  );

describe('a Uniqlo page', () => {
  it('reads the product, with a photo of each colour to pick from', () =>
    expect(read()).toEqual({
      name: 'Boxy Crew Neck T-Shirt',
      brand: 'Uniqlo',
      price: 24.9,
      currency: 'AUD',
      category: 'tops',
      fabric: '53% Cotton, 47% Polyester',
      notes: 'Cold machine wash, Dry clean',
      images: [photo('17'), photo('00'), photo('69')],
    }));

  it.each(['colorDisplayCode=69', 'colorCode=COL69'])(
    'keeps to the colour in a link with %s',
    (query) =>
      expect(read({}, `${address}?${query}`)).toMatchObject({
        color: 'blue',
        images: [photo('69'), photo('sub69')],
      }),
  );

  it('prefers a sale price, and guesses none', () => {
    const { base } = product.prices;
    expect(read({ prices: { base, promo: money(9.9) } })?.price).toBe(9.9);
    expect(read({ prices: { base, promo: {} } })?.price).toBeUndefined();
  });

  it('takes nothing from another product or shop', () => {
    expect(read({}, address.replace('E1', 'E3'))).toBeNull();
    expect(read({}, address.replace('uniqlo', 'notuniqlo'))).toBeNull();
  });
});
