import sharp from 'sharp';
import type { Box, Size } from './arrange';
import { oklchToHex } from './look-colors';

/** Portrait 4:5, the tallest shape every photo app shows without cropping. */
export const PAGE: Size = { width: 1620, height: 2025 };

export type Texture = 'linen' | 'plaster' | 'paper';

/** Textures and light are the same on every page, so they are made once. */
const made = new Map<string, Promise<Buffer>>();
const once = (name: string, make: () => Promise<Buffer>) => {
  let result = made.get(name);
  if (!result) {
    result = make();
    made.set(name, result);
  }
  return result;
};

export function svgLayer(content: string): sharp.OverlayOptions {
  const { width, height } = PAGE;
  return {
    input: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`,
    ),
    left: 0,
    top: 0,
  };
}

/** The same numbers every time, so a page doesn't change between visits. */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Random greys, stretched over the page into spots of the given size. */
async function noise(seed: number, spot: Size): Promise<Buffer> {
  const width = Math.ceil(PAGE.width / spot.width);
  const height = Math.ceil(PAGE.height / spot.height);
  const random = randomFrom(seed);
  const data = Buffer.alloc(width * height);
  for (let i = 0; i < data.length; i++) data[i] = random() * 256;
  return sharp(data, { raw: { width, height, channels: 1 } })
    .resize({ ...PAGE, fit: 'fill', kernel: 'cubic' })
    .toColourspace('b-w')
    .raw()
    .toBuffer();
}

const GRAIN: Record<Texture, { spot: Size; strength: number }[]> = {
  // Threads running both ways, uneven the way linen is
  linen: [
    { spot: { width: 70, height: 3 }, strength: 0.1 },
    { spot: { width: 3, height: 70 }, strength: 0.1 },
    { spot: { width: 3, height: 3 }, strength: 0.07 },
    { spot: { width: 420, height: 420 }, strength: 0.05 },
  ],
  plaster: [
    { spot: { width: 260, height: 200 }, strength: 0.06 },
    { spot: { width: 46, height: 30 }, strength: 0.035 },
    { spot: { width: 9, height: 6 }, strength: 0.03 },
    { spot: { width: 1, height: 1 }, strength: 0.03 },
  ],
  paper: [
    { spot: { width: 180, height: 180 }, strength: 0.035 },
    { spot: { width: 14, height: 5 }, strength: 0.035 },
    { spot: { width: 1, height: 1 }, strength: 0.045 },
  ],
};

/** A surface to multiply whatever is under it with. */
export async function texture(kind: Texture): Promise<sharp.OverlayOptions> {
  const input = await once(kind, async () => {
    const layers = await Promise.all(
      GRAIN[kind].map(({ spot }, i) => noise(i + 1, spot)),
    );
    const result = Buffer.alloc(PAGE.width * PAGE.height);
    const strengths = GRAIN[kind].map(({ strength }) => strength);
    for (let i = 0; i < result.length; i++) {
      let value = 243;
      for (let k = 0; k < layers.length; k++) {
        value += (layers[k][i] - 128) * 2 * strengths[k];
      }
      result[i] = Math.min(Math.max(value, 0), 255);
    }
    return greyPng(result);
  });
  return { input, left: 0, top: 0, blend: 'multiply' };
}

const greyPng = (data: Buffer) =>
  sharp(data, { raw: { ...PAGE, channels: 1 } })
    .toColourspace('srgb')
    .png({ compressionLevel: 1 })
    .toBuffer();

/** Drawn small, because light and shade have no sharp edges. */
const LIGHT_SCALE = 3;

/** One leaf, pointing right from where it is attached. */
const leaf = (x: number, y: number, angle: number, length: number) =>
  `<path transform="translate(${x} ${y}) rotate(${angle})" d="M0 0C${length * 0.3} ${-length * 0.24} ${length * 0.7} ${-length * 0.2} ${length} 0C${length * 0.7} ${length * 0.16} ${length * 0.3} ${length * 0.2} 0 0Z"/>`;

function branch(
  start: [number, number],
  angle: number,
  length: number,
  size: number,
  seed: number,
): string {
  const random = randomFrom(seed);
  let [x, y] = start;
  let turn = angle;
  let result = '';
  const steps = 11;
  for (let i = 0; i < steps; i++) {
    const radians = (turn * Math.PI) / 180;
    const nextX = x + (Math.cos(radians) * length) / steps;
    const nextY = y + (Math.sin(radians) * length) / steps;
    result += `<path d="M${x} ${y}L${nextX} ${nextY}" stroke="#000" stroke-width="7"/>`;
    const reach = size * (0.75 + random() * 0.4) * (1 - (i / steps) * 0.35);
    result += leaf(nextX, nextY, turn - 38 - random() * 26, reach);
    result += leaf(nextX, nextY, turn + 34 + random() * 28, reach);
    [x, y] = [nextX, nextY];
    turn += 3 + random() * 5;
  }
  return result + leaf(x, y, turn, size * 0.8);
}

/** Over how many pixels the shade fades out towards the lettering. */
const FADE = 260;
/** How much of the shade is left behind the lettering. */
const SHADE_LEFT = 0.22;

/**
 * Sun through a window with a plant outside, to multiply the page with. The
 * shade thins out over the lettering, which would be hard to read in it.
 */
export async function windowLight(
  lettering?: Pick<Box, 'y' | 'height'>,
): Promise<sharp.OverlayOptions> {
  const small = {
    width: PAGE.width / LIGHT_SCALE,
    height: PAGE.height / LIGHT_SCALE,
  };
  const sun = await once('window', () => sunThroughWindow(small));
  const data = Buffer.alloc(sun.length * 3);
  for (let i = 0; i < sun.length; i++) {
    const y = Math.floor(i / small.width) * LIGHT_SCALE;
    const away = lettering
      ? Math.max(lettering.y - y, y - lettering.y - lettering.height, 0)
      : FADE;
    const near = Math.max(1 - away / FADE, 0);
    const kept = 1 - (1 - SHADE_LEFT) * near * near * (3 - 2 * near);
    const light = 1 - (1 - sun[i] / 255) * kept;
    // Shade is a little blue and sunlight a little yellow.
    data[i * 3] = 160 + 95 * light;
    data[i * 3 + 1] = 162 + 90 * light;
    data[i * 3 + 2] = 178 + 62 * light;
  }
  const input = await sharp(data, { raw: { ...small, channels: 3 } })
    .resize({ ...PAGE, fit: 'fill', kernel: 'cubic' })
    .png({ compressionLevel: 1 })
    .toBuffer();
  return { input, left: 0, top: 0, blend: 'multiply' };
}

/** How much sun reaches each spot, from 0 to 255. */
async function sunThroughWindow(small: Size): Promise<Buffer> {
  const { width, height } = PAGE;
  let panes = '';
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 2; column++) {
      panes += `<rect x="${column * 640}" y="${row * 760}" width="585" height="700"/>`;
    }
  }
  const draw = (content: string, blur: number, background: string) =>
    sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${small.width}" height="${small.height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${background}"/>${content}</svg>`,
      ),
    )
      .removeAlpha()
      .blur(blur)
      .toColourspace('b-w')
      .raw()
      .toBuffer();
  const [glass, near, far] = await Promise.all([
    draw(
      `<g fill="#fff" transform="translate(330 -240) skewX(-9) rotate(11)">${panes}</g>`,
      5,
      '#000',
    ),
    draw(branch([1720, 60], 152, 1150, 250, 3), 3.4, '#fff'),
    draw(
      branch([1700, 900], 170, 900, 300, 8) +
        branch([-80, 1500], -28, 760, 260, 5),
      8,
      '#fff',
    ),
  ]);
  const sun = Buffer.alloc(glass.length);
  for (let i = 0; i < glass.length; i++) {
    const leaves = (near[i] / 255) * (0.35 + (0.65 * far[i]) / 255);
    sun[i] = glass[i] * (0.12 + 0.88 * leaves);
  }
  return sun;
}

/** Fine grain over a finished page, which also keeps gradients smooth. */
export async function filmGrain(
  strength = 0.05,
): Promise<sharp.OverlayOptions> {
  const input = await once(`grain ${strength}`, async () => {
    const grain = await noise(9, { width: 1, height: 1 });
    for (let i = 0; i < grain.length; i++) {
      grain[i] = 128 + (grain[i] - 128) * strength * 2;
    }
    return greyPng(grain);
  });
  return { input, left: 0, top: 0, blend: 'soft-light' };
}

/** A gradient from one tone to another, as an SVG fill. */
export const tone = (l: number, c: number, h: number) =>
  oklchToHex({ l, c, h });
