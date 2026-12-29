import sharp from 'sharp';
import { hexToOklch, type Oklch } from '../wardrobe/photo-colors';
import {
  arrange,
  type Box,
  cluster,
  divide,
  type Placed,
  realSize,
} from './arrange';
import { findSpotOn, PageMap } from './labels';
import {
  CAP_HEIGHT,
  drawText,
  type Face,
  fitText,
  type FittedText,
  shorten,
  textWidth,
} from './lettering';
import { oklchToHex, PAPER } from './look-colors';
import { paintPiece, type Shadow } from './paint';
import type { Piece } from './pieces';
import { PAGE } from './scenery';

export interface Scene {
  pieces: Piece[];
  /** Left out when empty, which gives the clothes more room. */
  title?: string;
  /** A line under the title of a cover. */
  subtitle?: string;
  /** Whether to list what the pieces are. */
  captions?: boolean;
  /** Which page of a book this is, so that no two in a row look the same. */
  turn?: number;
}

/** Everything on a page, from the back to the front. */
export type Layers = sharp.OverlayOptions[];

/** A way of drawing pages: one for an outfit, one for a book's cover. */
export interface Style {
  look: (scene: Scene) => Promise<Layers>;
  cover: (scene: Scene) => Promise<Layers>;
}

export const FULL_PAGE: Box = { x: 0, y: 0, ...PAGE };
const MAX_CAPTIONS = 12;
const MAX_AROUND = 8;

/** Paint the clothes, and map where on the page each of them can be seen. */
export async function paintPieces(
  pieces: Piece[],
  placed: Placed[],
  look: { shadow: Shadow; outline?: number },
): Promise<{ layers: Layers; map: PageMap }> {
  const layers: Layers = [];
  const map = new PageMap(PAGE);
  for (const place of placed) {
    const piece = pieces[place.index];
    let { image } = piece;
    if (place.crop) image = await fillWith(image, place);
    else if (piece.kind === 'photo') image = await framePhoto(image);
    const painted = await paintPiece(image, place, PAGE, {
      shadow: look.shadow,
      // Prints and tags have an edge of their own.
      outline: piece.kind === 'cutout' ? look.outline : undefined,
    });
    layers.push(...painted.overlays);
    await map.add(place.index, painted.piece);
  }
  return { layers, map };
}

const fillWith = (image: Buffer, { width, height }: Placed) =>
  sharp(image)
    .resize(Math.round(width), Math.round(height), { fit: 'cover' })
    .png({ compressionLevel: 1 })
    .toBuffer();

export interface Arrangement {
  placed: Placed[];
  /** Drawn behind the clothes. */
  under: string;
  /** The space of each piece, if they don't share one. */
  panels?: Box[];
}

/**
 * Whether most pieces are ordinary photos, with a floor or a wall around the
 * garment. Those look best large and side by side, not as small prints.
 */
export function isPhotoLook({ pieces }: Scene): boolean {
  const photos = pieces.filter(({ kind }) => kind === 'photo').length;
  return photos > 0 && photos * 2 >= pieces.length;
}

/** Lay out the clothes of an outfit, or of several for a cover. */
export function layOut(
  scene: Scene,
  area: Box,
  { tilt = 1, isCover = false } = {},
): Arrangement {
  const { pieces, turn = 0 } = scene;
  if (isPhotoLook(scene)) return tile(pieces, area);
  // Around one outfit in the middle, this many would all be tiny.
  const isCrowd = pieces.length > MAX_AROUND;
  const placed =
    isCover || isCrowd
      ? cluster(pieces, area, tilt * 4)
      : arrange(pieces, area, tilt);
  if (turn % 2 === 0) return { placed, under: '' };
  const middle = area.x * 2 + area.width;
  return {
    placed: placed.map((item) => ({
      ...item,
      x: middle - item.x,
      angle: -item.angle,
    })),
    under: '',
  };
}

/** Photos edge to edge, with a coloured panel for pieces that are cut out. */
export function tile(pieces: Piece[], area: Box): Arrangement {
  const gap = 12;
  let under = '';
  const panels = divide(pieces, area);
  const placed = panels.map((panel, index): Placed => {
    const box = {
      x: panel.x + gap / 2,
      y: panel.y + gap / 2,
      width: panel.width - gap,
      height: panel.height - gap,
    };
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const piece = pieces[index];
    if (piece.kind === 'photo') {
      return { ...box, ...centre, index, angle: 0, crop: true };
    }
    const { l, c, h } = hexToOklch(piece.color);
    under += rect(
      box,
      oklchToHex({ l: l > 0.7 ? 0.55 : 0.88, c: Math.min(c, 0.05), h }),
    );
    const real = realSize(piece);
    const scale = Math.min(
      (box.width * 0.86) / real.width,
      (box.height * 0.88) / real.height,
    );
    const size = { width: real.width * scale, height: real.height * scale };
    return { ...size, ...centre, index, angle: 0 };
  });
  return { placed, under, panels };
}

