import { type Json, parseJson } from './page-data';

/** The version of a product that a page shows first. */
export interface ShownVersion {
  color?: string;
  images: string[];
}

/** Enough for a large shop's page, without keeping Raeve busy for long. */
const MAX_VISITED = 500_000;

/**
 * Some shops leave the other photos and the colour to their scripts, which get
 * them from data in the page. Every shop names things its own way, and the
 * data describes other products and colours too. So this only takes an entry
 * with photos that carries the product's own number (`sku`).
 */
export function readState(
  state: string[],
  sku: string | undefined,
): ShownVersion | undefined {
  if (!sku) return undefined;
  for (const source of state) {
    if (!source.includes(sku)) continue;
    const version = findVersion(parseJson(source), sku);
    if (version) return version;
  }
  return undefined;
}

function findVersion(data: unknown, sku: string): ShownVersion | undefined {
  const queue: unknown[] = [data];
  for (let at = 0; at < queue.length && at < MAX_VISITED; at++) {
    const node = queue[at];
    if (typeof node !== 'object' || node === null) continue;
    const version = Array.isArray(node)
      ? undefined
      : readVersion(node as Json, sku);
    if (version) return version;
    for (const value of Object.values(node)) {
      if (typeof value === 'object' && value !== null) queue.push(value);
    }
  }
  return undefined;
}

function readVersion(node: Json, sku: string): ShownVersion | undefined {
  const { id, sku: ownSku, images, colour, color = colour } = node;
  if (![id, ownSku].some((value) => isNumber(value, sku))) return undefined;
  if (!Array.isArray(images)) return undefined;
  const photos = images.flatMap((image) => imageAddress(image) ?? []);
  if (!photos.length) return undefined;
  return {
    color: typeof color === 'string' ? color : undefined,
    images: photos,
  };
}

const isNumber = (value: unknown, sku: string) =>
  (typeof value === 'string' || typeof value === 'number') &&
  String(value) === sku;

function imageAddress(image: unknown): string | undefined {
  if (typeof image === 'string') return image;
  if (typeof image !== 'object' || image === null) return undefined;
  const { url, src, external } = image as Json;
  return [url, src, external].find((value) => typeof value === 'string');
}
