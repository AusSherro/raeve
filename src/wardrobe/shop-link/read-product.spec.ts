import { parsePrice, readProduct } from './read-product';

const url = new URL('https://www.shop.com/products/linen-shirt');
const ld = (...data: unknown[]) =>
  data
    .map(
      (item) =>
        `<script type="application/ld+json">${JSON.stringify(item)}</script>`,
    )
    .join('');
const og = (tags: Record<string, string>) =>
  Object.entries(tags)
    .map(([name, value]) => `<meta property="${name}" content="${value}">`)
    .join('');

const variant = (color: string, size: string, id: number, price: string) => ({
  '@type': 'Product',
  name: `Linen Shirt - ${color} / ${size}`,
  color,
  image: `https://cdn.shop.com/${color}.jpg`,
  offers: {
    '@type': 'Offer',
    url: `https://www.shop.com/products/linen-shirt?variant=${id}`,
    price,
    priceCurrency: 'AUD',
  },
});
const group = {
  '@context': 'http://schema.org/',
  '@type': 'ProductGroup',
  name: 'Linen Shirt',
  brand: { '@type': 'Brand', name: 'Acme &amp; Co' },
  category: 'Shirts',
  hasVariant: [
    variant('Navy', 'S', 1, '89.00'),
    variant('Navy', 'M', 2, '89.00'),
    variant('White', 'S', 3, '79.00'),
  ],
};

