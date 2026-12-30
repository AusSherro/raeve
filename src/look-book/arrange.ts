import type { Slot } from '../wardrobe/suggest/garment-look';

/** What the layout needs to know about a piece. */
export interface Shape {
  slot: Slot;
  /** Width divided by height. */
  aspect: number;
  /** Fills its rectangle, so nothing should be tucked under or over it. */
  solid: boolean;
}

export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  x: number;
  y: number;
}

/** `x` and `y` are the centre. */
export interface Placed extends Box {
  index: number;
  angle: number;
  /** Fill this space with the photo, cutting off what doesn't fit. */
  crop?: boolean;
}

interface Item extends Placed {
  slot: Slot;
  solid: boolean;
}

/** From the back of the picture to the front. */
const DEPTH: Slot[] = [
  'outerwear',
  'other',
  'bottom',
  'dress',
  'top',
  'bag',
  'footwear',
  'accessory',
];
/** From the top of a side column to the bottom. */
const COLUMN: Slot[] = [
  'outerwear',
  'accessory',
  'top',
  'dress',
  'bottom',
  'other',
  'bag',
  'footwear',
];
/** How much of a piece may sit over or under the clothes beside it. */
const OVERLAP: Partial<Record<Slot, number>> = {
  outerwear: 0.4,
  bag: 0.2,
  accessory: 0.16,
  footwear: 0.1,
};
const TILT: Partial<Record<Slot, number>> = {
  outerwear: 4,
  bag: 5,
  accessory: 7,
  footwear: 6,
};
const GAP = 4;
/** Small things may grow this much to use up empty space at the sides. */
const BOOSTS = [1, 1.2, 1.4, 1.6];
const SMALL = new Set<Slot>(['bag', 'accessory', 'footwear']);
/** Beyond this, trying every way to split the sides takes too long. */
const MAX_TRIED = 8;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/**
 * Roughly how large a piece really is, in centimetres, judged by its kind and
 * proportions. Small things are drawn larger than life so they can be seen.
 */
export function realSize({ slot, aspect, solid }: Shape): Size {
  const byHeight = (height: number, maxWidth: number): Size => {
    const h = Math.min(height, maxWidth / aspect);
    return { width: h * aspect, height: h };
  };
  if (solid) {
    const large = ['top', 'dress', 'outerwear', 'bottom'].includes(slot);
    return large ? byHeight(72, 62) : byHeight(42, 40);
  }
  switch (slot) {
    case 'top':
      return byHeight(68, 88);
    case 'outerwear':
      return byHeight(clamp(118 - (aspect - 0.45) * 100, 74, 118), 94);
    case 'dress':
      return byHeight(clamp(130 - (aspect - 0.35) * 130, 88, 130), 92);
    case 'bottom':
      return byHeight(clamp(44 / aspect, 40, 102), 62);
    case 'footwear':
      return byHeight(36, 36);
    case 'bag':
      return byHeight(46, 44);
    case 'accessory':
      return byHeight(38, 34);
    default:
      return byHeight(50, 50);
  }
}

/** The clothes worn together in the middle, and everything around them. */
function split(items: Item[]): { body: Item[]; sides: Item[] } {
  const of = (slot: Slot) => items.filter((item) => item.slot === slot);
  const [dress] = of('dress');
  const body = dress
    ? [dress]
    : [...of('top').slice(0, 1), ...of('bottom').slice(0, 1)];
  if (!body.length && items.length) {
    body.push(
      items.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a)),
    );
  }
  return { body, sides: items.filter((item) => !body.includes(item)) };
}

/** Lay out the middle, with the top hanging over the waist of the bottoms. */
function stackBody(body: Item[]): number {
  let bottom = 0;
  body.forEach((item, i) => {
    const above = body[i - 1];
    const tuck = !above
      ? 0
      : above.solid || item.solid
        ? -GAP / 2
        : above.height * 0.17;
    item.y = bottom - tuck + item.height / 2;
    bottom = item.y + item.height / 2;
  });
  return bottom;
}

