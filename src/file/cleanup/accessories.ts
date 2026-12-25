/**
 * Reads the model that finds shoes, bags and hats. It answers with thousands of
 * overlapping boxes, each with a score for every label and a recipe for its
 * mask. This file picks the ones that are worn.
 */

export const ACCESSORIES = ['shoes', 'bag', 'hat'] as const;
export type Accessory = (typeof ACCESSORIES)[number];

/** Side of the square image the model takes, and of the masks it gives. */
export const ACCESSORIES_SIZE = 640;
export const MASK_SIZE = 160;
const MASK_PARTS = 32;

/** The model's labels, in order. Whatever comes after these is a decoy. */
const LABELS: Accessory[] = [
  'shoes', // shoe
  'shoes', // sneaker
  'shoes', // boot
  'shoes', // sandal
  'shoes', // high heels
  'bag', // handbag
  'bag', // backpack
  'bag', // tote bag
  'hat', // hat
  'hat', // cap
  'hat', // beanie
];

/** A part of the photo, in shares of its width and height. */
export interface Region {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How a part of a photo was placed on the model's square image. */
export interface View {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
  padX: number;
  padY: number;
}

export interface AccessoryMask {
  name: Accessory;
  /** MASK_SIZE squared values from 0 to 1. */
  mask: Float32Array;
}

export interface FoundAccessories {
  view: View;
  masks: AccessoryMask[];
}

interface Candidate {
  at: number;
  score: number;
  label: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Below this, a box is not even considered. */
const LOWEST_SCORE = 0.12;
/** Share of the model's image below which nothing useful can be cut out. */
const SMALLEST_SHARE = 0.0012;
/** What the best box needs. Small shoes score low even when they are right. */
const NEEDED: Record<Accessory, number> = { shoes: 0.3, bag: 0.5, hat: 0.5 };

export function placeRegion(
  { left, top, right, bottom }: Region,
  photo: { width: number; height: number },
): View {
  const x = Math.floor(left * photo.width);
  const y = Math.floor(top * photo.height);
  const width = Math.max(1, Math.ceil(right * photo.width) - x);
  const height = Math.max(1, Math.ceil(bottom * photo.height) - y);
  const scale = ACCESSORIES_SIZE / Math.max(width, height);
  return {
    left: x,
    top: y,
    width,
    height,
    scale,
    padX: Math.floor((ACCESSORIES_SIZE - Math.round(width * scale)) / 2),
    padY: Math.floor((ACCESSORIES_SIZE - Math.round(height * scale)) / 2),
  };
}

/**
 * `boxes` has a row per property: centre x and y, width, height, a score per
 * label and then the mask recipe. `parts` are the 32 images a mask is mixed of.
 */
export function readAccessories(
  boxes: Float32Array,
  parts: Float32Array,
  count: number,
): AccessoryMask[] {
  const candidates = withoutDoubles(findCandidates(boxes, count));
  const found: AccessoryMask[] = [];
  for (const name of ACCESSORIES) {
    const [best, ...others] = candidates.filter(
      ({ label }) => LABELS[label] === name,
    );
    if (!best || best.score < NEEDED[name]) continue;
    const worn = [best];
    if (name === 'shoes') {
      const other = others.find((box) => isPair(best, box));
      if (other) worn.push(other);
    }
    const mask = new Float32Array(MASK_SIZE ** 2);
    for (const box of worn) addMask(mask, box, boxes, parts, count);
    const area = mask.reduce((sum, value) => sum + value, 0);
    if (area >= mask.length * SMALLEST_SHARE) found.push({ name, mask });
  }
  return found;
}

function findCandidates(boxes: Float32Array, count: number): Candidate[] {
  const labels = boxes.length / count - 4 - MASK_PARTS;
  const candidates: Candidate[] = [];
  for (let at = 0; at < count; at++) {
    let label = 0;
    let score = 0;
    for (let i = 0; i < labels; i++) {
      const value = boxes[(4 + i) * count + at];
      if (value > score) [label, score] = [i, value];
    }
    if (score < LOWEST_SCORE) continue;
    const [x, y, width, height] = [0, 1, 2, 3].map(
      (row) => boxes[row * count + at],
    );
    candidates.push({ at, score, label, x, y, width, height });
  }
  return candidates.sort((a, b) => b.score - a.score);
}

/** Keep the best of the boxes around the same thing, whatever it is called. */
function withoutDoubles(candidates: Candidate[]): Candidate[] {
  const kept: Candidate[] = [];
  for (const box of candidates) {
    if (kept.every((other) => overlap(box, other) < 0.6)) kept.push(box);
  }
  return kept;
}

/** Shared area of two boxes, as a share of the area they cover together. */
function overlap(a: Candidate, b: Candidate): number {
  const shared = (at: 'x' | 'y', size: 'width' | 'height') =>
    Math.max(
      0,
      Math.min(a[at] + a[size] / 2, b[at] + b[size] / 2) -
        Math.max(a[at] - a[size] / 2, b[at] - b[size] / 2),
    );
  const both = shared('x', 'width') * shared('y', 'height');
  return both / (a.width * a.height + b.width * b.height - both);
}

/** Two shoes of one person: about as large, and not far above each other. */
function isPair(a: Candidate, b: Candidate): boolean {
  const ratio = (a.width * a.height) / (b.width * b.height);
  const size = Math.max(a.width, a.height, b.width, b.height);
  return (
    ratio > 0.35 &&
    ratio < 1 / 0.35 &&
    Math.abs(a.y - b.y) < size * 2 &&
    Math.abs(a.x - b.x) < size * 4
  );
}

function addMask(
  mask: Float32Array,
  { at, x, y, width, height }: Candidate,
  boxes: Float32Array,
  parts: Float32Array,
  count: number,
): void {
  const step = ACCESSORIES_SIZE / MASK_SIZE;
  const first = boxes.length / count - MASK_PARTS;
  const pixels = MASK_SIZE ** 2;
  const from = (middle: number, size: number) =>
    Math.max(0, Math.floor((middle - size / 2) / step));
  const to = (middle: number, size: number) =>
    Math.min(MASK_SIZE, Math.ceil((middle + size / 2) / step));
  for (let row = from(y, height); row < to(y, height); row++) {
    for (let column = from(x, width); column < to(x, width); column++) {
      const i = row * MASK_SIZE + column;
      let sum = 0;
      for (let part = 0; part < MASK_PARTS; part++) {
        sum += boxes[(first + part) * count + at] * parts[part * pixels + i];
      }
      mask[i] = Math.max(mask[i], 1 / (1 + Math.exp(-sum)));
    }
  }
}
