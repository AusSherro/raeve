import sharp from 'sharp';

/**
 * Makes a garment cut-out look tidied up, without any AI: stray bits of
 * background go, a crooked garment is straightened, soft creases and shadows
 * are eased out, and greyish whites are brightened. Prints, seams and the
 * garment's colour are left alone.
 *
 * Runs on the server for every photo, so it must stay quick on an old laptop:
 * everything here is linear in the number of pixels.
 */

/** How much of a crease's shading is removed. 1 would look airbrushed. */
const CREASE_STRENGTH = 0.75;
/** Brightness steps below this (0..1) count as creases, above it as print. */
const CREASE_DEPTH = 0.13;
/** The same limit for colour, which creases barely change but prints do. */
const PRINT_COLOR = 0.035;
const BLOCK = 4;
const MAX_TILT = 20;
const MARGIN = 0.03;
/** Cut-outs fainter than this are background. */
const FADED_ALPHA = 60;
/** With less of the photo left than this, the cut-out missed the garment. */
const SMALLEST_SHARE = 0.03;
/** Longest side of the result. */
const OUTPUT_SIZE = 1080;
/** How much of the light falling from one side is evened out. */
const LIGHT_STRENGTH = 0.7;
/** The most it changes brightness; a stronger slope is part of the design. */
const LIGHT_LIMIT = 0.15;

interface Raw {
  data: Buffer;
  width: number;
  height: number;
}

/**
 * Returns a transparent webp, or null when the image has no background removed
 * or almost nothing of it is left. `original` is the photo the cut-out was made
 * from, used to repair faded patches. `chosen` means that the garment was picked
 * out on purpose, so it may be small in the photo.
 */
export async function freshenCutout(
  image: Buffer,
  original?: Buffer,
  chosen = false,
): Promise<Buffer | null> {
  const whole = await readRaw(sharp(image).ensureAlpha());
  if (visibleShare(whole) > 0.99) return null;
  await restoreColors(whole, original);
  if (!chosen && visibleShare(whole) < SMALLEST_SHARE) return null;
  const cutout = await closeUp(whole);
  if (!cutout) return null;
  solidify(cutout);
  removeSpecks(cutout);

  const tilt = findTilt(cutout);
  const upright = tilt
    ? await readRaw(
        fromRaw(cutout).rotate(tilt, {
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        }),
      )
    : cutout;

  evenLight(upright);
  smoothCreases(upright);
  brightenWhites(upright);

  const box = visibleBox(upright);
  if (!box) return null;
  const margin = Math.round(Math.max(box.width, box.height) * MARGIN);
  return fromRaw(upright)
    .extract(box)
    .extend({
      top: margin,
      bottom: margin,
      left: margin,
      right: margin,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp({ quality: 92, alphaQuality: 100 })
    .toBuffer();
}

async function readRaw(image: sharp.Sharp): Promise<Raw> {
  const { data, info } = await image
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function fromRaw({ data, width, height }: Raw): sharp.Sharp {
  return sharp(data, { raw: { width, height, channels: 4 } });
}

/** Zoom in on what is visible, so a garment far away keeps its detail. */
async function closeUp(cutout: Raw): Promise<Raw | null> {
  const box = visibleBox(cutout);
  if (!box) return null;
  // Room around it, except where the garment runs off the photo.
  const room = Math.ceil(Math.max(box.width, box.height) * 0.02) + 2;
  const left = Math.max(0, box.left - room);
  const top = Math.max(0, box.top - room);
  return readRaw(
    fromRaw(cutout)
      .extract({
        left,
        top,
        width: Math.min(cutout.width, box.left + box.width + room) - left,
        height: Math.min(cutout.height, box.top + box.height + room) - top,
      })
      .resize(OUTPUT_SIZE, OUTPUT_SIZE, {
        fit: 'inside',
        withoutEnlargement: true,
      }),
  );
}

/** Faded patches also lose colour, so take it from the photo when it lines up. */
async function restoreColors(cutout: Raw, original?: Buffer): Promise<void> {
  if (!original) return;
  const { width, height } = await sharp(original).metadata();
  if (Math.abs(width / height - cutout.width / cutout.height) > 0.01) return;
  const photo = await readRaw(
    sharp(original)
      .ensureAlpha()
      .resize(cutout.width, cutout.height, { fit: 'fill' }),
  );
  for (let p = 0; p < cutout.data.length; p += 4) {
    photo.data.copy(cutout.data, p, p, p + 3);
  }
}

/** How much of the image isn't transparent, from 0 to 1. */
function visibleShare({ data }: Raw): number {
  let visible = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] >= 24) visible++;
  return visible / (data.length / 4);
}

/**
 * Clothes aren't see-through, but cut-outs often come back with faded patches
 * in the middle and a faint halo outside. Fill the first, drop the second, and
 * keep the soft edge in between.
 */
function solidify({ data, width, height }: Raw): void {
  const present = new Float32Array(width * height);
  for (let i = 0; i < present.length; i++) {
    present[i] = data[i * 4 + 3] >= FADED_ALPHA ? 1 : 0;
  }
  const radius = 3;
  const around = boxSum(present, width, height, radius);
  const full = (2 * radius + 1) ** 2;
  for (let i = 0; i < present.length; i++) {
    const p = i * 4 + 3;
    data[p] =
      around[i] >= full - 0.5
        ? 255
        : Math.max(0, Math.min(255, ((data[p] - 80) * 255) / 130));
  }
}

/** Clear pieces that are tiny beside the garment. A pair of shoes stays. */
function removeSpecks({ data, width, height }: Raw): void {
  const labels = new Int32Array(width * height);
  const sizes = [0];
  const stack: number[] = [];
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] || !data[start * 4 + 3]) continue;
    const label = sizes.length;
    let size = 0;
    labels[start] = label;
    stack.push(start);
    while (stack.length) {
      const at = stack.pop()!;
      const x = at % width;
      size++;
      const visit = (next: number) => {
        if (labels[next] || !data[next * 4 + 3]) return;
        labels[next] = label;
        stack.push(next);
      };
      if (x > 0) visit(at - 1);
      if (x < width - 1) visit(at + 1);
      if (at >= width) visit(at - width);
      if (at < width * (height - 1)) visit(at + width);
    }
    sizes.push(size);
  }
  const smallest = sizes.reduce((a, b) => Math.max(a, b), 0) * 0.04;
  for (let i = 0; i < labels.length; i++) {
    if (sizes[labels[i]] < smallest) data[i * 4 + 3] = 0;
  }
}

