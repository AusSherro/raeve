import sharp from 'sharp';
import { GarmentColor } from './garment-color.enum';

export interface PhotoColor {
  hex: string;
  /** Fraction of the garment showing this colour, from 0 to 1. */
  share: number;
}

export interface PhotoColors {
  /** Largest first. */
  colors: PhotoColor[];
  main: GarmentColor;
  /** False when the photo still has its background, so colours are a guess. */
  cutout: boolean;
}

export interface Oklch {
  /** Lightness, 0 to 1. */
  l: number;
  /** Chroma: 0 is grey, about 0.3 is as vivid as a screen gets. */
  c: number;
  /** Hue in degrees. */
  h: number;
}

const SAMPLE_SIZE = 72;
const OPAQUE = 200;
/** Ignore specks such as buttons, labels and shadows. */
const MIN_SHARE = 0.08;
const NEUTRALS = new Set<GarmentColor>([
  GarmentColor.BLACK,
  GarmentColor.WHITE,
  GarmentColor.GREY,
  GarmentColor.BEIGE,
  GarmentColor.BROWN,
]);

/** Convert `#rrggbb` to OKLCH, where equal distances look equally different. */
export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, bb),
    h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360,
  };
}

/** Name a colour using the wardrobe's own colour list. */
export function toGarmentColor(hex: string): GarmentColor {
  const { l, c, h } = hexToOklch(hex);

  if (l < 0.25 && c < 0.05) return GarmentColor.BLACK;
  if (c >= 0.015 && c < 0.08 && h >= 45 && h < 112 && l > 0.72) {
    return GarmentColor.BEIGE;
  }
  if (c < 0.03) {
    if (l < 0.32) return GarmentColor.BLACK;
    return l > 0.9 ? GarmentColor.WHITE : GarmentColor.GREY;
  }
  return nameByHue(l, c, h);
}

function nameByHue(l: number, c: number, h: number): GarmentColor {
  if (h >= 335 || h < 5) {
    if (l > 0.5) return GarmentColor.PINK;
    return h >= 350 || h < 5 ? GarmentColor.RED : GarmentColor.PURPLE;
  }
  if (h < 40) {
    if (l > 0.72) return GarmentColor.PINK;
    return c < 0.08 ? GarmentColor.BROWN : GarmentColor.RED;
  }
  if (h < 75) {
    return l < 0.6 || c < 0.1 ? GarmentColor.BROWN : GarmentColor.ORANGE;
  }
  if (h < 115) {
    if (l >= 0.62 && c >= 0.08) return GarmentColor.YELLOW;
    return h < 98 ? GarmentColor.BROWN : GarmentColor.GREEN;
  }
  if (h < 190) return GarmentColor.GREEN;
  if (h < 285) return GarmentColor.BLUE;
  return l > 0.75 && h > 320 ? GarmentColor.PINK : GarmentColor.PURPLE;
}

/**
 * Read a garment's colours from its photo, on this machine. Transparent pixels
 * are skipped. A photo without a cut-out is read from its centre only.
 * Rejects when the image can't be decoded.
 */
export async function readPhotoColors(image: Buffer): Promise<PhotoColors> {
  const { data, info } = await sharp(image)
    .autoOrient()
    .resize(SAMPLE_SIZE, SAMPLE_SIZE, { fit: 'inside' })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;

  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 32) transparent++;
  const cutout = transparent / (width * height) > 0.05;

  const groups = new Map<
    GarmentColor,
    { count: number; sum: [number, number, number] }
  >();
  let total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < OPAQUE) continue;
      if (!cutout && !isCentral(x, y, width, height)) continue;
      const rgb: [number, number, number] = [data[i], data[i + 1], data[i + 2]];
      const name = toGarmentColor(toHex(rgb));
      const group = groups.get(name) ?? { count: 0, sum: [0, 0, 0] };
      group.count++;
      rgb.forEach((value, channel) => (group.sum[channel] += value));
      groups.set(name, group);
      total++;
    }
  }
  if (total === 0) throw new Error('The photo has no visible garment');

  const ranked = [...groups.entries()]
    .map(([name, { count, sum }]) => ({
      name,
      hex: toHex(sum.map((value) => value / count)),
      share: count / total,
    }))
    .sort((a, b) => b.share - a.share);
  const visible = ranked.filter(
    ({ share }, index) => index === 0 || share >= MIN_SHARE,
  );
  const vivid = visible.filter(({ name }) => !NEUTRALS.has(name));

  return {
    colors: visible.map(({ hex, share }) => ({ hex, share })),
    main: vivid.length >= 3 ? GarmentColor.PATTERN : ranked[0].name,
    cutout,
  };
}

function isCentral(x: number, y: number, width: number, height: number) {
  return (
    x >= width / 4 &&
    x < (width * 3) / 4 &&
    y >= height / 4 &&
    y < (height * 3) / 4
  );
}

function toHex(rgb: number[]): string {
  return `#${rgb
    .map((value) => Math.round(value).toString(16).padStart(2, '0'))
    .join('')}`;
}
