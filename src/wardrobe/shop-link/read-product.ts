import { Parser } from 'htmlparser2';
import type { GarmentCategory } from '../garment-category.enum';
import type { GarmentColor } from '../garment-color.enum';
import { readAmazon } from './amazon';
import { type Json, type PageData, readLines, readPage } from './page-data';
import { readState } from './read-state';
import { readCategory, readColor, readColorFromName } from './product-words';
import { readCare, readFabric, readLabelled } from './read-fabric';
import { readSeen, type SeenPage } from './read-seen';
import { readShopify } from './shopify';
import { readUniqlo } from './uniqlo';

export interface ShopProduct {
  name?: string;
  brand?: string;
  price?: number;
  /** Currency code, such as AUD. */
  currency?: string;
  color?: GarmentColor;
  category?: GarmentCategory;
  /** Only when it comes in one size. */
  size?: string;
  /** What it is made of, in the shop's words. */
  fabric?: string;
  /** How to wash it. */
  notes?: string;
  /** Addresses of product photos, best first. */
  images: string[];
}

const MAX_TEXT = 200;
/** As many as a garment can have. */
const MAX_IMAGES = 8;
/** Shops write these when they have nothing to say. */
const PLACEHOLDER = /^(?:undefined|null|none|n\/?a|-|default title)$/i;
const COLOR_LABEL = /^(?:colou?r|farbe|couleur|color|colore|цвет)$/i;

/**
 * Read the product a shop page describes in its published data: schema.org
 * JSON-LD first, then what Shopify shops publish separately (`shopifyData`),
 * schema.org attributes and Open Graph tags. Returns null when the page isn't
 * about one product. Amazon and Uniqlo publish no such data, so they are read
 * their own way. `seen` adds what someone's own browser showed.
 */
export function readProduct(
  html: string,
  pageUrl: URL,
  shopifyData?: unknown,
  seen?: SeenPage,
): ShopProduct | null {
  const page = readPage(html);
  const ownWay = readAmazon(html, pageUrl) ?? readUniqlo(page.state, pageUrl);
  // The rest of these pages is mostly reviews and other products.
  const lines = ownWay ? [] : page.lines;
  const found = [
    ownWay,
    readListed(page.jsonLd, pageUrl),
    readShopify(shopifyData, html, pageUrl),
    readListed([page.microdata], pageUrl),
    readTags(page.meta),
    seen ? readSeen(seen, page) : null,
  ].reduce(merge, null);
  if (!found) return null;

  const { offer } = found;
  const shown = readState(page.state, found.sku);
  const name = text(found.name) ?? '';
  const description = readLines(found.description);
  return {
    name: name || undefined,
    brand: text(found.brand) ?? shopName(page),
    ...offer,
    color: findProductColor(
      found.color ?? shown?.color,
      [name, seen?.heading ?? ''],
      lines,
    ),
    category: readCategory(name) ?? readCategory(found.category ?? ''),
    size: text(found.size),
    fabric: readFabric(text(found.material), description, lines),
    notes: readCare(description, lines),
    images: pickImages(
      [
        ...found.images,
        ...(shown?.images ?? []),
        ...page.gallery,
        ...(seen?.photos ?? []),
      ],
      pageUrl,
    ),
  };
}

/** What a page says, in the shop's own words. */
export interface Found {
  name?: string;
  brand?: string;
  color?: string;
  category?: string;
  size?: string;
  /** The shop's number for the version the page shows. */
  sku?: string;
  material?: string;
  /** May hold HTML. */
  description?: string;
  offer?: { price: number; currency?: string };
  images: string[];
}

function findProductColor(
  color = '',
  names: string[],
  lines: string[],
): GarmentColor | undefined {
  return (
    readColor(color) ??
    names.map(readColorFromName).find(Boolean) ??
    readColor(readLabelled(lines, COLOR_LABEL) ?? '')
  );
}