/** An ordinary photo becomes a print with a white edge. */
async function framePhoto(image: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(image).metadata();
  const edge = Math.round(Math.min(width, height) * 0.045);
  return sharp(image)
    .extend({
      top: edge,
      bottom: edge,
      left: edge,
      right: edge,
      background: PAPER,
    })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

export const rect = (box: Box, fill: string, more = '') =>
  `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="${fill}" ${more}/>`;

export interface TitleLook {
  x: number;
  /** Baseline of the first line. */
  y: number;
  face: Face;
  fill: string;
  leading: number;
  anchor?: 'start' | 'middle' | 'end';
}

export function drawLines({ lines, size }: FittedText, look: TitleLook) {
  return lines
    .map((line, i) =>
      drawText(line, look.x, look.y + i * size * look.leading, {
        ...look,
        size,
      }),
    )
    .join('');
}

/** From the top of the first line's capitals to the last line's baseline. */
export const blockHeight = ({ lines, size }: FittedText, leading: number) =>
  lines.length ? size * (CAP_HEIGHT + (lines.length - 1) * leading) : 0;

/** One line if it can be large, otherwise two. */
export function fitTitle(
  text: string | undefined,
  face: Face,
  space: { width: number; maxSize: number; oneLine: number; minSize: number },
): FittedText {
  const { width, maxSize, oneLine, minSize } = space;
  const single = fitText(text ?? '', face, {
    width,
    maxSize,
    minSize: oneLine,
    maxLines: 1,
  });
  if (!single.lines[0]?.endsWith('…')) return single;
  return fitText(text ?? '', face, { width, maxSize, minSize, maxLines: 2 });
}

/** The pieces to name, in order. */
export function namedPieces({ pieces, captions }: Scene) {
  if (!captions) return [];
  const seen = new Set<string>();
  return pieces
    .map((piece, index) => ({ index, piece, name: piece.caption }))
    .filter(({ piece, name }) => {
      // A swing tag says its name already.
      if (piece.kind === 'tag' || !name || seen.has(name)) return false;
      seen.add(name);
      return true;
    })
    .slice(0, MAX_CAPTIONS);
}

/** A name on a paper label, for on top of a garment or a photo. */
export function chip(
  text: string,
  box: Box,
  look: { face: Face; size: number; border?: string },
): string {
  const edge = look.border ? `stroke="${look.border}" stroke-width="5"` : '';
  return (
    rect(box, PAPER, `rx="${box.height / 2}" ${edge}`) +
    drawText(
      text,
      box.x + box.width / 2,
      box.y + box.height / 2 + look.size * 0.34,
      { ...look, fill: '#17130f', anchor: 'middle' },
    )
  );
}

/** Label the pieces in a corner of the panels they have to themselves. */
export function labelPanels(
  panels: Box[],
  names: { index: number; name: string }[],
  look: { face: Face; size: number; border?: string },
): string {
  return names
    .map(({ index, name }) => {
      const panel = panels[index];
      const room = panel.width - 50 - look.size * 1.1;
      const text = shorten(name, look.face, look.size, room);
      const size = chipSize(text, look);
      const y = panel.y + panel.height - size.height - 26;
      return chip(text, { x: panel.x + 25, y, ...size }, look);
    })
    .join('');
}

/** The size of a label with room for its text. */
export const chipSize = (text: string, look: { face: Face; size: number }) => ({
  width: textWidth(text, look.face, look.size) + look.size * 1.1,
  height: look.size * 1.65,
});

/** Label the pieces that `findSpot` found no room beside. */
export function labelOnPieces(
  map: PageMap,
  names: { index: number; name: string }[],
  look: { face: Face; size: number; border?: string },
): string {
  let labels = '';
  for (const { index, name } of names) {
    const text = shorten(name, look.face, look.size, 620);
    const box = findSpotOn(map, index, chipSize(text, look));
    if (box) labels += chip(text, box, look);
  }
  return labels;
}

/** Names one after another, with a mark between them, over a few lines. */
export function runningText(
  names: string[],
  look: { face: Face; size: number; width: number; maxLines: number },
  mark = '  /  ',
): string[] {
  const lines: string[] = [];
  for (const name of names) {
    const joined = lines.length ? `${lines.at(-1)}${mark}${name}` : name;
    if (lines.length && textWidth(joined, look.face, look.size) <= look.width) {
      lines[lines.length - 1] = joined;
    } else if (lines.length < look.maxLines) {
      lines.push(shorten(name, look.face, look.size, look.width));
    }
  }
  return lines;
}

/** The hue that sets an outfit apart, warm and quiet if it has none. */
export function outfitHue(pieces: Piece[]): Oklch {
  return pieces
    .map(({ color }) => hexToOklch(color))
    .reduce((best, color) => (color.c > best.c ? color : best), {
      l: 0.7,
      c: 0.03,
      h: 70,
    });
}
