import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import type { SeenPage } from './read-seen';

/** A shop page someone sent from their own browser. */
export interface SentPage extends SeenPage {
  url: URL;
  html: string;
}

export const MAX_SENT = 5 * 1024 * 1024;
const MAX_UNPACKED = 20 * 1024 * 1024;
const MAX_PHOTOS = 20;

/**
 * Unpack what public/js/send-to-raeve.js packed. Any website can send people
 * to that address, so nothing in it is trusted. Returns null if it's unusable.
 */
export async function unpackSentPage(packed: Buffer): Promise<SentPage | null> {
  let sent: Record<string, unknown>;
  try {
    const json = await promisify(gunzip)(packed, {
      maxOutputLength: MAX_UNPACKED,
    });
    sent = { ...(JSON.parse(json.toString('utf8')) as object) };
  } catch {
    return null;
  }
  const { url, heading, photos, html } = sent;
  if (typeof url !== 'string' || !/^https?:/.test(url) || !URL.canParse(url)) {
    return null;
  }
  return {
    url: new URL(url),
    html: typeof html === 'string' ? html : '',
    heading: typeof heading === 'string' ? heading : '',
    photos: (Array.isArray(photos) ? photos : [])
      .filter((photo) => typeof photo === 'string')
      .slice(0, MAX_PHOTOS),
  };
}
