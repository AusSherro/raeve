import sharp from 'sharp';
import { readPhotoColors } from '../wardrobe/photo-colors';
import type { Slot } from '../wardrobe/suggest/garment-look';
import type { Shape } from './arrange';
import { drawText, fitText } from './lettering';
import { INK, PAPER } from './look-colors';

/** One garment of an outfit, as the wardrobe knows it. */
export interface LookGarment {
  slot: Slot;
  name?: string;
  brand?: string;
  /** The version of the photo the app shows, normally a cut-out. */
  photo?: Buffer;
  /** Fetches the photo as it was taken, for when the cut-out is no good. */
  original?: () => Promise<Buffer | undefined>;
}

export interface Piece extends Shape {
  image: Buffer;
  /** `photo` still has its background, `tag` has no picture at all. */
  kind: 'cutout' | 'photo' | 'tag';
  color: string;
  caption: string;
}

/** Below this share of the picture, a cut-out has lost the garment. */
const MIN_COVER = 0.015;
/** A cut-out that fills its frame this well is an ordinary photo. */
const FULL_COVER = 0.985;
/** Clothes fill at least this much of the box around them, unless in tatters. */
const MIN_CLOTHES_FILL = 0.42;
const CLOTHES = new Set<Slot>(['top', 'bottom', 'dress', 'outerwear']);
const NEUTRAL = '#8c9a90';

type Picture = Pick<Piece, 'image' | 'kind' | 'aspect'> & {
  /** Share of the picture that is garment rather than nothing. */
  fill: number;
};

export async function preparePiece(garment: LookGarment): Promise<Piece> {
  const caption = [garment.name, garment.brand]
    .map((text) => text?.trim())
    .filter(Boolean)
    .join(', ');
  const picture = await choosePicture(garment);
  if (picture) {
    const { image, kind, aspect } = picture;
    const { colors } = await readPhotoColors(image);
    return {
      image,
      kind,
      aspect,
      slot: garment.slot,
      solid: kind === 'photo',
      color: colors[0].hex,
      caption,
    };
  }
  return {
    ...(await drawTag(garment.name?.trim() || garment.brand?.trim() || '')),
    slot: garment.slot,
    kind: 'tag',
    solid: false,
    color: NEUTRAL,
    caption,
  };
}

/** The photo to use: the original if the cut-out lost much of the garment. */
async function choosePicture(garment: LookGarment): Promise<Picture | null> {
  const read = (photo?: Buffer) =>
    // An unreadable photo counts as a missing one.
    photo ? readPicture(photo).catch(() => null) : null;
  const shown = await read(garment.photo);
  const tattered =
    CLOTHES.has(garment.slot) && !!shown && shown.fill < MIN_CLOTHES_FILL;
  if (shown && !tattered) return shown;
  return (await read(await garment.original?.())) ?? shown;
}

/** Null if the cut-out has next to nothing left on it. */
async function readPicture(photo: Buffer): Promise<Picture | null> {
  const { data, info } = await sharp(photo)
    .autoOrient()
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const box = findOpaqueBox(data, width, height);
  if (box.cover < MIN_COVER) return null;
  const raw = { raw: { width, height, channels: 4 as const } };
  if (box.cover > FULL_COVER) {
    // Extreme shapes are cropped, so one photo can't take over the page.
    const aspect = Math.min(Math.max(width / height, 0.7), 1.25);
    const crop = {
      width: Math.round(Math.min(width, height * aspect)),
      height: Math.round(Math.min(height, width / aspect)),
    };
    return {
      image: await sharp(data, raw)
        .resize({ ...crop, fit: 'cover' })
        .png({ compressionLevel: 1 })
        .toBuffer(),
      kind: 'photo',
      aspect,
      fill: 1,
    };
  }
  return {
    image: await sharp(data, raw)
      .extract(box)
      .png({ compressionLevel: 1 })
      .toBuffer(),
    kind: 'cutout',
    aspect: box.width / box.height,
    fill: (box.cover * width * height) / (box.width * box.height),
  };
}

/** The part of a picture that can be seen, ignoring rows with only specks. */
function findOpaqueBox(data: Buffer, width: number, height: number) {
  const rows = new Uint32Array(height);
  const columns = new Uint32Array(width);
  let opaque = 0;
  for (let y = 0, i = 3; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (data[i] < 40) continue;
      rows[y]++;
      columns[x]++;
      opaque++;
    }
  }
  const range = (counts: Uint32Array) => {
    const first = counts.findIndex((count) => count > 2);
    const last = counts.findLastIndex((count) => count > 2);
    return [Math.max(first, 0), Math.max(last - first + 1, 1)];
  };
  const [top, boxHeight] = range(rows);
  const [left, boxWidth] = range(columns);
  return {
    left,
    top,
    width: boxWidth,
    height: boxHeight,
    cover: opaque / (width * height),
  };
}

/** A swing tag with the garment's name, for one that was never photographed. */
async function drawTag(name: string) {
  const width = 420;
  const height = 560;
  const fitted = fitText(name, 'display', {
    width: width - 90,
    maxLines: 4,
    maxSize: 96,
    minSize: 44,
  });
  const lineHeight = fitted.size * 0.95;
  const firstLine =
    340 - ((fitted.lines.length - 1) * lineHeight) / 2 + fitted.size * 0.3;
  const lines = fitted.lines.map((line, i) =>
    drawText(line, width / 2, firstLine + i * lineHeight, {
      face: 'display',
      size: fitted.size,
      fill: INK,
      anchor: 'middle',
    }),
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <path fill-rule="evenodd" fill="${PAPER}" d="M90 0H330L420 90V560H0V90ZM210 62a26 26 0 1 0 .1 0Z"/>
    <circle cx="210" cy="88" r="33" fill="none" stroke="${INK}" stroke-width="7"/>
    ${lines.join('')}
  </svg>`;
  return {
    image: await sharp(Buffer.from(svg))
      .png({ compressionLevel: 1 })
      .toBuffer(),
    aspect: width / height,
  };
}
