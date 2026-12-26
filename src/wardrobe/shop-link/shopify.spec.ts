import { readProduct } from './read-product';
import { shopifyDataUrl } from './shopify';

const html = `<script src="https://cdn.shopify.com/x.js"></script>
  <script>Shopify.currency = {"active":"AUD","rate":"1.0"};</script>
  <meta property="og:type" content="product">
  <meta property="og:title" content="Laurel Shirt">
  <meta property="og:image" content="http://acme.com/cdn/shop/files/front.jpg?v=1&width=1200">`;
const data = {
  title: 'Laurel Shirt',
  vendor: 'Acme',
  type: 'Shirts',
  description: '<p>Easy.</p><ul><li>100% Linen</li><li>Hand wash</li></ul>',
  price: 8900,
  price_varies: false,
  images: [
    '//acme.com/cdn/shop/files/front.jpg?v=1',
    '//acme.com/cdn/shop/files/back.jpg?v=1',
    '//acme.com/cdn/shop/files/navy.jpg?v=1',
  ],
  options: [{ name: 'Colour' }, { name: 'Size' }],
  variants: [
    { id: 1, price: 8900, options: ['White', 'XS'], featured_image: null },
    {
      id: 2,
      price: 7900,
      options: ['Navy', 'XS'],
      featured_image: {
        src: 'https://cdn.shopify.com/s/files/1/2/3/files/navy.jpg?v=1',
      },
    },
  ],
};
const page = (path: string) => new URL(path, 'https://acme.com');

describe('Shopify shops', () => {
  it.each([
    ['/products/laurel', '/products/laurel.js'],
    ['/collections/tops/products/laurel?variant=2', '/products/laurel.js'],
    ['/en-au/products/laurel', '/en-au/products/laurel.js'],
    ['/collections/tops', undefined],
  ])('finds the data of %s', (path, expected) =>
    expect(shopifyDataUrl(html, page(path))?.pathname).toBe(expected),
  );

  it('leaves other shops alone', () =>
    expect(shopifyDataUrl('<p>Hi</p>', page('/products/a'))).toBeUndefined());

  it('reads what the page leaves out', () => {
    expect(readProduct(html, page('/products/laurel'), data)).toEqual({
      name: 'Laurel Shirt',
      brand: 'Acme',
      price: 89,
      currency: 'AUD',
      color: undefined,
      category: 'tops',
      size: 'XS',
      fabric: '100% Linen',
      notes: 'Hand wash',
      images: [
        'https://acme.com/cdn/shop/files/front.jpg?v=1',
        'https://acme.com/cdn/shop/files/back.jpg?v=1',
        'https://acme.com/cdn/shop/files/navy.jpg?v=1',
      ],
    });
  });

  it('starts with the colour in the link', () => {
    const product = readProduct(
      html,
      page('/products/laurel?variant=2'),
      data,
    )!;
    expect(product).toMatchObject({ color: 'blue', price: 79 });
    expect(product.images).toHaveLength(3);
    expect(product.images[0]).toContain('navy.jpg');
  });

  it('ignores data it does not know', () => {
    expect(readProduct(html, page('/products/laurel'), 'no')).toMatchObject({
      name: 'Laurel Shirt',
    });
  });
});
