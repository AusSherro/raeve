import { type Json, parseJson } from './page-data';
import { readColor } from './product-words';
import type { Found } from './read-product';

const HOST = /(?:^|\.)uniqlo\.com$/;

/**
 * Uniqlo leaves everything about a product to its scripts, which get it from
 * data in the page (`state`). Returns null for other shops and when the data
 * doesn't have the product the address names.
 */
export function readUniqlo(state: string[], pageUrl: URL): Found | null {
  if (!HOST.test(pageUrl.hostname)) return null;
  const product = state
    .map((source) => findProduct(parseJson(source), pageUrl.pathname))
    .find(Boolean);
  if (!product) return null;

  const colors = listOf(product.colors);
  const linked = linkedColor(pageUrl);
  const color =
    colors.find(({ displayCode }) => displayCode === linked) ??
    (colors.length === 1 ? colors[0] : undefined);
  return {
    name: string(product.name),
    brand: 'Uniqlo',
    color: color && colorName(color),
    category: string(at(product, 'breadcrumbs', 'category').name),
    material: string(product.composition),
    description: [product.washingInformation, product.careInstruction]
      .map((care) => string(care)?.replace(/\s+,/g, ','))
      .join('<br>'),
    offer: readPrice(at(product, 'prices')),
    images: readPhotos(product, color ? [color] : colors, !!color),
  };
}

/** /au/en/products/E465185-000/00 is entry E465185-000-00. */
function findProduct(data: unknown, path: string): Json | undefined {
  const [, id, group] = /\/products\/([^/]+)(?:\/([^/]+))?/.exec(path) ?? [];
  if (!id) return undefined;
  const products = Object.values(at(data, 'entity', 'pdpEntity'))
    .map((entry) => at(entry, 'product'))
    .filter(({ productId }) => productId === id);
  return products.find(({ priceGroup }) => priceGroup === group) ?? products[0];
}

/** The colour someone chose before copying the link: 69, or COL69. */
const linkedColor = ({ searchParams }: URL): string | undefined =>
  searchParams.get('colorDisplayCode') ??
  searchParams.get('colorCode')?.replace(/^COL/i, '');

/** Some names say little, but Uniqlo also groups them for its filters. */
function colorName({ name, filterCode }: Json): string | undefined {
  const shown = string(name);
  return shown && readColor(shown) ? shown : string(filterCode);
}

function readPrice({ promo, base }: Json): Found['offer'] {
  const { value, currency } = at(promo ?? base);
  return typeof value === 'number' && value > 0
    ? { price: value, currency: string(at(currency).code) }
    : undefined;
}

/**
 * Photos of the chosen colour. Without one, a photo of each colour to pick
 * from, the one the page shows first. Models may wear yet another colour.
 */
function readPhotos(product: Json, colors: Json[], chosen: boolean): string[] {
  const { main, sub } = at(product, 'images');
  const shown = at(product, 'representative', 'color').displayCode;
  const codes = colors.map(({ displayCode }) => string(displayCode));
  const ordered = [
    ...codes.filter((code) => code === shown),
    ...codes.filter((code) => code !== shown),
  ];
  return [
    ...ordered.map((code) => at(main, code ?? '').image),
    ...listOf(sub)
      .filter(({ colorCode }) => chosen && colorCode === codes[0])
      .map(({ image }) => image),
  ].filter((image) => typeof image === 'string');
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The object at a path, or an empty one. */
function at(value: unknown, ...path: string[]): Json {
  const found = path.reduce<unknown>(
    (node, key) => (isObject(node) ? node[key] : undefined),
    value,
  );
  return isObject(found) ? found : {};
}

const listOf = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter(isObject) : [];

const string = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;