/**
 * Degrees to turn the garment so its left and right mirror each other. Zero
 * for shapes that aren't symmetrical, such as a shoe seen from the side.
 */
export function findTilt({ data, width, height }: Raw): number {
  const step = Math.max(1, Math.round(Math.max(width, height) / 200));
  const points: [number, number][] = [];
  let sumX = 0;
  let sumY = 0;
  let edgePoints = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (data[(y * width + x) * 4 + 3] < 128) continue;
      if (!x || !y || x + step >= width || y + step >= height) edgePoints++;
      points.push([x / step, y / step]);
      sumX += x / step;
      sumY += y / step;
    }
  }
  // A garment running off the photo has a straight side that isn't its own.
  const cropped = edgePoints > Math.max(width, height) / step / 8;
  if (points.length < 200 || cropped) return 0;
  const centerX = sumX / points.length;
  const centerY = sumY / points.length;

  const size = 600;
  const mirrorScore = (degrees: number): number => {
    const cos = Math.cos((degrees * Math.PI) / 180);
    const sin = Math.sin((degrees * Math.PI) / 180);
    const filled = new Uint8Array(size * size);
    const turned = points.map(([x, y]) => {
      const dx = x - centerX;
      const dy = y - centerY;
      const tx = Math.round(dx * cos - dy * sin);
      const ty = Math.round(dx * sin + dy * cos) + size / 2;
      filled[ty * size + tx + size / 2] = 1;
      return [tx, ty];
    });
    let best = 0;
    // The middle of a garment is not quite its centre of mass.
    for (let shift = -8; shift <= 8; shift++) {
      let matches = 0;
      for (const [x, y] of turned) {
        matches += filled[y * size + shift - x + size / 2];
      }
      best = Math.max(best, matches / points.length);
    }
    return best;
  };

  const upright = mirrorScore(0);
  let best = { degrees: 0, score: upright };
  for (let degrees = -MAX_TILT; degrees <= MAX_TILT; degrees++) {
    const score = mirrorScore(degrees);
    if (score > best.score) best = { degrees, score };
  }
  const worthIt = best.score > 0.86 && best.score - upright > 0.02;
  return worthIt && Math.abs(best.degrees) < MAX_TILT ? best.degrees : 0;
}

/**
 * Take out light that falls from one side, as from a window. That is a steady
 * slope in brightness across cloth of one colour; anything that a slope doesn't
 * explain, such as a print or a dark hem, means the photo is left alone.
 */