describe('readProduct', () => {
  it('reads a product', () => {
    const html = ld({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'Merino Jumper',
      brand: 'Acme',
      color: 'Charcoal',
      image: ['//cdn.shop.com/a.jpg', { url: '/b.jpg' }],
      offers: { '@type': 'Offer', price: 129, priceCurrency: 'AUD' },
    });
    expect(readProduct(html, url)).toEqual({
      name: 'Merino Jumper',
      brand: 'Acme',
      price: 129,
      currency: 'AUD',
      color: 'grey',
      category: 'tops',
      images: ['https://cdn.shop.com/a.jpg', 'https://www.shop.com/b.jpg'],
    });
  });

  it('reads the variant the link points at', () => {
    const page = new URL(`${url.href}?variant=3&utm_source=mail`);
    expect(readProduct(ld(group), page)).toMatchObject({
      name: 'Linen Shirt',
      brand: 'Acme & Co',
      color: 'white',
      price: 79,
      currency: 'AUD',
    });
    expect(readProduct(ld(group), page)!.images[0]).toMatch('White.jpg');
  });

  it('leaves out what depends on a choice the link does not make', () => {
    const product = readProduct(ld(group), url)!;
    expect(product.name).toBe('Linen Shirt');
    expect(product.color).toBeUndefined();
    expect(product.price).toBeUndefined();
    expect(product.currency).toBeUndefined();
  });

  it('finds variants that are described elsewhere on the page', () => {
    const [navy] = group.hasVariant;
    const html = ld({
      '@graph': [
        { ...group, hasVariant: [{ '@id': '#navy' }] },
        { ...navy, '@id': '#navy' },
      ],
    });
    expect(readProduct(html, url)).toMatchObject({ color: 'blue', price: 89 });
  });

  it('reads the price now, not the one crossed out', () => {
    const html = ld({
      '@type': ['Product'],
      name: 'Coat',
      offers: {
        priceSpecification: [
          { price: 300, priceType: 'https://schema.org/ListPrice' },
          { price: 210, priceCurrency: 'EUR' },
        ],
      },
    });
    expect(readProduct(html, url)).toMatchObject({
      price: 210,
      currency: 'EUR',
    });
  });

  it('fills gaps from Open Graph tags', () => {
    const html =
      og({
        'og:type': 'product',
        'og:title': 'Other title',
        'og:image': 'https://cdn.shop.com/og.jpg',
        'product:price:amount': '1,049.50',
        'product:price:currency': 'USD',
      }) + ld({ '@type': 'Product', name: 'Silk Dress' });
    expect(readProduct(html, url)).toMatchObject({
      name: 'Silk Dress',
      price: 1049.5,
      currency: 'USD',
      images: ['https://cdn.shop.com/og.jpg'],
    });
  });

  it('drops the shop from a page title', () => {
    const html = og({
      'og:type': 'product',
      'og:title': 'Tee - Black | Acme',
      'og:site_name': 'Acme',
    });
    expect(readProduct(html, url)).toMatchObject({
      name: 'Tee - Black',
      color: 'black',
    });
  });

  it('copes with sloppy JSON-LD', () => {
    const html = `<script type="application/ld+json">
      {"@type": "Product", "name": "Wool\nCoat", "color": "null",
       "description": "a\tb"};</script>
      <script type="application/ld+json">{ broken</script>`;
    expect(readProduct(html, url)).toMatchObject({
      name: 'Wool Coat',
      color: undefined,
    });
  });

  it.each([
    ['a home page', og({ 'og:title': 'Acme', 'og:image': 'https://a.b/c' })],
    ['a category page', og({ 'og:type': 'product.group', 'og:title': 'Tops' })],
    [
      'a list of products',
      ld({
        '@type': 'ItemList',
        itemListElement: [{ item: { '@type': 'Product', name: 'Tee' } }],
      }),
    ],
  ])('finds no product on %s', (_name, html) =>
    expect(readProduct(html, url)).toBeNull(),
  );

  it('reads schema.org attributes', () => {
    const html = `<div itemscope itemtype="https://schema.org/Product">
      <h1 itemprop="name">Wool <b>Coat</b></h1>
      <div itemprop="brand" itemscope itemtype="https://schema.org/Brand">
        <span itemprop="name">Acme</span></div>
      <img itemprop="image" src="/a.jpg"><img itemprop="image" src="/b.jpg">
      <div itemprop="offers" itemscope itemtype="https://schema.org/Offer">
        <meta itemprop="priceCurrency" content="AUD">
        <span itemprop="price" content="320.00">$320</span></div></div>`;
    expect(readProduct(html, url)).toMatchObject({
      name: 'Wool Coat',
      brand: 'Acme',
      price: 320,
      currency: 'AUD',
      images: ['https://www.shop.com/a.jpg', 'https://www.shop.com/b.jpg'],
    });
  });

  it('reads what is only written on the page', () => {
    const html =
      ld({ '@type': 'Product', name: 'Laurel Shirt' }) +
      og({ 'og:site_name': 'Acme Australia' }) +
      `<nav>100% silk scarves</nav><h3>Fabric</h3><p>100% Linen.</p>
       <table><tr><th>Colour</th><td>Natural</td></tr></table>
       <a href="big.jpg"><img data-large_image="/big.jpg" src="/s.jpg"></a>`;
    expect(readProduct(html, url)).toMatchObject({
      brand: 'Acme',
      fabric: '100% Linen',
      color: 'beige',
      images: ['https://www.shop.com/big.jpg'],
    });
  });

  it('reads a material the shop states', () => {
    const material = (extra: object) =>
      readProduct(ld({ '@type': 'Product', name: 'Bag', ...extra }), url)!
        .fabric;
    expect(material({ material: ['Leather', 'Canvas'] })).toBe(
      'Leather, Canvas',
    );
    expect(
      material({ additionalProperty: { name: 'Material', value: 'Suede' } }),
    ).toBe('Suede');
  });

  it('lists each photo once', () => {
    const html = ld({
      '@type': 'Product',
      image: [
        'https://cdn.shop.com/a_600x.jpg?v=1',
        'https://cdn.shop.com/a.jpg?v=1&width=1200',
        'https://cdn.shop.com/image?id=1&w=9',
        'https://cdn.shop.com/image?id=2&w=9',
      ],
    });
    expect(readProduct(html, url)!.images).toHaveLength(3);
  });

  it('ignores images that are not web addresses', () => {
    const html = ld({
      '@type': 'Product',
      image: ['data:image/png;base64,AA', 'file:///etc/passwd'],
    });
    expect(readProduct(html, url)!.images).toEqual([]);
  });
});

describe('parsePrice', () => {
  it.each([
    ['89.00', 89],
    ['89.9', 89.9],
    ['49,95 €', 49.95],
    ['1,299.00', 1299],
    ['1.299,00', 1299],
    ['$1,299', 1299],
    ['1234.5000', 1234.5],
    [59.989999, 59.99],
    ['0.00', undefined],
    ['Free', undefined],
    [null, undefined],
  ])('reads %s as %s', (value, price) => expect(parsePrice(value)).toBe(price));
});
