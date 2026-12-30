import { gzipSync } from 'node:zlib';
import { ShopLinkService } from './shop-link.service';

const photo = 'https://img.shop.com/a.jpg';
const page = {
  url: 'https://www.shop.com/au/slim-stretch-shirt',
  heading: 'BLACK SLIM  Stretch Shirt',
  photos: [photo, 'javascript:alert(1)', 7],
  html: '',
};
const body = (...lines: string[]) =>
  `<p>Free delivery over $100</p><h1>Black Slim Stretch Shirt</h1>${lines
    .map((line) => `<p>${line}</p>`)
    .join('')}`;

const send = (sent: unknown) =>
  new ShopLinkService().readSent(
    Buffer.isBuffer(sent) ? sent : gzipSync(JSON.stringify(sent)),
  );
const priceIn = async (...lines: string[]) =>
  (await send({ ...page, html: body(...lines) })).price;

describe('a page sent from a browser', () => {
  it('is read as the visitor sees it when it holds no data', () =>
    expect(
      send({ ...page, html: body('$49.95', '97% Cotton, 3% Elastane') }),
    ).resolves.toEqual({
      name: 'BLACK SLIM Stretch Shirt',
      price: 49.95,
      color: 'black',
      category: 'tops',
      fabric: '97% Cotton, 3% Elastane',
      images: [photo],
      link: page.url,
      shop: 'shop.com',
    }));

  it('trusts the data in the page more', () => {
    const data = '{"@type":"Product","name":"Tee","offers":{"price":20}}';
    const html = `<script type="application/ld+json">${data}</script>${body('$49.95')}`;
    return expect(send({ ...page, html })).resolves.toMatchObject({
      name: 'Tee',
      price: 20,
    });
  });

  it('takes the sale price, and none when unsure', async () => {
    await expect(
      priceIn('Was $1,199.00', 'Now $999', 'or 4 payments of $249.75'),
    ).resolves.toBe(999);
    await expect(priceIn('49,95 €')).resolves.toBe(49.95);
    await expect(
      send({ ...page, html: body('$10', '$20', '$30') }),
    ).rejects.toMatchObject({ problem: 'noProduct' });
  });

  it.each([
    ['not packed', Buffer.from('hello')],
    ['not an object', null],
    ['from no website', { ...page, url: 'file:///etc/passwd' }],
  ])('is refused when it is %s', (_, sent) =>
    expect(send(sent)).rejects.toMatchObject({ problem: 'invalid' }),
  );
});