function placeColumn(
  column: Item[],
  side: -1 | 1,
  body: Item[],
  height: number,
  tilt: number,
): void {
  column.sort((a, b) => COLUMN.indexOf(a.slot) - COLUMN.indexOf(b.slot));
  const used = column.reduce((sum, item) => sum + item.height, 0);
  const gap =
    column.length > 1
      ? Math.max((height - used) / (column.length - 1), GAP)
      : 0;
  const total = used + gap * (column.length - 1);
  const only = column.length === 1 ? column[0] : undefined;
  // A single piece goes where it is worn; several share out the height.
  let y = only
    ? (COLUMN.indexOf(only.slot) / (COLUMN.length - 1)) * (height - used)
    : (height - total) / 2;
  for (const item of column) {
    item.y = y + item.height / 2;
    y += item.height + gap;
    const beside = body.filter(
      (part) =>
        Math.min(part.y + part.height / 2, item.y + item.height / 2) -
          Math.max(part.y - part.height / 2, item.y - item.height / 2) >
        item.height * 0.12,
    );
    const edge = Math.max(0, ...beside.map((part) => part.width / 2));
    const solid = item.solid || beside.some((part) => part.solid);
    const overlap = solid ? -GAP / 2 : (OVERLAP[item.slot] ?? 0) * item.width;
    item.x = side * (edge + item.width / 2 - overlap);
    // A tilted photo looks like a mistake.
    item.angle = item.solid ? 0 : side * tilt * (TILT[item.slot] ?? 3);
  }
}

export function bounds(items: Placed[]): Box {
  const edges = items.map(({ x, y, width, height, angle }) => {
    const turn = (Math.abs(angle) * Math.PI) / 180;
    const w = (width * Math.cos(turn) + height * Math.sin(turn)) / 2;
    const h = (width * Math.sin(turn) + height * Math.cos(turn)) / 2;
    return [x - w, y - h, x + w, y + h];
  });
  const x = Math.min(...edges.map((e) => e[0]));
  const y = Math.min(...edges.map((e) => e[1]));
  return {
    x,
    y,
    width: Math.max(...edges.map((e) => e[2])) - x,
    height: Math.max(...edges.map((e) => e[3])) - y,
  };
}

/**
 * Lay an outfit out the way a stylist would on a floor: worn clothes in the
 * middle, coat, shoes and bag around them, all at one scale. Every way of
 * sharing the pieces between the two sides is tried, and the one that fills
 * the space best while staying balanced wins. Returned back to front.
 */
export function arrange(shapes: Shape[], area: Box, tilt = 1): Placed[] {
  if (!shapes.length) return [];
  const items = shapes.map((shape, index): Item => ({
    ...realSize(shape),
    index,
    slot: shape.slot,
    solid: shape.solid,
    x: 0,
    y: 0,
    angle: 0,
  }));
  const { body, sides } = split(items);
  const height = stackBody(body);
  body.forEach((item, i) => {
    item.angle = tilt > 1 ? (i % 2 ? 1 : -1) * tilt : 0;
  });
  sides.sort((a, b) => b.width * b.height - a.width * a.height);

  let best = { score: -Infinity, scale: 1, box: area, items: [] as Item[] };
  const ways = 2 ** Math.min(sides.length, MAX_TRIED);
  for (let way = 0; way < ways * BOOSTS.length; way++) {
    const boost = BOOSTS[Math.floor(way / ways)];
    for (const item of sides) {
      const size = realSize(shapes[item.index]);
      const growth = SMALL.has(item.slot) ? boost : 1;
      item.width = size.width * growth;
      item.height = size.height * growth;
    }
    const isLeft = (_: Item, i: number) => ((way >> (i % MAX_TRIED)) & 1) === 0;
    const left = sides.filter(isLeft);
    const right = sides.filter((item) => !left.includes(item));
    placeColumn(left, -1, body, height, tilt);
    placeColumn(right, 1, body, height, tilt);
    const box = bounds(items);
    const scale = Math.min(area.width / box.width, area.height / box.height);
    const offCentre = Math.abs(box.x + box.width / 2) / box.width;
    const filled = Math.min(1, (box.width * scale) / area.width);
    const score = scale * (1 - 0.5 * offCentre) * (0.7 + 0.3 * filled);
    if (score > best.score + 1e-9) {
      best = { score, scale, box, items: items.map((item) => ({ ...item })) };
    }
  }

  const { scale, box } = best;
  const left = area.x + (area.width - box.width * scale) / 2;
  const top = area.y + (area.height - box.height * scale) / 2;
  return best.items
    .sort((a, b) => DEPTH.indexOf(a.slot) - DEPTH.indexOf(b.slot))
    .map(({ index, x, y, width, height: h, angle }) => ({
      index,
      x: left + (x - box.x) * scale,
      y: top + (y - box.y) * scale,
      width: width * scale,
      height: h * scale,
      angle,
    }));
}