/** A shop that names no brand usually sells its own. */
function shopName({ meta, jsonLd }: PageData): string | undefined {
  const site = withGraph(jsonLd).find(
    (node) => hasType(node, 'WebSite') || hasType(node, 'Organization'),
  );
  const name =
    text(meta.get('og:site_name')?.[0]) ?? (site ? text(site.name) : undefined);
  return name
    ?.replace(/\s+[-–—|]\s.*$/, '')
    .replace(/^(?:www\.)?([\w-]+)\.(?:com|net|co|store|shop)(?:\.\w+)?$/i, '$1')
    .replace(
      /\s+(?:au|australia|us|usa|uk|nz|eu|official|online|store|shop)(?=\s|$)/gi,
      '',
    );
}

/** Parameters that only change how large or sharp an image is. */
const IMAGE_SIZING =
  /^(?:w|h|width|height|wid|hei|q|qlt|quality|crop|fit|fm|fmt|format|auto|dpr|v|sw|sh|sm)$/i;

/** Shopify's file names can end in a size: shirt_600x800.jpg */
const SIZED_FILE = /_(?:(\d+)x\d*|x\d+)(?:_crop_\w+)?(?=(?:@\dx)?\.\w+$)/;

/** Each photo once, as large as it comes; shops list several sizes. */
function pickImages(sources: string[], pageUrl: URL): string[] {
  const images = new Map<string, URL>();
  for (const src of sources) {
    const url = webAddress(src, pageUrl);
    if (!url) continue;
    const key = imageKey(url);
    const known = images.get(key);
    if (!known || widthOf(url) > widthOf(known)) images.set(key, url);
  }
  return [...images.values()].slice(0, MAX_IMAGES).map(({ href }) => href);
}

/** The width an address asks for. Without one, it's the photo as it is. */
function widthOf({ pathname, searchParams }: URL): number {
  const asked =
    ['w', 'width', 'wid'].map((name) => searchParams.get(name)).find(Boolean) ??
    SIZED_FILE.exec(pathname)?.[1];
  return Number.parseInt(asked ?? '', 10) || Infinity;
}

function imageKey(url: URL): string {
  // Next to a file name, the rest only says how to show the photo.
  const isFile = /\.(?:jpe?g|png|webp|avif|gif)$/i.test(url.pathname);
  const params = [...url.searchParams]
    .filter(([name]) => !isFile && !IMAGE_SIZING.test(name))
    .map(([name, value]) => `${name}=${value}`);
  // Shopify serves its files both from its own address and from the shop's.
  const file = /\/(?:cdn\/shop|s\/files(?:\/\d+)+)\/(.+)$/.exec(url.pathname);
  const path = (file ? file[1] : url.host + url.pathname).replace(
    SIZED_FILE,
    '',
  );
  return [path, ...params].join('&');
}

/** The first of two, with gaps filled from the second. */
function merge(first: Found | null, second: Found | null): Found | null {
  if (!first || !second) return first ?? second;
  const given = Object.entries(first).filter(
    ([, value]) => value !== undefined,
  );
  return {
    ...second,
    ...Object.fromEntries(given),
    // One may know the price and the other its currency.
    offer: first.offer
      ? {
          price: first.offer.price,
          currency: first.offer.currency ?? second.offer?.currency,
        }
      : second.offer,
    images: [...first.images, ...second.images],
  };
}

