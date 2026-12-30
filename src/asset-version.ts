import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Response } from 'express';

const PUBLIC = join(__dirname, '..', 'public');
const YEAR = 'public, max-age=31536000, immutable';
const DAY = 'public, max-age=86400, stale-while-revalidate=2592000';

/**
 * The address of one of our own files, with a version that changes when the
 * file does, so that browsers can keep it without asking about it again.
 */
export function assetUrl(path: string): string {
  try {
    const { mtimeMs, size } = statSync(join(PUBLIC, path));
    return `${path}?v=${Math.round(mtimeMs).toString(36)}${size.toString(36)}`;
  } catch {
    return path;
  }
}

/**
 * Makes scripts that import each other use the same versioned addresses as the
 * page. Two addresses for one script would load and run it twice.
 */
export function scriptVersions(): Record<string, string> {
  const names = readdirSync(join(PUBLIC, 'js')).filter((n) => /\.js$/.test(n));
  return Object.fromEntries(
    names.map((name) => [`/js/${name}`, assetUrl(`/js/${name}`)]),
  );
}

/** For our own files: only addresses with a version may be kept unasked. */
export function keepVersioned(res: Response): void {
  if (res.req.query.v) res.setHeader('Cache-Control', YEAR);
}

/** For libraries, which only change when the app is updated. */
export function keepForADay(res: Response): void {
  res.setHeader('Cache-Control', DAY);
}

export function keepForAYear(res: Response): void {
  res.setHeader('Cache-Control', YEAR);
}
