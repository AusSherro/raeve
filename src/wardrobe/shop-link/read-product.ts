import { Parser } from 'htmlparser2';
import type { GarmentCategory } from '../garment-category.enum';
import type { GarmentColor } from '../garment-color.enum';
import { readCategory, readColor, readColorFromName } from './product-words';

export interface ShopProduct {
  name?: string;
  brand?: string;
  price?: number;
  /** Currency code, such as AUD. */
  currency?: string;
  color?: GarmentColor;
  category?: GarmentCategory;
  /** Addresses of product photos, best first. */
  images: string[];
}

type Json = Record<string, unknown>;

interface PageData {
  meta: Map<string, string[]>;
  jsonLd: unknown[];
}

const MAX_TEXT = 200;
const MAX_IMAGES = 3;
/** Shops write these when they have nothing to say. */
const PLACEHOLDER = /^(?:undefined|null|none|n\/?a|-|default title)$/i;

/**
 * Read the product a shop page describes in its published data: schema.org
 * JSON-LD first, then Open Graph tags. Returns null when the page isn't about
 * one product.
 */
export function readProduct(html: string, pageUrl: URL): ShopProduct | null {
  const { meta, jsonLd } = readPage(html);
  const found = merge(readListed(jsonLd, pageUrl), readTags(meta));
  if (!found) return null;

  const { name = '', brand, color = '', category = '', offer, images } = found;
  return {
    name: name || undefined,
    brand,
    ...offer,
    color: readColor(color) ?? readColorFromName(name),
    category: readCategory(name) ?? readCategory(category),
    images: [
      ...new Set(images.flatMap((src) => webAddress(src, pageUrl) ?? [])),
    ].slice(0, MAX_IMAGES),
  };
}

/** What a page says, in the shop's own words. */
interface Found {
  name?: string;
  brand?: string;
  color?: string;
  category?: string;
  offer?: { price: number; currency?: string };
  images: string[];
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

function readPage(html: string): PageData {
  const meta = new Map<string, string[]>();
  const jsonLd: unknown[] = [];
  let script: string | undefined;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === 'meta' && attributes.content) {
        const key = (attributes.property ?? attributes.name)?.toLowerCase();
        if (key) meta.set(key, [...(meta.get(key) ?? []), attributes.content]);
      } else if (
        name === 'script' &&
        /^\s*application\/ld\+json\b/i.test(attributes.type ?? '')
      ) {
        script = '';
      }
    },
    ontext(data) {
      if (script !== undefined) script += data;
    },
    onclosetag(name) {
      if (name !== 'script' || script === undefined) return;
      const data = parseJson(script);
      if (data !== undefined) jsonLd.push(data);
      script = undefined;
    },
  });
  parser.end(html);
  return { meta, jsonLd };
}

/** Parse JSON-LD, allowing for line breaks in text and comment wrappers. */
function parseJson(source: string): unknown {
  const json = source
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/^\s*(?:<!--|\/\/\s*<!\[CDATA\[|<!\[CDATA\[)/, '')
    .replace(/(?:-->|(?:\/\/\s*)?\]\]>|;)\s*$/, '');
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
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

/** The product in a page's JSON-LD. */
function readListed(jsonLd: unknown[], pageUrl: URL): Found | null {
  // Only what a page is about: lists hold other products to look at.
  const nodes = jsonLd
    .flatMap((data) => objects(data))
    .flatMap((node) => [node, ...objects(node['@graph'])])
    .flatMap((node) => [node, ...objects(node.mainEntity)]);
  const product = pickProduct(nodes, pageUrl);
  if (!product) return null;

  const variants = objects(product.hasVariant).map((variant) =>
    withId(nodes, variant),
  );
  const linked = forPage(variants, pageUrl);
  const chosen = linked.length < variants.length ? linked : [];
  return {
    name: text(product.name) ?? text(linked[0]?.name),
    brand: nameOf(product.brand) ?? nameOf(linked[0]?.brand),
    color: findColor(product, linked),
    category: nameOf(product.category),
    offer: readOffers(linked, pageUrl) ?? readOffers([product], pageUrl),
    images: [...chosen, product, ...linked].flatMap(readImages),
  };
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

function webAddress(src: string, pageUrl: URL): string | undefined {
  if (!URL.canParse(src, pageUrl.href)) return undefined;
  const url = new URL(src, pageUrl);
  return /^https?:$/.test(url.protocol) ? url.href : undefined;
}