/** The product in Open Graph tags, if the page says it is about one. */
function readTags(meta: PageData['meta']): Found | null {
  const tag = (...names: string[]) =>
    names.map((name) => text(meta.get(name)?.[0])).find(Boolean);

  const price = parsePrice(tag('product:price:amount', 'og:price:amount'));
  const type = tag('og:type')?.toLowerCase() ?? '';
  // Other pages have a title and a picture too.
  const isProduct = type.includes('product') && !type.includes('group');
  if (price === undefined && !isProduct) {
    return null;
  }
  return {
    name: withoutShopName(tag('og:title'), tag('og:site_name')),
    brand: tag('product:brand', 'og:brand'),
    color: tag('product:color'),
    category: tag('product:category'),
    material: tag('product:material'),
    description: tag('og:description', 'description'),
    offer:
      price === undefined
        ? undefined
        : {
            price,
            currency: tag('product:price:currency', 'og:price:currency'),
          },
    images: ['og:image:secure_url', 'og:image'].flatMap(
      (name) => meta.get(name) ?? [],
    ),
  };
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const items = (value: unknown): unknown[] =>
  value === undefined || value === null ? [] : [value].flat();

const objects = (value: unknown): Json[] => items(value).filter(isObject);

/** Plain text of a value; shops leave HTML in their data. */
function text(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  let plain = '';
  const parser = new Parser({ ontext: (data) => (plain += data) });
  parser.end(String(value));
  plain = plain.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  return plain && !PLACEHOLDER.test(plain) ? plain : undefined;
}

/** Text of a field that may hold a list, or an object with a name. */
const nameOf = (value: unknown): string | undefined =>
  items(value)
    .map((item) => text(isObject(item) ? item.name : item))
    .find(Boolean);

const hasType = (node: Json, type: string) =>
  items(node['@type']).some(
    (name) =>
      typeof name === 'string' &&
      name.replace(/^https?:\/\/schema\.org\//, '') === type,
  );

/** What a page is about. Lists hold other products to look at. */
const withGraph = (jsonLd: unknown[]): Json[] =>
  jsonLd
    .flatMap((data) => objects(data))
    .flatMap((node) => [node, ...objects(node['@graph'])])
    .flatMap((node) => [node, ...objects(node.mainEntity)]);

/** The product in schema.org data. */
function readListed(data: unknown[], pageUrl: URL): Found | null {
  const nodes = withGraph(data);
  const product = pickProduct(nodes, pageUrl);
  if (!product) return null;

  const variants = objects(product.hasVariant).map((variant) =>
    withId(nodes, variant),
  );
  const linked = forPage(variants, pageUrl);
  const chosen = linked.length < variants.length ? linked : [];
  return {
    name: text(product.name) ?? text(linked[0]?.name),
    brand: findBrand(product) ?? findBrand(linked[0] ?? {}),
    color: findColor(product, linked),
    category: nameOf(product.category),
    size: shared((variants.length ? variants : [product]).map(sizeOf)),
    sku: text(product.sku),
    material: findMaterial(product) ?? findMaterial(linked[0] ?? {}),
    description: [product, ...linked]
      .map((node) => node.description)
      .find((value) => typeof value === 'string'),
    offer:
      readOffers(linked, pageUrl) ??
      readOffers([product], pageUrl) ??
      readOffers([shownVersion(product)], pageUrl),
    images: [...chosen, product, ...linked].flatMap(readImages),
  };
}

/** A product with only the offers for the version the page itself shows. */
function shownVersion(product: Json): Json {
  const sku = text(product.sku);
  const offers = objects(product.offers).filter(
    (offer) => sku !== undefined && text(offer.sku) === sku,
  );
  return { offers };
}

const findBrand = (node: Json) =>
  nameOf(node.brand) ?? nameOf(node.manufacturer);

const sizeOf = (node: Json) =>
  items(node.size).length > 1 ? undefined : nameOf(node.size);

function findMaterial(node: Json): string | undefined {
  const stated = items(node.material).flatMap((item) => nameOf(item) ?? []);
  if (stated.length) return stated.join(', ');
  const property = objects(node.additionalProperty).find(({ name }) =>
    /^(?:fabric|material|composition)/i.test(text(name) ?? ''),
  );
  return property && text(property.value);
}

function pickProduct(nodes: Json[], pageUrl: URL): Json | undefined {
  const products = nodes.filter((node) => hasType(node, 'Product'));
  return (
    nodes.find((node) => hasType(node, 'ProductGroup')) ??
    products.find((node) => isPage(node.url, pageUrl)) ??
    products[0]
  );
}

/** Variants may only be mentioned by id and described elsewhere. */
const withId = (nodes: Json[], variant: Json): Json =>
  nodes.find((node) => variant['@id'] && node['@id'] === variant['@id']) ??
  variant;

/** The colour, unless there are several and the link doesn't choose one. */
function findColor(product: Json, variants: Json[]): string | undefined {
  return (
    shared(variants.map((variant) => nameOf(variant.color))) ??
    nameOf(product.color) ??
    // Some shops only name it in the variant: "Tee - Navy / M".
    shared(
      variants.map((variant) => readColorFromName(text(variant.name) ?? '')),
    )
  );
}

const readImages = (node: Json): string[] =>
  items(node.image).flatMap((image) => {
    const src = isObject(image) ? (image.url ?? image.contentUrl) : image;
    return typeof src === 'string' ? [src] : [];
  });

/** The variants or offers a link points at, or all if it doesn't say. */
function forPage(nodes: Json[], pageUrl: URL): Json[] {
  const linked = nodes.filter(
    (node) =>
      isPage(node.url, pageUrl) ||
      objects(node.offers).some((offer) => isPage(offer.url, pageUrl)),
  );
  return linked.length ? linked : nodes;
}

/** Whether an address leads to this page, ignoring extras such as utm tags. */
function isPage(value: unknown, pageUrl: URL): boolean {
  if (typeof value !== 'string' || !URL.canParse(value, pageUrl.href)) {
    return false;
  }
  const url = new URL(value, pageUrl);
  const path = (address: URL) => address.pathname.replace(/\/$/, '');
  return (
    path(url) === path(pageUrl) &&
    [...url.searchParams].every(
      ([key, wanted]) => pageUrl.searchParams.get(key) === wanted,
    )
  );
}

/** A value everything agrees on. */
function shared<T>(values: (T | undefined)[]): T | undefined {
  const distinct = new Set(values);
  return distinct.size === 1 ? values[0] : undefined;
}

/** The price, unless it depends on a choice the link doesn't make. */
function readOffers(products: Json[], pageUrl: URL): Found['offer'] {
  const offers = products
    .flatMap((product) => objects(product.offers))
    .flatMap((offer): Json[] => {
      const nested = objects(offer.offers);
      return nested.some(offerPrice) ? nested : [offer];
    });
  const prices = forPage(offers, pageUrl).flatMap((offer) => {
    const price = offerPrice(offer);
    return price ? [price] : [];
  });
  const price = shared(prices.map((offer) => offer.price));
  return price === undefined ? undefined : prices[0];
}

function offerPrice(offer: Json) {
  const current = objects(offer.priceSpecification).find(
    ({ priceType }) =>
      typeof priceType !== 'string' ||
      !/ListPrice|Strikethrough/.test(priceType),
  );
  const { lowPrice, highPrice } = offer;
  const price =
    parsePrice(offer.price) ??
    parsePrice(current?.price) ??
    (highPrice === undefined || parsePrice(highPrice) === parsePrice(lowPrice)
      ? parsePrice(lowPrice)
      : undefined);
  if (price === undefined) return undefined;
  return {
    price,
    currency: text(offer.priceCurrency) ?? text(current?.priceCurrency),
  };
}

/** Read "1,299.00", "49,95 €" and plain numbers. */
export function parsePrice(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  let digits = String(value).replace(/[^\d.,]/g, '');
  const decimal = /[.,](?=\d{1,2}$)/.exec(digits);
  if (typeof value === 'string' && !/^\d+\.\d+$/.test(digits)) {
    digits = decimal
      ? `${digits.slice(0, decimal.index).replace(/[.,]/g, '')}.${digits.slice(decimal.index + 1)}`
      : digits.replace(/[.,]/g, '');
  }
  const price = Math.round(Number.parseFloat(digits) * 100) / 100;
  return price > 0 ? price : undefined;
}

/** "Linen shirt | Some Shop" without the shop. */
function withoutShopName(title?: string, shop?: string): string | undefined {
  if (!title || !shop) return title;
  const parts = title.split(/\s+[-–—|]\s+/);
  const isShop = (part: string) => part.toLowerCase() === shop.toLowerCase();
  if (parts.length > 1 && isShop(parts.at(-1)!)) {
    return title
      .slice(0, title.lastIndexOf(parts.at(-1)!))
      .replace(/\s+[-–—|]\s+$/, '');
  }
  return title;
}

function webAddress(src: string, pageUrl: URL): URL | undefined {
  if (!URL.canParse(src, pageUrl.href)) return undefined;
  const url = new URL(src, pageUrl);
  return /^https?:$/.test(url.protocol) ? url : undefined;
}
