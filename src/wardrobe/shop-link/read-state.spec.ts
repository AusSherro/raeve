import { readProduct } from './read-product';

const pageUrl = new URL('https://www.shop.com/prod/linen-shirt/_/A-1');
const photo = (name: string) => `https://img.shop.com/${name}.jpg`;

const version = (id: string, colour: string, ...names: string[]) => ({
  swatchImage: { external: photo(`swatch-${names[0]}`) },
  colour,
  images: names.map((name) => ({
    internal: `/images/${name}.jpg`,
    external: `${photo(name)}?V=a$b&o=${name}`,
  })),
  id,
});

const state = {
  menu: [{ id: 7, images: [photo('menu')] }],
  pdp: {
    colourSKUs: [
      version('200', 'Night Sky', 'navy', 'navy-2'),
      version('100', 'DUSTY LILAC', 'lilac', 'lilac-2', 'lilac-3'),
    ],
    sizes: [{ id: '100', colour: 'DUSTY LILAC', size: '18' }],
  },
};

const offer = (sku: string, price: string) => ({
  '@type': 'Offer',
  sku,
  price,
  priceCurrency: 'ZAR',
  url: pageUrl.href,
});

const page = (product: object, script: string) => `
  <script type="application/ld+json">${JSON.stringify({
    '@type': 'Product',
    name: 'Linen Classic Shirt',
    image: `${photo('lilac')}?V=a$b&o=lilac`,
    offers: [offer('200', '1,500.00'), offer('100', '999.00')],
    ...product,
  })}</script>
  <body><h1>Linen Classic Shirt</h1>${script}</body>`;

const inScript = `<script>window.__INITIAL_STATE__ = ${JSON.stringify(state)}</script>`;

describe('a page that keeps details in its scripts', () => {
  it('reads the version the page shows', () => {
    const product = readProduct(page({ sku: '100' }, inScript), pageUrl);
    expect(product).toMatchObject({
      color: 'purple',
      price: 999,
      currency: 'ZAR',
    });
    expect(product?.images).toEqual(
      ['lilac', 'lilac-2', 'lilac-3'].map(
        (name) => `${photo(name)}?V=a$b&o=${name}`,
      ),
    );
  });

  it('reads data that is not a script', () => {
    const json = `<script type="application/json">${JSON.stringify(state)}</script>`;
    const product = readProduct(page({ sku: 100 }, json), pageUrl);
    expect(product?.images).toHaveLength(3);
  });

  it.each([
    ['the product has no number', {}, inScript],
    ['nothing has its number', { sku: '300' }, inScript],
    [
      'the data is broken',
      { sku: '100' },
      '<script>window.a = {"100"</script>',
    ],
  ])('guesses nothing when %s', (_, product, script) => {
    const read = readProduct(page(product, script), pageUrl);
    expect(read?.images).toHaveLength(1);
    expect(read?.color).toBeUndefined();
  });
});
