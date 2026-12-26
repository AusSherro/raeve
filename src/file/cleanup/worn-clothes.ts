import sharp from 'sharp';
import {
  ACCESSORIES,
  ACCESSORIES_SIZE,
  type FoundAccessories,
  MASK_SIZE,
  type Region,
} from './accessories';
import { boxSum } from './freshen-cutout';

/**
 * Picks the clothes out of a photo of someone wearing them. Two models look at
 * the photo: one says where there is hair, skin and cloth, the other which
 * cloth is a top, a bottom or a dress. A third may have found shoes, a bag and
 * a hat. This file turns their answers into one mask per piece; running the
 * models is up to the caller.
 */

/** In the order the clothes model reports them. */
const CLOTHES = ['upper', 'lower', 'full'] as const;
/** What a person can wear. Add new ones at the end: stored masks rely on it. */
export const GARMENT_PIECES = [...CLOTHES, ...ACCESSORIES] as const;
export type GarmentPiece = (typeof GARMENT_PIECES)[number];
/** `all` is everything that is worn, as one picture. */
export const PIECES = [...GARMENT_PIECES, 'all'] as const;
export type Piece = (typeof PIECES)[number];

/** Side of the square image each model takes. */
export const PERSON_SIZE = 256;
export const CLOTHES_SIZE = 768;

export interface PersonLabels {
  /** Whether someone is in the photo, and not just a hand holding a hanger. */
  worn: boolean;
  /** Whether a face was seen. */
  face: boolean;
  /** Where there is cloth, from 0 to 1. */
  cloth: Float32Array;
  /** The part of the photo with the person in it, and some space around. */
  around: Region;
}

export interface WornPieces {
  /** Clothes first, the largest before the others. */
  names: GarmentPiece[];
  /**
   * One mask per colour channel, in the order of GARMENT_PIECES. The second
   * three, if there are any, are in a second image below the first.
   */
  masks: Buffer;
}

export interface Grid {
  size: number;
  /** How likely each pixel is part of a garment, from 0 to 1. */
  garment: Float32Array;
  /** Index into CLOTHES, or -1 where there is no garment. */
  piece: Int8Array;
}

/** Below this share of the photo, what was found is not a garment. */
const SMALLEST_SHARE = 0.004;

/** Read the person model: 6 scores per pixel, see LABEL. */
export function readPerson(scores: Float32Array): PersonLabels {
  const LABEL = { hair: 1, body: 2, face: 3, clothes: 4 };
  const pixels = scores.length / 6;
  const counts = [0, 0, 0, 0, 0, 0];
  const cloth = new Float32Array(pixels);
  const someone = new Uint8Array(pixels);
  for (let i = 0; i < pixels; i++) {
    const at = scores.subarray(i * 6, i * 6 + 6);
    const label = at.indexOf(Math.max(...at));
    counts[label]++;
    if (label) someone[i] = 1;
    cloth[i] = softmax(at)[LABEL.clothes];
  }
  const percent = (label: number) => (counts[label] / pixels) * 100;
  const face = percent(LABEL.face);
  const person = face + percent(LABEL.hair) + percent(LABEL.body);
  // Set on 125 photos of clothes alone and 55 of people wearing them.
  const worn = person >= 1.2 || (face >= 0.25 && person >= 0.6);
  return {
    worn,
    face: worn && face >= 0.25,
    cloth,
    around: findRegion(someone, Math.sqrt(pixels)),
  };
}

/** The box around a person, with room for a brim, a bag or shoes. */
function findRegion(someone: Uint8Array, size: number): Region {
  const rows = new Uint32Array(size);
  const columns = new Uint32Array(size);
  someone.forEach((value, i) => {
    rows[Math.floor(i / size)] += value;
    columns[i % size] += value;
  });
  // Specks elsewhere in the photo are not worth zooming out for.
  const isPart = (value: number) => value > size * 0.01;
  const range = (counts: Uint32Array) => [
    Math.max(0, counts.findIndex(isPart)),
    counts.findLastIndex(isPart) + 1 || size,
  ];
  const [top, bottom] = range(rows);
  const [left, right] = range(columns);
  const space = Math.max(bottom - top, right - left) * 0.12;
  const share = (value: number) => Math.max(0, Math.min(1, value / size));
  return {
    left: share(left - space),
    top: share(top - space),
    right: share(right + space),
    bottom: share(bottom + space),
  };
}

