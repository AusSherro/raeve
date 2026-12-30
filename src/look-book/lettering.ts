import { readFileSync } from 'node:fs';
import { type Font, parse } from 'opentype.js';

export type Face =
  'display' | 'serif' | 'italic' | 'body' | 'masthead' | 'hand' | 'loud';

export const FACES: Record<Face, [family: string, style: string]> = {
  display: ['sofia-sans-extra-condensed', '800-normal'],
  serif: ['instrument-serif', '400-normal'],
  italic: ['instrument-serif', '400-italic'],
  body: ['onest', '400-normal'],
  masthead: ['prata', '400-normal'],
  hand: ['caveat', '700-normal'],
  loud: ['unbounded', '800-normal'],
};
const SCRIPTS = ['latin', 'latin-ext', 'cyrillic'];

/** Roughly the height of a capital, as a share of the font size. */
export const CAP_HEIGHT = 0.7;

export interface TextLook {
  face: Face;
  size: number;
  fill: string;
  anchor?: 'start' | 'middle' | 'end';
  /** Draw only the edge of the letters, this thick. */
  stroke?: number;
}

const loaded = new Map<string, Font | null>();

/** One file of a font. Fonts come split by script, and not all cover each. */
function loadFont(face: Face, script: string): Font | null {
  const [family, style] = FACES[face];
  const name = `@fontsource/${family}/files/${family}-${script}-${style}.woff`;
  let font = loaded.get(name);
  if (font === undefined) {
    font = null;
    try {
      const file = readFileSync(require.resolve(name));
      font = parse(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
      );
    } catch (err) {
      if ((err as { code?: string }).code !== 'MODULE_NOT_FOUND') throw err;
    }
    loaded.set(name, font);
  }
  return font;
}

/** Whether a font is there, rather than the one that stands in for it. */
export const hasOwnFont = (face: Face) => loadFont(face, 'latin') !== null;

function fontFor(char: string, face: Face): Font | undefined {
  for (const candidate of [face, 'body'] as const) {
    for (const script of SCRIPTS) {
      const font = loadFont(candidate, script);
      if (font && font.charToGlyph(char).index > 0) return font;
    }
  }
  return undefined;
}

/** Split text by font. Characters no font has, such as emoji, are left out. */
function runs(text: string, face: Face): { font: Font; text: string }[] {
  const result: { font: Font; text: string }[] = [];
  for (const char of text.normalize('NFC')) {
    const last = result.at(-1);
    if (char === ' ' && last) {
      last.text += char;
      continue;
    }
    const font = fontFor(char, face);
    if (!font) continue;
    if (last?.font === font) last.text += char;
    else result.push({ font, text: char });
  }
  return result;
}

export function textWidth(text: string, face: Face, size: number): number {
  return runs(text, face).reduce(
    (width, run) => width + run.font.getAdvanceWidth(run.text, size),
    0,
  );
}

/**
 * Text as SVG outlines. Drawn this way it looks the same on every computer,
 * whichever fonts are installed there.
 */
export function drawText(
  text: string,
  x: number,
  y: number,
  { face, size, fill, anchor = 'start', stroke }: TextLook,
): string {
  const width = anchor === 'start' ? 0 : textWidth(text, face, size);
  let left = x - (anchor === 'middle' ? width / 2 : width);
  let path = '';
  for (const run of runs(text, face)) {
    path += run.font.getPath(run.text, left, y, size).toPathData(1);
    left += run.font.getAdvanceWidth(run.text, size);
  }
  return stroke
    ? `<path d="${path}" fill="none" stroke="${fill}" stroke-width="${stroke}"/>`
    : `<path d="${path}" fill="${fill}"/>`;
}

/** Shorten text that is too wide, ending it with an ellipsis. */
export function shorten(
  text: string,
  face: Face,
  size: number,
  maxWidth: number,
): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  if (textWidth(chars.join(''), face, size) <= maxWidth) return chars.join('');
  while (
    chars.length &&
    textWidth(`${chars.join('').trimEnd()}…`, face, size) > maxWidth
  ) {
    chars.pop();
  }
  return `${chars.join('').trimEnd()}…`;
}

export interface FittedText {
  lines: string[];
  size: number;
}

/** The largest size, up to `maxSize`, at which text fits its space. */
export function fitText(
  text: string,
  face: Face,
  space: { width: number; maxLines: number; maxSize: number; minSize: number },
): FittedText {
  // Only what can be drawn counts, so a title of just emoji is no title.
  const words = runs(text.replace(/\s+/g, ' ').trim(), face)
    .map((run) => run.text)
    .join('')
    .split(' ')
    .filter(Boolean);
  if (!words.length) return { lines: [], size: 0 };
  for (let size = space.maxSize; size >= space.minSize; size -= 4) {
    const lines = wrap(words, face, size, space.width);
    if (
      lines.length <= space.maxLines &&
      lines.every((line) => textWidth(line, face, size) <= space.width)
    ) {
      return { lines, size };
    }
  }
  const size = space.minSize;
  const lines = wrap(words, face, size, space.width);
  const kept = lines.slice(0, space.maxLines);
  kept.push([kept.pop(), ...lines.slice(space.maxLines)].join(' '));
  return {
    lines: kept.map((line) => shorten(line, face, size, space.width)),
    size,
  };
}

function wrap(words: string[], face: Face, size: number, width: number) {
  const lines: string[] = [];
  for (const word of words) {
    const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && textWidth(joined, face, size) <= width) {
      lines[lines.length - 1] = joined;
    } else {
      lines.push(word);
    }
  }
  return lines;
}
