import { readProduct } from './read-product';

const pageUrl = new URL('https://www.amazon.com.au/dp/B000000001?ref=share');
const photo = (id: string) =>
  `https://m.media-amazon.com/images/I/${id}._AC_SL1000_.jpg`;

const price = `
  <div id="corePriceDisplay_desktop_feature_div">
    <span class="aok-offscreen"> $1,215.51 with 30 percent savings </span>
    <span class="a-price priceToPay"><span class="a-offscreen"> </span>
      <span aria-hidden="true"><span class="a-price-symbol">$</span><span class="a-price-whole">1,215<span class="a-price-decimal">.</span></span><span class="a-price-fraction">51</span></span>
    </span>
    <span class="a-price a-text-price"><span class="a-offscreen">$1,800.00</span></span>
  </div>`;
const others = `<div>Customers also bought</div><p>Cotton robot shirt, 100% Cotton. Hand wash.</p>`;

const haulPage = `
  <title>Acme Slip Dress, Black, Small : Amazon.com.au</title>
  <span id="productTitle"> Women Satin Slip Dress, Lace Trim &amp; Straps </span>
  ${price}
  <div id="variation_color_name"><label>Colour:</label><span class="selection"> Black </span></div>
  <div class="haul-productFacts-desktop-row"><span class="haul-productFacts-desktop-label">Material composition:</span><span class="haul-productFacts-desktop-value">100% Polyester</span></div>
  <div class="haul-productFacts-desktop-row"><span class="haul-productFacts-desktop-label">Care instructions:</span><span class="haul-productFacts-desktop-value">Machine Wash</span></div>
  <script>P.when('A').register("ImageBlockATF", function(A){ var data = {
    'colorImages': { 'initial': A.$.parseJSON('[{"hiRes":"${photo('a')}","large":"${photo('a-l')}","main":{"x":[1,2]}},{"hiRes":null,"large":"${photo('b')}"}]') },
    'other': [1] }; });</script>
  <script>var x = {"currencyInfo":{"code":"AUD"}}</script>
  ${others}`;

describe('an Amazon page', () => {
  it('fills in what a visitor sees', () =>
    expect(readProduct(haulPage, pageUrl)).toEqual({
      name: 'Women Satin Slip Dress, Lace Trim & Straps',
      price: 1215.51,
      currency: 'AUD',
      color: 'black',
      category: 'dresses',
      fabric: '100% Polyester',
      notes: 'Machine Wash',
      images: [photo('a'), photo('b')],
    }));

  it('reads brand, facts and photos where other pages have them', () => {
    const html = `
      <a id="bylineInfo">Visit the Acme Store</a>
      <span id="productTitle">Linen Shirt</span>
      <div class="a-fixed-left-grid product-facts-detail"><div class="a-col-left"><span><span>Fabric type</span></span></div><div class="a-col-right"><span><span>55% Linen, 45% Cotton</span></span></div></div>
      <div id="feature-bullets"><ul><li><span>Do not tumble dry</span></li></ul></div>
      <script>var d = {'colorImages': { 'initial': [{"hiRes":"${photo('c')}","main":{"y":[3,4]}}]}, 'x': 1}</script>`;
    expect(readProduct(html, pageUrl)).toMatchObject({
      brand: 'Acme',
      category: 'tops',
      fabric: '55% Linen, 45% Cotton',
      notes: 'Do not tumble dry',
      images: [photo('c')],
    });
  });

  it('takes nothing from other products on the page', () => {
    const html = `<span id="productTitle">Dress</span>
      <img id="landingImage" src="${photo('d')}" />${others}`;
    const product = readProduct(html, pageUrl);
    expect(product).toMatchObject({ name: 'Dress', images: [photo('d')] });
    expect(product?.fabric).toBeUndefined();
    expect(product?.notes).toBeUndefined();
    expect(product?.brand).toBeUndefined();
  });

  it('leaves the price empty when it depends on the size', () => {
    const range = price.replace(
      '<span class="a-price ',
      '<span class="a-price-range"></span><span class="a-price ',
    );
    const html = `<span id="productTitle">Dress</span>${range}`;
    expect(readProduct(html, pageUrl)?.price).toBeUndefined();
  });

  it.each(['https://www.notamazon.com/dp/1', 'https://amazon.com.evil.org/'])(
    'is not at %s',
    (address) => expect(readProduct(haulPage, new URL(address))).toBeNull(),
  );
});
