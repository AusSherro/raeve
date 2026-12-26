import { DomUtils, parseDocument } from 'htmlparser2';
import { type Json, parseJson } from './page-data';
import type { Found } from './read-product';

type Parent = Parameters<typeof DomUtils.findAll>[1];
type Element = ReturnType<typeof DomUtils.findAll>[number];

const HOST = /(?:^|\.)amazon\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/;
/** Rows such as "Fabric type: 100% Cotton", named differently per section. */
const FACT_ROW =
  /(?:^|\s)(?:haul-productFacts-desktop-row|product-facts-detail)/;
const FABRIC_LABEL = /^(?:material|fabric|composition)/i;

/**
 * Amazon publishes no product data for other programs, so this reads what a
 * visitor sees. Returns null for other shops and for pages without a product.
 */
export function readAmazon(html: string, pageUrl: URL): Found | null {
  if (!HOST.test(pageUrl.hostname)) return null;
  const page = parseDocument(html).children;
  const name = textOf(byId(page, 'productTitle'));
  if (!name) return null;

  const facts = readFacts(page);
  const bullets = byId(page, 'feature-bullets');
  return {
    name,
    brand: readBrand(textOf(byId(page, 'bylineInfo'))),
    color: textOf(
      byClass(byId(page, 'variation_color_name')?.children, 'selection')[0],
    ),
    material: facts.find(([label]) => FABRIC_LABEL.test(label))?.[1],
    description: [
      ...facts.map(([, value]) => value),
      ...find(bullets?.children, ({ name }) => name === 'li').map(textOf),
    ].join('\n'),
    offer: readPrice(page, html),
    images: readPhotos(page, html),
  };
}

const find = (nodes: Parent | undefined, test: (tag: Element) => boolean) =>
  nodes ? DomUtils.findAll(test, nodes) : [];

const byId = (nodes: Parent, id: string): Element | undefined =>
  find(nodes, ({ attribs }) => attribs.id === id)[0];

const byClass = (nodes: Parent | undefined, ...names: string[]) =>
  find(nodes, ({ attribs }) =>
    (attribs.class ?? '').split(/\s+/).some((name) => names.includes(name)),
  );

const textOf = (tag: Element | undefined): string =>
  tag ? DomUtils.innerText(tag).replace(/\s+/g, ' ').trim() : '';

const readFacts = (page: Parent): [label: string, value: string][] =>
  find(page, ({ attribs }) => FACT_ROW.test(attribs.class ?? '')).flatMap(
    (row) => {
      const [label, ...value] = find(row.children, ({ children }) =>
        children.some((node) => DomUtils.isText(node) && node.data.trim()),
      ).map(textOf);
      return value.length ? [[label, value.join(' ')]] : [];
    },
  );

/** The line above the title: "Visit the Acme Store" or "Brand: Acme". */
const readBrand = (byline: string): string | undefined =>
  (/^Visit the (.+) Store$/i.exec(byline) ??
    /^Brand:\s*(.+)$/i.exec(byline))?.[1];

/** The price to pay, unless it depends on a choice not made yet. */
function readPrice(page: Parent, html: string): Found['offer'] {
  const [area] = find(page, ({ attribs }) =>
    /^corePrice/.test(attribs.id ?? ''),
  );
  if (!area || byClass(area.children, 'a-price-range').length) return undefined;
  const [tag] = [
    ...byClass(area.children, 'priceToPay', 'apexPriceToPay'),
    ...byClass(area.children, 'a-price'),
  ];
  const digits = (name: string) =>
    textOf(byClass(tag?.children, name)[0]).replace(/\D/g, '');
  const price = Number(
    `${digits('a-price-whole')}.${digits('a-price-fraction') || 0}`,
  );
  if (!(price > 0)) return undefined;
  const currency = /"currencyInfo"\s*:\s*\{\s*"code"\s*:\s*"([A-Z]{3})"/;
  return { price, currency: currency.exec(html)?.[1] };
}

/** The photos of the version shown, which its gallery gets from a script. */
function readPhotos(page: Parent, html: string): string[] {
  const start = /'colorImages'\s*:\s*\{\s*'initial'\s*:[^[]{0,40}(?=\[)/.exec(
    html,
  );
  const listed = start
    ? parseJson(listAt(html, start.index + start[0].length))
    : undefined;
  const photos = (Array.isArray(listed) ? (listed as Json[]) : []).flatMap(
    (photo) =>
      [photo?.hiRes, photo?.large].find((src) => typeof src === 'string') ?? [],
  );
  if (photos.length) return photos;
  const main = byId(page, 'landingImage')?.attribs;
  const src = main?.['data-old-hires'] || main?.src;
  return src ? [src] : [];
}

/** The JSON list that starts at a position, up to its closing bracket. */
function listAt(source: string, start: number): string {
  const token = /"(?:[^"\\]|\\.)*"|[[\]]/g;
  token.lastIndex = start;
  let depth = 0;
  for (let match = token.exec(source); match; match = token.exec(source)) {
    if (match[0] === '[') depth++;
    if (match[0] === ']' && --depth === 0) {
      return source.slice(start, token.lastIndex);
    }
  }
  return '';
}
