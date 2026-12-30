import type { ListingEdits } from './pile';

/** Marketplace cuts titles off at 100 characters. */
const MAX_TITLE_LENGTH = 100;
/** Depop takes five hashtags. */
const MAX_HASHTAGS = 5;

/** A garment in the seller's language. Empty details are left out. */
export interface ListingFacts {
  name?: string;
  category: string;
  brand?: string;
  size?: string;
  color?: string;
  fabric?: string;
  condition?: string;
  styles?: string[];
}

export interface ListingWords {
  forSale: (title: string) => string;
  inSize: (size: string) => string;
  size: string;
  color: string;
  fabric: string;
  condition: string;
}

export interface Listing {
  title: string;
  text: string;
  hashtags: string;
}

/**
 * A listing from what is known about a garment. It only states facts someone
 * entered: how often it was worn stays out, because wears may not have been
 * recorded, and so do the notes, which are private.
 */
export function writeListing(
  facts: ListingFacts,
  words: ListingWords,
): Listing {
  const { size, color, fabric, condition } = facts;
  const what = nameOf(facts);
  const sizeText =
    size && !hasWord(what, size) ? `, ${words.inSize(size)}` : '';
  const lines = (
    [
      [words.size, size],
      [words.color, color],
      [words.fabric, fabric],
      [words.condition, condition],
    ] as const
  ).flatMap(([label, value]) => (value ? [`${label}: ${value}`] : []));
  return {
    title: shorten(what, MAX_TITLE_LENGTH - sizeText.length) + sizeText,
    text: [words.forSale(what), lines.join('\n')].filter(Boolean).join('\n\n'),
    hashtags: hashtags(facts),
  };
}

/** The listing with the person's own wording where they changed it. */
export function applyEdits(
  listing: Listing,
  edits: ListingEdits | null | undefined,
): Listing {
  return {
    ...listing,
    title: edits?.title ?? listing.title,
    text: edits?.text ?? listing.text,
  };
}

/**
 * Work out what the person changed, given what they were shown and what Raeve
 * would write now. A line Raeve wrote and has since updated, such as the
 * condition, is updated in their version too.
 */
export function readEdits(
  sent: ListingEdits,
  before: Listing,
  after: Listing,
): ListingEdits | undefined {
  const title = clean(sent.title);
  const text = clean(sent.text);
  const edits: ListingEdits = {
    ...(title && title !== before.title ? { title } : {}),
    ...(text && text !== before.text
      ? { text: updateLines(text, before.text, after.text) }
      : {}),
  };
  return edits.title || edits.text ? edits : undefined;
}

function updateLines(text: string, before: string, after: string): string {
  const old = before.split('\n').filter((line) => !after.includes(line));
  const fresh = after.split('\n').filter((line) => !before.includes(line));
  const label = (line: string) => line.split(':')[0];
  const lines = text.split('\n').flatMap((line) => {
    if (!old.includes(line)) return [line];
    return fresh.find((other) => label(other) === label(line)) ?? [];
  });
  const added = fresh.filter(
    (line) => !old.some((other) => label(other) === label(line)),
  );
  return [...lines, ...added].join('\n');
}

const clean = (value?: string) => value?.replace(/\r\n?/g, '\n').trim();

function nameOf({ name, brand, color, category }: ListingFacts): string {
  const what = name || [color, category].filter(Boolean).join(' ');
  const full = brand && !hasWord(what, brand) ? `${brand} ${what}` : what;
  return full.charAt(0).toUpperCase() + full.slice(1);
}

/** Whether a text already says something, as whole words. */
function hasWord(text: string, words: string): boolean {
  const plain = (value: string) =>
    ` ${value
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .join(' ')} `;
  return plain(text).includes(plain(words));
}

function shorten(text: string, length: number): string {
  if (text.length <= length) return text;
  const cut = text.slice(0, length - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : undefined)}…`;
}

function hashtags({ brand, category, color, fabric, styles }: ListingFacts) {
  // "80% wool, 20% nylon" is best found as wool
  const material = fabric?.match(/\p{L}{3,}/u)?.[0];
  const tags = [brand, category, color, material, ...(styles ?? [])]
    .map((word) => word?.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''))
    .filter(Boolean);
  return [...new Set(tags)]
    .slice(0, MAX_HASHTAGS)
    .map((tag) => `#${tag}`)
    .join(' ');
}