/**
 * Pile pieces up in one or two staggered rows, each lying a little over the
 * last, as large as they fit. For showing clothes of several outfits at once.
 */
export function cluster(shapes: Shape[], area: Box, tilt = 5): Placed[] {
  if (!shapes.length) return [];
  let best = { scale: 0, items: [] as Placed[] };
  for (const rows of [1, 2, 3]) {
    if (rows > shapes.length) break;
    for (const reach of [0.78, 0.68, 0.58]) {
      const items = pileUp(shapes.map(realSize), rows, reach, tilt);
      const box = bounds(items);
      const scale = Math.min(area.width / box.width, area.height / box.height);
      if (scale <= best.scale * 1.02) continue;
      const left = area.x + (area.width - box.width * scale) / 2;
      const top = area.y + (area.height - box.height * scale) / 2;
      best = {
        scale,
        items: items.map((item) => ({
          ...item,
          x: left + (item.x - box.x) * scale,
          y: top + (item.y - box.y) * scale,
          width: item.width * scale,
          height: item.height * scale,
        })),
      };
    }
  }
  return best.items;
}

function pileUp(
  sizes: Size[],
  rows: number,
  reach: number,
  tilt: number,
): Placed[] {
  const items: Placed[] = [];
  let top = 0;
  for (let row = 0; row < rows; row++) {
    const from = Math.floor((row * sizes.length) / rows);
    const until = Math.floor(((row + 1) * sizes.length) / rows);
    const line = sizes.slice(from, until);
    const span = line.reduce(
      (sum, { width }, i) => sum + width * (i < line.length - 1 ? reach : 1),
      0,
    );
    const tallest = Math.max(...line.map(({ height }) => height));
    let left = -span / 2;
    line.forEach((size, i) => {
      const index = from + i;
      items.push({
        ...size,
        index,
        x: left + size.width / 2,
        y: top + size.height / 2 + (i % 2) * tallest * 0.06,
        angle: (index % 2 ? 1 : -1) * tilt * (0.6 + (index % 3) * 0.3),
      });
      left += size.width * reach;
    });
    top += tallest * 0.72;
  }
  return items;
}

/** Divide an area into one panel per piece, sized to suit what goes in it. */
export function divide(shapes: Shape[], area: Box): Box[] {
  if (shapes.length === 1) return [area];
  const sizes = shapes.map(realSize);
  let best = { score: -Infinity, panels: [] as Box[] };
  const count = shapes.length;
  const tried = Math.min(count, MAX_TRIED);
  for (let way = 1; way < 2 ** tried - 1; way++) {
    const columns: number[][] = [[], []];
    for (let i = 0; i < count; i++) columns[(way >> (i % tried)) & 1].push(i);
    for (const share of [0.4, 0.45, 0.5, 0.55, 0.6]) {
      const panels = fillColumns(columns, share, sizes, area);
      const score = scorePanels(panels, sizes);
      if (score > best.score + 1e-9) best = { score, panels };
    }
  }
  return best.panels;
}

function fillColumns(
  columns: number[][],
  share: number,
  sizes: Size[],
  area: Box,
): Box[] {
  const panels: Box[] = [];
  let x = area.x;
  for (const [side, column] of columns.entries()) {
    const width = Math.round(area.width * (side ? 1 - share : share));
    const weight = (i: number) => sizes[i].height ** 0.8;
    const total = column.reduce((sum, i) => sum + weight(i), 0);
    let y = area.y;
    for (const i of column) {
      const height = Math.round((area.height * weight(i)) / total);
      panels[i] = { x, y, width, height };
      y += height;
    }
    // Rounding must not leave a gap at the bottom.
    const last = panels[column[column.length - 1]];
    last.height = area.y + area.height - last.y;
    x += width;
  }
  return panels;
}

/** High when pieces are large and drawn at about the same scale. */
function scorePanels(panels: Box[], sizes: Size[]): number {
  const scales = panels.map((panel, i) =>
    Math.log(
      Math.min(panel.width / sizes[i].width, panel.height / sizes[i].height),
    ),
  );
  const mean = scales.reduce((sum, s) => sum + s, 0) / scales.length;
  const spread =
    scales.reduce((sum, s) => sum + (s - mean) ** 2, 0) / scales.length;
  return mean - spread;
}
