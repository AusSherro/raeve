import sharp from 'sharp';
import type { Placed, Size } from './arrange';

export interface Shadow {
  /** Blur, distance and strength of the soft shadow under a piece. */
  blur: number;
  offset: number;
  opacity: number;
  /** How far to the right it falls, as a share of `offset`. */
  slant?: number;
  /** One solid shape instead of a soft shadow, in this colour. */
  solid?: string;
}

/** Uncompressed RGBA pixels and where their top left corner goes. */
interface Layer {
  data: Buffer;
  width: number;
  height: number;
  left: number;
  top: number;
}

const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const SHADOW_COLOR = [22, 18, 20];
/** Shadows are blurry anyway, so they are made at a quarter of the size. */
const SHADOW_SCALE = 4;

const rawOptions = ({ width, height }: Size, channels: 1 | 4 = 4) => ({
  raw: { width, height, channels },
});

/** The layers for one piece: its shadows, an outline if wanted, and itself. */
export async function paintPiece(
  image: Buffer,
  placed: Placed,
  page: Size,
  options: { shadow: Shadow; outline?: number },
): Promise<{ overlays: sharp.OverlayOptions[]; piece: Layer }> {
  const width = Math.max(1, Math.round(placed.width));
  const height = Math.max(1, Math.round(placed.height));
  const margin = options.outline ? options.outline * 2 : 0;
  const resized = await sharp(image)
    .resize(width, height, { fit: 'fill' })
    .extend({
      top: margin,
      bottom: margin,
      left: margin,
      right: margin,
      background: CLEAR,
    })
    .png({ compressionLevel: 0 })
    .toBuffer();
  const { data, info } = await sharp(resized)
    .rotate(placed.angle, { background: CLEAR })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const piece: Layer = {
    data,
    width: info.width,
    height: info.height,
    left: Math.round(placed.x - info.width / 2),
    top: Math.round(placed.y - info.height / 2),
  };
  const backing = options.outline
    ? await outline(piece, options.outline)
    : undefined;
  const { shadow } = options;
  const caster = backing ?? piece;
  const layers = [
    ...(shadow.solid
      ? [await offsetShape(caster, shadow)]
      : await softShadows(caster, shadow)),
    ...(backing ? [backing] : []),
    piece,
  ];
  const overlays = await Promise.all(
    layers.map((layer) => toOverlay(layer, page)),
  );
  return { overlays: overlays.filter((overlay) => overlay !== null), piece };
}

/** A wide shadow, and a tight one to show the piece touches the ground. */
function softShadows(caster: Layer, shadow: Shadow): Promise<Layer[]> {
  const { blur, offset, opacity } = shadow;
  return Promise.all([
    castShadow(caster, shadow),
    castShadow(caster, {
      ...shadow,
      blur: blur / 5,
      offset: offset / 5,
      opacity: opacity * 1.1,
    }),
  ]);
}

/** The shape of a piece in one colour, moved to the side. */
async function offsetShape(
  piece: Layer,
  { offset, slant = 1, solid = '#000000' }: Shadow,
): Promise<Layer> {
  const color = [1, 3, 5].map((i) => parseInt(solid.slice(i, i + 2), 16));
  const alpha = await alphaOf(piece);
  return {
    ...piece,
    data: tint(alpha, color),
    left: piece.left + Math.round(offset * slant),
    top: piece.top + offset,
  };
}

const alphaOf = (piece: Layer) =>
  sharp(piece.data, rawOptions(piece))
    .extractChannel(3)
    .toColourspace('b-w')
    .raw()
    .toBuffer();

/** A solid colour in the shape of an alpha channel. */
function tint(alpha: Buffer, [r, g, b]: number[], opacity = 1): Buffer {
  const data = Buffer.allocUnsafe(alpha.length * 4);
  for (let i = 0; i < alpha.length; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = Math.round(alpha[i] * opacity);
  }
  return data;
}

async function castShadow(
  piece: Layer,
  { blur, offset, opacity, slant = 0.45 }: Shadow,
): Promise<Layer> {
  const { width, height, left, top } = piece;
  const pad = Math.ceil((blur * 3) / SHADOW_SCALE);
  const alpha = await alphaOf(piece);
  const small = {
    width: Math.ceil(width / SHADOW_SCALE),
    height: Math.ceil(height / SHADOW_SCALE),
  };
  const shrunk = await sharp(alpha, rawOptions({ width, height }, 1))
    .resize({ ...small, fit: 'fill' })
    .extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: { r: 0, g: 0, b: 0 },
    })
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  const padded = {
    width: small.width + pad * 2,
    height: small.height + pad * 2,
  };
  const full = {
    width: padded.width * SHADOW_SCALE,
    height: padded.height * SHADOW_SCALE,
  };
  const blurred = await sharp(shrunk, rawOptions(padded, 1))
    .blur(Math.max(blur / SHADOW_SCALE, 0.5))
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  const enlarged = await sharp(blurred, rawOptions(padded, 1))
    .resize({ ...full, fit: 'fill', kernel: 'cubic' })
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  return {
    data: tint(enlarged, SHADOW_COLOR, opacity),
    ...full,
    left: left - pad * SHADOW_SCALE + Math.round(offset * slant),
    top: top - pad * SHADOW_SCALE + Math.round(offset),
  };
}

/** The paper left around a sticker: the same shape, grown outwards. */
async function outline(piece: Layer, size: number): Promise<Layer> {
  const { width, height } = piece;
  const alpha = await alphaOf(piece);
  const grown = await sharp(alpha, rawOptions({ width, height }, 1))
    .blur(size / 1.6)
    .linear(14, -255 * 0.75)
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  return { ...piece, data: tint(grown, [252, 253, 249]) };
}

/** Cut off whatever hangs over the edge of the page. */
async function toOverlay(
  layer: Layer,
  page: Size,
): Promise<sharp.OverlayOptions | null> {
  const left = Math.max(layer.left, 0);
  const top = Math.max(layer.top, 0);
  const width = Math.min(layer.left + layer.width, page.width) - left;
  const height = Math.min(layer.top + layer.height, page.height) - top;
  if (width <= 0 || height <= 0) return null;
  const inside = width === layer.width && height === layer.height;
  const input = inside
    ? layer.data
    : await sharp(layer.data, rawOptions(layer))
        .extract({
          left: left - layer.left,
          top: top - layer.top,
          width,
          height,
        })
        .raw()
        .toBuffer();
  return { input, ...rawOptions({ width, height }), left, top };
}