function softmax(scores: ArrayLike<number>): number[] {
  const values = Array.from(scores);
  const top = Math.max(...values);
  const powers = values.map((value) => Math.exp(value - top));
  const total = powers.reduce((sum, value) => sum + value, 0);
  return powers.map((value) => value / total);
}

/** Read the clothes model: 4 planes of scores, nothing first. */
export function readClothes(scores: Float32Array): Grid {
  const pixels = scores.length / 4;
  const garment = new Float32Array(pixels);
  const piece = new Int8Array(pixels).fill(-1);
  for (let i = 0; i < pixels; i++) {
    const all = [0, 1, 2, 3].map((plane) => scores[plane * pixels + i]);
    garment[i] = 1 - softmax(all)[0];
    if (garment[i] < 0.5) continue;
    const worn = all.slice(1);
    piece[i] = worn.indexOf(Math.max(...worn));
  }
  return tidyPieces({ size: Math.sqrt(pixels), garment, piece });
}

/**
 * Without an answer from the clothes model, go by where there is cloth. Two
 * separate areas, one above the other, are a top and a bottom.
 */
export function guessPieces({ cloth }: PersonLabels): Grid {
  const size = Math.sqrt(cloth.length);
  const piece = new Int8Array(cloth.length).fill(-1);
  for (let i = 0; i < piece.length; i++) if (cloth[i] >= 0.5) piece[i] = 2;
  const areas = findAreas(piece, size)
    .filter((area) => area.pixels.length > cloth.length * SMALLEST_SHARE)
    .sort((a, b) => b.pixels.length - a.pixels.length)
    .slice(0, 2)
    .map(({ pixels }) => ({
      pixels,
      rows: pixels.map((at) => Math.floor(at / size)),
    }))
    .sort((a, b) => median(a.rows) - median(b.rows));
  if (areas.length === 2) {
    const [above, below] = areas;
    const waist = (median(above.rows) + median(below.rows)) / 2;
    const apart =
      above.rows.filter((row) => row < waist).length > above.rows.length * 0.9;
    if (apart) {
      for (const at of above.pixels) piece[at] = 0;
      for (const at of below.pixels) piece[at] = 1;
    }
  }
  return tidyPieces({ size, garment: Float32Array.from(cloth), piece });
}

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

interface Area {
  piece: number;
  pixels: number[];
  /** How often it borders on nothing (0) and on each piece (1, 2, 3). */
  beside: number[];
}

/** Connected areas of the same piece. */
function findAreas(piece: Int8Array, size: number): Area[] {
  const seen = new Uint8Array(piece.length);
  const areas: Area[] = [];
  for (let start = 0; start < piece.length; start++) {
    if (seen[start] || piece[start] < 0) continue;
    const area: Area = {
      piece: piece[start],
      pixels: [start],
      beside: [0, 0, 0, 0],
    };
    seen[start] = 1;
    for (let next = 0; next < area.pixels.length; next++) {
      const at = area.pixels[next];
      const x = at % size;
      const visit = (other: number) => {
        if (piece[other] !== area.piece) area.beside[piece[other] + 1]++;
        else if (!seen[other]) {
          seen[other] = 1;
          area.pixels.push(other);
        }
      };
      if (x > 0) visit(at - 1);
      if (x < size - 1) visit(at + 1);
      if (at >= size) visit(at - size);
      if (at < piece.length - size) visit(at + size);
    }
    areas.push(area);
  }
  return areas;
}

/** Give patches to the piece around them, and drop what is too small to wear. */
function tidyPieces(grid: Grid): Grid {
  const { size, garment, piece } = grid;
  const total = piece.reduce((sum, value) => sum + (value >= 0 ? 1 : 0), 0);
  const set = (area: Area, value: number) => {
    for (const at of area.pixels) {
      piece[at] = value;
      if (value < 0) garment[at] = 0;
    }
  };
  const areas = findAreas(piece, size);
  areas.sort((a, b) => a.pixels.length - b.pixels.length);
  for (const area of areas) {
    if (area.pixels.length > total * 0.1) continue;
    const [nothing, ...others] = area.beside;
    const most = Math.max(...others);
    // Mostly surrounded by it. Legs below a coat only touch it at the top.
    if (most > nothing) set(area, others.indexOf(most));
    else if (area.pixels.length < total * 0.03) set(area, -1);
  }
  const counts = countPieces(piece);
  const smallest = Math.max(
    Math.max(...counts) * 0.06,
    piece.length * SMALLEST_SHARE,
  );
  for (const area of findAreas(piece, size)) {
    if (counts[area.piece] < smallest) set(area, -1);
  }
  return grid;
}

