import type { PageData } from './page-data';
import type { Found } from './read-product';

/** What the person's own browser showed of a product page. */
export interface SeenPage {
  /** The page's main heading. */
  heading: string;
  /** Addresses of the large photos near the top. */
  photos: string[];
}

/** Lines below the product's name in which its price can be. */
const NEARBY_LINES = 12;
const PRICE =
  /(?:[$£€¥₹]|\b(?:AUD|NZD|USD|GBP|EUR|ZAR))\s?\d[\d.,]*|\d[\d.,]*\s?€/g;
/** Instalments, discounts and delivery name other amounts. */
const OTHER_AMOUNT =
  /\b(?:pay|payments?|instal\w*|weeks?|weekly|fortnight\w*|months?|save|saving|off|over|spend|free|delivery|shipping|orders?|\d\s?x)\b|(?:after|clear|zip)pay|klarna/i;

/**
 * The product as a visitor sees it, for pages that hold no data about it.
 * Only for a page someone sent on purpose: any page has a heading.
 */
export function readSeen(
  { heading }: SeenPage,
  { lines }: PageData,
): Found | null {
  const name = heading.replace(/\s+/g, ' ').trim();
  const at = lines.findIndex(
    (line) => line.toLowerCase() === name.toLowerCase(),
  );
  if (!name || at === -1) return null;
  const amounts = lines
    .slice(at + 1, at + 1 + NEARBY_LINES)
    .filter((line) => !OTHER_AMOUNT.test(line))
    .flatMap((line) => line.match(PRICE) ?? []);
  const price = currentPrice(amounts);
  return price ? { name, offer: { price }, images: [] } : null;
}

/** The only price, or the lower of an old and a new one. */
function currentPrice(amounts: string[]): number | undefined {
  const prices = new Set(amounts.map(toNumber).filter((price) => price > 0));
  return prices.size && prices.size <= 2 ? Math.min(...prices) : undefined;
}

/** "$1,299.00" and "49,95 €". */
function toNumber(amount: string): number {
  const digits = amount.replace(/[^\d.,]/g, '').replace(/[.,]$/, '');
  const [, whole, cents = '0'] = /^(.*?)(?:[.,](\d{2}))?$/.exec(digits) ?? [];
  return Number(`${whole.replace(/[.,]/g, '')}.${cents}`);
}