function evenLight({ data, width, height }: Raw): void {
  const size = Math.max(width, height);
  const step = Math.max(1, Math.round(size / 200));
  const points: [number, number, number][] = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const p = (y * width + x) * 4;
      if (data[p + 3] < 200) continue;
      points.push([x / size, y / size, Math.log(brightness(data, p) + 0.02)]);
    }
  }
  if (points.length < 200) return;
  const mean = [0, 1, 2].map(
    (axis) => points.reduce((sum, at) => sum + at[axis], 0) / points.length,
  );
  const spread = (a: number, b: number) =>
    points.reduce((sum, at) => sum + (at[a] - mean[a]) * (at[b] - mean[b]), 0) /
    points.length;
  const [xx, yy, xy, xl, yl] = [
    spread(0, 0),
    spread(1, 1),
    spread(0, 1),
    spread(0, 2),
    spread(1, 2),
  ];
  const scale = xx * yy - xy * xy;
  if (scale < 1e-6) return;
  const across = (xl * yy - yl * xy) / scale;
  const down = (yl * xx - xl * xy) / scale;
  const explained = across * xl + down * yl;
  const rest = Math.max(0, spread(2, 2) - explained);
  const steepest = Math.hypot(across * Math.sqrt(xx), down * Math.sqrt(yy));
  if (steepest > LIGHT_LIMIT) return;
  const strength = (LIGHT_STRENGTH * explained) / (explained + rest + 1e-6);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (!data[p + 3]) continue;
      const slope = across * (x / size - mean[0]) + down * (y / size - mean[1]);
      const gain = Math.exp(
        -Math.max(-LIGHT_LIMIT, Math.min(LIGHT_LIMIT, strength * slope)),
      );
      for (let c = 0; c < 3; c++) {
        data[p + c] = Math.min(255, Math.round(data[p + c] * gain));
      }
    }
  }
}

/**
 * Ease out creases: brightness that varies over a few to a few dozen pixels.
 * Finer detail is weave and stitching, and a strong change in brightness or
 * any change in colour is part of the design, so both are kept.
 *
 * This is a guided filter whose statistics are gathered on a grid of BLOCK
 * pixel squares, which costs a fraction of doing it for every pixel.
 */
function smoothCreases({ data, width, height }: Raw): void {
  const columns = Math.ceil(width / BLOCK);
  const rows = Math.ceil(height / BLOCK);
  const grid = () => new Float32Array(columns * rows);
  const [covered, light, lightSquare, red, redSquare, blue, blueSquare] =
    Array.from({ length: 7 }, grid);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / BLOCK) * columns;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (data[p + 3] < 200) continue;
      const at = row + Math.floor(x / BLOCK);
      const l = brightness(data, p);
      // Relative to brightness, so a shadow doesn't count as another colour.
      const r = (data[p] / 255 - l) / (l + 0.15);
      const b = (data[p + 2] / 255 - l) / (l + 0.15);
      covered[at]++;
      light[at] += l;
      lightSquare[at] += l * l;
      red[at] += r;
      redSquare[at] += r * r;
      blue[at] += b;
      blueSquare[at] += b * b;
    }
  }

  const size = Math.max(width, height);
  const radius = Math.max(2, Math.round((size * 0.035) / BLOCK));
  const total = (values: Float32Array) => boxSum(values, columns, rows, radius);
  const count = total(covered);
  const mean = (values: Float32Array) =>
    total(values).map((sum, i) => (count[i] ? sum / count[i] : 0));
  const spread = (values: Float32Array, squares: Float32Array) => {
    const middle = mean(values);
    return mean(squares).map((v, i) => Math.max(0, v - middle[i] ** 2));
  };

  const lightMean = mean(light);
  const lightSpread = spread(light, lightSquare);
  const redSpread = spread(red, redSquare);
  const blueSpread = spread(blue, blueSquare);
  // `keep` is near 1 where the design varies and near 0 on plain cloth.
  const keep = grid();
  const base = grid();
  for (let i = 0; i < keep.length; i++) {
    const color = redSpread[i] + blueSpread[i];
    const plain =
      (CREASE_DEPTH ** 2 / (lightSpread[i] + CREASE_DEPTH ** 2)) *
      (PRINT_COLOR ** 2 / (color + PRINT_COLOR ** 2));
    keep[i] = (1 - plain) * covered[i];
    base[i] = lightMean[i] * plain * covered[i];
  }
  const keepMean = mean(keep);
  const baseMean = mean(base);

  const soft = softBrightness({ data, width, height }, size);
  const sample = gridSampler(columns, rows);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const p = i * 4;
      if (!data[p + 3]) continue;
      const at = sample(x, y);
      const smooth = at(keepMean) * soft[i] + at(baseMean);
      const l = brightness(data, p) + 0.02;
      const change = (smooth - soft[i]) * CREASE_STRENGTH;
      const ratio = Math.min(1.8, Math.max(0.55, (l + change) / l));
      for (let c = 0; c < 3; c++) {
        data[p + c] = Math.min(255, Math.round(data[p + c] * ratio));
      }
    }
  }
}