function countPieces(piece: Int8Array): number[] {
  const counts = CLOTHES.map(() => 0);
  for (const value of piece) if (value >= 0) counts[value]++;
  return counts;
}

export const hasPieces = ({ piece }: Grid): boolean =>
  piece.some((value) => value >= 0);

/**
 * Whether the pieces cover most of the cloth that the person model saw. If not,
 * the clothes model was unsure, and may do better with a sharper photo.
 */
export function coversCloth({ cloth }: PersonLabels, { piece }: Grid): boolean {
  const seen = cloth.reduce((sum, value) => sum + (value >= 0.5 ? 1 : 0), 0);
  const found = piece.reduce((sum, value) => sum + (value >= 0 ? 1 : 0), 0);
  return found / piece.length >= (seen / cloth.length) * 0.6;
}

/**
 * Masks at the size of the photo. `cutout` is the person without the
 * background, whose outline is sharper than what the models give.
 */
export async function drawPieces(
  photo: Buffer,
  grid: Grid,
  cutout?: Buffer,
  accessories?: FoundAccessories,
): Promise<WornPieces> {
  const { data: light, info } = await sharp(photo)
    .flatten({ background: '#ffffff' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const alpha = cutout && (await readAlpha(cutout, width, height));
  const radius = Math.max(2, Math.round(Math.max(width, height) * 0.005));
  const garment = followEdges(
    enlarge(
      grid.garment,
      grid.size,
      width,
      height,
      wholePhoto(grid.size, width, height),
    ),
    light,
    width,
    height,
    radius,
  );
  if (alpha) trimTo(alpha, garment);

  const pixels = width * height;
  const found = accessories?.masks ?? [];
  const masks = Buffer.alloc(pixels * 3 * (found.length ? 2 : 1));
  for (const { name, mask } of found) {
    // Only the part of the photo around it, since most of these are small.
    const place = placeOnPhoto(accessories!.view);
    const box = boxAround(mask, place, width, height, radius * 4);
    const drawn = followEdges(
      enlarge(mask, MASK_SIZE, box.width, box.height, {
        ...place,
        left: place.left + box.x * place.scaleX,
        top: place.top + box.y * place.scaleY,
      }),
      cutBox(light, width, box),
      box.width,
      box.height,
      radius,
    );
    if (alpha) trimTo(cutBox(alpha, width, box), drawn);
    const channel = ACCESSORIES.indexOf(name);
    for (let i = 0; i < drawn.length; i++) {
      const row = box.y + Math.floor(i / box.width);
      const at = row * width + box.x + (i % box.width);
      masks[(pixels + at) * 3 + channel] = Math.round(drawn[i] * 255);
      // Shoes end where trousers begin. A bag strap would leave a gap instead.
      if (name !== 'bag') garment[at] = Math.min(garment[at], 1 - drawn[i]);
    }
  }

  const near = nearPieces(grid).map((values) =>
    enlarge(
      values,
      grid.size,
      width,
      height,
      wholePhoto(grid.size, width, height),
    ),
  );
  for (let i = 0; i < pixels; i++) {
    // Blended first, so that the line between two pieces has no steps.
    let nearest = 0;
    for (let at = 1; at < near.length; at++) {
      if (near[at][i] > near[nearest][i]) nearest = at;
    }
    if (near[nearest][i] < 0.5) continue;
    masks[i * 3 + nearest] = Math.round(garment[i] * 255);
  }
  const counts = countPieces(grid.piece);
  const clothes = CLOTHES.filter((_name, index) => counts[index]).sort(
    (a, b) => counts[CLOTHES.indexOf(b)] - counts[CLOTHES.indexOf(a)],
  );
  return {
    names: [...clothes, ...found.map(({ name }) => name)],
    masks: await sharp(masks, {
      raw: { width, height: masks.length / 3 / width, channels: 3 },
    })
      .webp({ lossless: true, effort: 2 })
      .toBuffer(),
  };
}

/** How much of each piece is around every pixel, reaching past the outline. */
function nearPieces({ piece, size }: Grid): Float32Array[] {
  const reach = Math.max(2, Math.round(size / 100));
  return CLOTHES.map((_name, index) =>
    boxSum(
      Float32Array.from(piece, (value) => (value === index ? 1 : 0)),
      size,
      size,
      reach,
    ),
  );
}

/** Where the photo's pixels are on a smaller square grid. */
interface Placement {
  scaleX: number;
  scaleY: number;
  left: number;
  top: number;
}

const wholePhoto = (
  size: number,
  width: number,
  height: number,
): Placement => ({
  scaleX: size / width,
  scaleY: size / height,
  left: 0,
  top: 0,
});

/** The masks of accessories are of the part of the photo that was zoomed to. */
function placeOnPhoto(view: FoundAccessories['view']): Placement {
  const shrink = MASK_SIZE / ACCESSORIES_SIZE;
  const scale = view.scale * shrink;
  return {
    scaleX: scale,
    scaleY: scale,
    left: view.padX * shrink - view.left * scale,
    top: view.padY * shrink - view.top * scale,
  };
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of the photo that a small mask covers, with some space around. */
function boxAround(
  mask: Float32Array,
  place: Placement,
  width: number,
  height: number,
  space: number,
): Box {
  let [left, top, right, bottom] = [MASK_SIZE, MASK_SIZE, 0, 0];
  mask.forEach((value, i) => {
    if (value < 0.01) return;
    const x = i % MASK_SIZE;
    const y = Math.floor(i / MASK_SIZE);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  });
  // One more pixel of the mask on each side, which blending reaches into.
  const from = (at: number, start: number, scale: number, size: number) =>
    Math.max(
      0,
      Math.min(size - 1, Math.floor((at - 1 - start) / scale) - space),
    );
  const to = (at: number, start: number, scale: number, size: number) =>
    Math.max(1, Math.min(size, Math.ceil((at + 1 - start) / scale) + space));
  const x = from(left, place.left, place.scaleX, width);
  const y = from(top, place.top, place.scaleY, height);
  return {
    x,
    y,
    width: Math.max(1, to(right, place.left, place.scaleX, width) - x),
    height: Math.max(1, to(bottom, place.top, place.scaleY, height) - y),
  };
}

/** One part of an image with a single channel. */
function cutBox(image: Buffer, width: number, box: Box): Buffer {
  const part = Buffer.alloc(box.width * box.height);
  for (let row = 0; row < box.height; row++) {
    const start = (box.y + row) * width + box.x;
    image.copy(part, row * box.width, start, start + box.width);
  }
  return part;
}

function enlarge(
  values: Float32Array,
  size: number,
  width: number,
  height: number,
  { scaleX, scaleY, left: startX, top: startY }: Placement,
): Float32Array {
  const result = new Float32Array(width * height);
  const clamp = (value: number) => Math.max(0, Math.min(size - 1, value));
  for (let y = 0, i = 0; y < height; y++) {
    const sy = clamp((y + 0.5) * scaleY + startY - 0.5);
    const top = Math.floor(sy) * size;
    const low = Math.min(size - 1, Math.floor(sy) + 1) * size;
    const mixY = sy - Math.floor(sy);
    for (let x = 0; x < width; x++, i++) {
      const sx = clamp((x + 0.5) * scaleX + startX - 0.5);
      const left = Math.floor(sx);
      const right = Math.min(size - 1, left + 1);
      const mixX = sx - left;
      const above =
        values[top + left] * (1 - mixX) + values[top + right] * mixX;
      const below =
        values[low + left] * (1 - mixX) + values[low + right] * mixX;
      result[i] = above * (1 - mixY) + below * mixY;
    }
  }
  return result;
}

/** Move a soft mask's edge onto the nearest edge in the photo (guided filter). */
function followEdges(
  mask: Float32Array,
  light: Buffer,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const blur = (value: (i: number) => number) =>
    boxSum(
      Float32Array.from({ length: mask.length }, (_, i) => value(i)),
      width,
      height,
      radius,
    );
  const count = blur(() => 1);
  const guide = blur((i) => light[i] / 255);
  const average = blur((i) => mask[i]);
  const both = blur((i) => (mask[i] * light[i]) / 255);
  const square = blur((i) => (light[i] / 255) ** 2);
  const slope = new Float32Array(mask.length);
  const base = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    const g = guide[i] / count[i];
    const m = average[i] / count[i];
    const spread = square[i] / count[i] - g * g;
    slope[i] = (both[i] / count[i] - g * m) / (spread + 0.001);
    base[i] = m - slope[i] * g;
  }
  const slopes = blur((i) => slope[i]);
  const bases = blur((i) => base[i]);
  return mask.map((_, i) => {
    const value = (slopes[i] * (light[i] / 255) + bases[i]) / count[i];
    // Steeper, so that the edge is crisp and the inside solid.
    return Math.max(0, Math.min(1, (value - 0.5) * 2 + 0.5));
  });
}

const readAlpha = (
  cutout: Buffer,
  width: number,
  height: number,
): Promise<Buffer> =>
  sharp(cutout)
    .ensureAlpha()
    .extractChannel(3)
    .resize(width, height, { fit: 'fill' })
    .raw()
    .toBuffer();

/** Keep a mask inside a cut-out, unless the cut-out missed the garment. */
function trimTo(alpha: Buffer, garment: Float32Array): void {
  let all = 0;
  let kept = 0;
  for (let i = 0; i < garment.length; i++) {
    all += garment[i];
    kept += Math.min(garment[i], alpha[i] / 255);
  }
  if (kept < all * 0.8) return;
  for (let i = 0; i < garment.length; i++) {
    garment[i] = Math.min(garment[i], alpha[i] / 255);
  }
}

/** Masks made by `drawPieces`, or by older versions with only the clothes. */
async function readMasks(photo: Buffer, masks: Buffer) {
  const size = await sharp(photo).metadata();
  const { data, info } = await sharp(masks)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width } = info;
  const images = Math.max(
    1,
    Math.round((info.height * size.width) / (width * size.height)),
  );
  return { data, width, height: info.height / images, images };
}

/** Which pieces there are masks for, clothes before anything else. */
export async function listPieces(
  photo: Buffer,
  masks: Buffer,
): Promise<GarmentPiece[]> {
  const { data, width, height, images } = await readMasks(photo, masks);
  const totals = GARMENT_PIECES.map(() => 0);
  const pixels = width * height;
  for (let i = 0; i < pixels * images; i++) {
    const first = i < pixels ? 0 : 3;
    for (let c = 0; c < 3; c++) totals[first + c] += data[i * 3 + c];
  }
  const total = (name: GarmentPiece) => totals[GARMENT_PIECES.indexOf(name)];
  return [
    ...[...CLOTHES].sort((a, b) => total(b) - total(a)),
    ...ACCESSORIES,
  ].filter((name) => total(name) > 0);
}

/** One piece of a worn photo, with everything else see-through. */
export async function cutOutPiece(
  photo: Buffer,
  masks: Buffer,
  piece: Piece,
): Promise<Buffer> {
  const { data, width, height, images } = await readMasks(photo, masks);
  const pixels = width * height;
  const mask = Buffer.alloc(pixels);
  const index = GARMENT_PIECES.findIndex((name) => name === piece);
  for (let i = 0; i < pixels; i++) {
    if (index >= 0)
      mask[i] = data[(pixels * Math.floor(index / 3) + i) * 3 + (index % 3)];
    else {
      for (let image = 0; image < images; image++) {
        const at = (pixels * image + i) * 3;
        mask[i] = Math.max(mask[i], data[at], data[at + 1], data[at + 2]);
      }
    }
  }
  return applyMask(
    photo,
    await sharp(mask, {
      raw: { width, height, channels: 1 },
    })
      .png()
      .toBuffer(),
  );
}

/** Make a photo see-through wherever a greyscale mask is black. */
export async function applyMask(photo: Buffer, mask: Buffer): Promise<Buffer> {
  // Two steps, because sharp drops transparency after adding it, not before.
  const { data, info } = await sharp(photo)
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const alpha = await sharp(mask)
    .toColourspace('b-w')
    .extractChannel(0)
    .resize(width, height, { fit: 'fill' })
    .raw()
    .toBuffer();
  return sharp(data, { raw: { width, height, channels } })
    .joinChannel(alpha, { raw: { width, height, channels: 1 } })
    .webp({ quality: 92, alphaQuality: 100 })
    .toBuffer();
}
