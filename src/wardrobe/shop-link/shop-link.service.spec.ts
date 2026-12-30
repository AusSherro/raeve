import sharp from 'sharp';
import { type PublicResponse, PublicFetchError } from './public-fetch';
import { findLink, ShopLinkService } from './shop-link.service';

type Answer = Partial<Omit<PublicResponse, 'body' | 'url'>> & {
  body?: string | Buffer;
};

class TestService extends ShopLinkService {
  constructor(private readonly answer: Answer | Error) {
    super();
  }

  protected fetchPublic(url: URL): Promise<PublicResponse> {
    if (this.answer instanceof Error) return Promise.reject(this.answer);
    const { status = 200, headers = {}, body = '' } = this.answer;
    return Promise.resolve({ url, status, headers, body: Buffer.from(body) });
  }
}

const link = 'https://www.shop.com/p/1';
const product =
  '<script type="application/ld+json">{"@type":"Product","name":"Tée"}</script>';

describe('ShopLinkService', () => {
  it('names the shop', async () => {
    const service = new TestService({ body: product });
    await expect(service.read(link)).resolves.toMatchObject({
      name: 'Tée',
      shop: 'shop.com',
    });
  });

  it('reads pages in older encodings', async () => {
    const service = new TestService({
      headers: { 'content-type': 'text/html; charset=ISO-8859-1' },
      body: Buffer.from(product, 'latin1'),
    });
    await expect(service.read(link)).resolves.toMatchObject({ name: 'Tée' });
  });

  it.each([
    ['uses', '{"variants":[],"title":"Tee","vendor":"Acme"}', 'Acme'],
    ['does without', '<html>', undefined],
  ])('%s what a Shopify shop publishes', async (_name, data, brand) => {
    class ShopifyService extends ShopLinkService {
      protected fetchPublic(url: URL): Promise<PublicResponse> {
        const body = url.pathname.endsWith('.js')
          ? data
          : `${product} <script>Shopify.shop = "a"</script>`;
        return Promise.resolve({
          url,
          status: 200,
          headers: {},
          body: Buffer.from(body),
        });
      }
    }
    const { name, brand: found } = await new ShopifyService().read(
      'https://shop.com/products/tee',
    );
    expect([name, found]).toEqual(['Tée', brand]);
  });

  it.each<[string, Answer | Error]>([
    ['blocked', { status: 403, body: product }],
    ['blocked', { status: 429 }],
    ['blocked', { headers: { 'cf-mitigated': 'challenge' } }],
    ['blocked', { body: '<title>Just a moment...</title>' }],
    ['blocked', { body: '<form action="/errors/validateCaptcha"></form>' }],
    ['notFound', { status: 404, body: product }],
    ['unreachable', { status: 500 }],
    ['noProduct', { body: '<h1>Hello</h1>' }],
    [
      'noProduct',
      { body: `<script src="/a.js"></script><p>${'Shirts '.repeat(50)}</p>` },
    ],
    [
      'emptyPage',
      { body: '<title>Shop</title><div></div><script src="/a.js"></script>' },
    ],
    ['private', new PublicFetchError('private', '')],
  ])('says when a page is %s', async (problem, answer) => {
    await expect(new TestService(answer).read(link)).rejects.toMatchObject({
      problem,
    });
  });

  it('hands over photos as WebP', async () => {
    const body = await sharp({
      create: { width: 3000, height: 1500, channels: 3, background: 'red' },
    })
      .jpeg()
      .toBuffer();
    const photo = await new TestService({ body }).readPhoto(link);
    await expect(sharp(photo).metadata()).resolves.toMatchObject({
      format: 'webp',
      width: 2048,
    });
  });

  it.each([
    'not a photo',
    '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
  ])('refuses %s as a photo', async (body) => {
    await expect(
      new TestService({ body }).readPhoto(link),
    ).rejects.toMatchObject({ problem: 'noPhoto' });
  });
});

describe('findLink', () => {
  it.each([
    [' https://shop.com/a?b=1 ', 'https://shop.com/a?b=1'],
    ['Look at this! https://shop.com/a\nSent from', 'https://shop.com/a'],
    ['shop.com/a', 'https://shop.com/a'],
  ])('finds the link in %j', (input, expected) =>
    expect(findLink(input).href).toBe(expected),
  );

  it.each(['', 'blue shirt', 'shirt'])('finds none in %j', (input) =>
    expect(() => findLink(input)).toThrow(),
  );
});