function brightness(data: Buffer, p: number): number {
  return (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
}

/** Brightness with the weave averaged out, counting only the garment. */
function softBrightness(
  { data, width, height }: Raw,
  size: number,
): Float32Array {
  const radius = Math.max(1, Math.round(size * 0.003));
  const weight = new Float32Array(width * height);
  const light = new Float32Array(width * height);
  for (let i = 0; i < weight.length; i++) {
    if (data[i * 4 + 3] < 200) continue;
    weight[i] = 1;
    light[i] = brightness(data, i * 4);
  }
  const covered = boxSum(weight, width, height, radius);
  const soft = boxSum(light, width, height, radius);
  for (let i = 0; i < soft.length; i++) {
    soft[i] = covered[i] > 0.5 ? soft[i] / covered[i] : brightness(data, i * 4);
  }
  return soft;
}

/** Reads a grid of BLOCK pixel squares at any pixel, blending neighbours. */
function gridSampler(columns: number, rows: number) {
  let left = 0;
  let right = 0;
  let above = 0;
  let below = 0;
  let mixX = 0;
  let mixY = 0;
  const read = (values: Float32Array): number => {
    const top =
      values[above + left] * (1 - mixX) + values[above + right] * mixX;
    const low =
      values[below + left] * (1 - mixX) + values[below + right] * mixX;
    return top * (1 - mixY) + low * mixY;
  };
  return (x: number, y: number) => {
    const gx = Math.max(0, Math.min(columns - 1, (x + 0.5) / BLOCK - 0.5));
    const gy = Math.max(0, Math.min(rows - 1, (y + 0.5) / BLOCK - 0.5));
    left = Math.floor(gx);
    right = Math.min(columns - 1, left + 1);
    above = Math.floor(gy) * columns;
    below = Math.min(rows - 1, Math.floor(gy) + 1) * columns;
    mixX = gx - left;
    mixY = gy - Math.floor(gy);
    return read;
  };
}

/** Sum of the values in the square around each pixel. */
export function boxSum(
  values: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const rows = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let x = -radius; x < width; x++) {
      if (x + radius < width) sum += values[row + x + radius];
      if (x - radius - 1 >= 0) sum -= values[row + x - radius - 1];
      if (x >= 0) rows[row + x] = sum;
    }
  }
  const result = new Float32Array(values.length);
  const sums = new Float64Array(width);
  for (let y = -radius; y < height; y++) {
    const entering = (y + radius) * width;
    const leaving = (y - radius - 1) * width;
    for (let x = 0; x < width; x++) {
      if (y + radius < height) sums[x] += rows[entering + x];
      if (y - radius - 1 >= 0) sums[x] -= rows[leaving + x];
      if (y >= 0) result[y * width + x] = sums[x];
    }
  }
  return result;
}

/**
 * Indoor photos turn white cloth grey or slightly yellow. Only clothes that
 * are already close to white are changed; cream, grey and colours stay true.
 */
function brightenWhites({ data }: Raw): void {
  const histogram = new Uint32Array(256);
  const sums = [0, 0, 0];
  let count = 0;
  let colorful = 0;
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3] < 200) continue;
    const max = Math.max(data[p], data[p + 1], data[p + 2]);
    const min = Math.min(data[p], data[p + 1], data[p + 2]);
    if (max - min > 45) colorful++;
    histogram[max]++;
    for (let c = 0; c < 3; c++) sums[c] += data[p + c];
    count++;
  }
  if (!count || colorful / count > 0.25) return;

  const level = (share: number): number => {
    let seen = 0;
    for (let value = 0; value < 256; value++) {
      seen += histogram[value];
      if (seen >= count * share) return value;
    }
    return 255;
  };
  const [r, g, b] = sums.map((sum) => sum / count);
  const cast = Math.max(r, g, b) - Math.min(r, g, b);
  if (level(0.5) < 175 || cast > 22) return;

  const lift = Math.min(1.25, Math.max(1, 246 / level(0.9)));
  const neutral = (r + g + b) / 3;
  const gains = [r, g, b].map(
    (value) => lift * (1 + (neutral / value - 1) * 0.6),
  );
  for (let p = 0; p < data.length; p += 4) {
    for (let c = 0; c < 3; c++) {
      data[p + c] = Math.min(255, Math.round(data[p + c] * gains[c]));
    }
  }
}

function visibleBox({ data, width, height }: Raw): sharp.Region | null {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < 0) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}
