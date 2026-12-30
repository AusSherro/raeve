import sharp from 'sharp';
import type { Box, Size } from './arrange';

/** Pixels per square of the map of what is where. */
export const CELL = 15;

/** How much of a label must lie on its piece when there is no room beside it. */
const MOSTLY = 0.55;

/** Which piece can be seen in each square of the page, or -1. */
export class PageMap {
  readonly columns: number;
  readonly rows: number;
  readonly owner: Int16Array;

  constructor(page: Size) {
    this.columns = Math.ceil(page.width / CELL);
    this.rows = Math.ceil(page.height / CELL);
    this.owner = new Int16Array(this.columns * this.rows).fill(-1);
  }

  /** Mark the squares a piece covers. Later pieces lie on earlier ones. */
  async add(
    index: number,
    piece: Size & { data: Buffer; left: number; top: number },
  ): Promise<void> {
    const width = Math.max(1, Math.round(piece.width / CELL));
    const height = Math.max(1, Math.round(piece.height / CELL));
    const alpha = await sharp(piece.data, {
      raw: { width: piece.width, height: piece.height, channels: 4 },
    })
      .extractChannel(3)
      .resize({ width, height, fit: 'fill', kernel: 'linear' })
      .toColourspace('b-w')
      .raw()
      .toBuffer();
    const left = Math.round(piece.left / CELL);
    const top = Math.round(piece.top / CELL);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (alpha[y * width + x] < 30) continue;
        const [column, row] = [left + x, top + y];
        if (column < 0 || row < 0) continue;
        if (column >= this.columns || row >= this.rows) continue;
        this.owner[row * this.columns + column] = index;
      }
    }
  }

  /** Keep labels off a part of the page. */
  block(box: Box): void {
    this.each(box, (i) => {
      this.owner[i] = -2;
    });
  }

  isFree(box: Box): boolean {
    return this.isAll(box, -1);
  }

  /** Whether one piece, or nothing, is all there is in a part of the page. */
  isAll(box: Box, index: number): boolean {
    let all = true;
    this.each(box, (i) => {
      all &&= this.owner[i] === index;
    });
    return all;
  }

  /**
   * How much of a part of the page a piece covers, from 0 to 1. Zero if any
   * other piece or label is there too.
   */
  shareOf(box: Box, index: number): number {
    let own = 0;
    let empty = 0;
    let taken = false;
    this.each(box, (i) => {
      if (this.owner[i] === index) own++;
      else if (this.owner[i] === -1) empty++;
      else taken = true;
    });
    return taken || !own ? 0 : own / (own + empty);
  }

  private each(box: Box, visit: (index: number) => void): void {
    const right = Math.min(Math.ceil((box.x + box.width) / CELL), this.columns);
    const bottom = Math.min(Math.ceil((box.y + box.height) / CELL), this.rows);
    for (let y = Math.max(Math.floor(box.y / CELL), 0); y < bottom; y++) {
      for (let x = Math.max(Math.floor(box.x / CELL), 0); x < right; x++) {
        visit(y * this.columns + x);
      }
    }
  }
}

export interface LabelSpot {
  /** Where the label goes. */
  box: Box;
  /** The nearest part of the piece, for a line to point at. */
  target: { x: number; y: number };
}

function nearest(box: Box, points: { x: number; y: number }[]) {
  let near = Infinity;
  let target = points[0];
  for (const point of points) {
    const dx = Math.max(box.x - point.x, 0, point.x - box.x - box.width);
    const dy = Math.max(box.y - point.y, 0, point.y - box.y - box.height);
    const distance = Math.hypot(dx, dy);
    if (distance < near) [near, target] = [distance, point];
  }
  return { near, target };
}

/**
 * Find an empty place for a label close to its piece, and reserve it. Null if
 * there is none within reach.
 */
export function findSpot(
  map: PageMap,
  index: number,
  size: Size,
  area: Box,
  { gap, reach }: { gap: number; reach: number },
): LabelSpot | null {
  const edge: { x: number; y: number }[] = [];
  for (let i = 0; i < map.owner.length; i++) {
    if (map.owner[i] !== index) continue;
    const x = i % map.columns;
    const y = Math.floor(i / map.columns);
    const inside =
      map.owner[i - 1] === index &&
      map.owner[i + 1] === index &&
      map.owner[i - map.columns] === index &&
      map.owner[i + map.columns] === index;
    if (!inside) edge.push({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL });
  }
  if (!edge.length) return null;
  const others: { x: number; y: number }[] = [];
  for (let i = 0; i < map.owner.length; i++) {
    if (map.owner[i] < 0 || map.owner[i] === index) continue;
    others.push({
      x: ((i % map.columns) + 0.5) * CELL,
      y: (Math.floor(i / map.columns) + 0.5) * CELL,
    });
  }
  let best: (LabelSpot & { score: number }) | null = null;
  const step = CELL * 2;
  for (let y = area.y; y + size.height <= area.y + area.height; y += step) {
    for (let x = area.x; x + size.width <= area.x + area.width; x += step) {
      const box = { x, y, ...size };
      const { near, target } = nearest(box, edge);
      let score = Math.abs(near - gap);
      if (near > reach || (best && score >= best.score)) continue;
      const roomy = {
        x: x - CELL * 2,
        y: y - CELL,
        width: size.width + CELL * 4,
        height: size.height + CELL * 2,
      };
      if (!map.isFree(roomy)) continue;
      // A label closer to something else would seem to belong to that.
      score += Math.max(near + CELL - nearest(box, others).near, 0) * 4;
      if (!best || score < best.score) best = { box, target, score };
    }
  }
  if (!best) return null;
  map.block(best.box);
  return { box: best.box, target: best.target };
}

/**
 * The lowest place on a piece itself where a label fits, near its middle. A
 * piece too narrow for its name, like a pair of shoes, lets the label reach
 * over the empty page beside it.
 */
export function findSpotOn(
  map: PageMap,
  index: number,
  size: Size,
): Box | null {
  let best: { box: Box; score: number } | null = null;
  const middle = (map.columns * CELL) / 2;
  for (let y = 0; y + size.height < map.rows * CELL; y += CELL) {
    for (let x = 0; x + size.width < map.columns * CELL; x += CELL) {
      const box = { x, y, ...size };
      const share = map.shareOf(box, index);
      if (share < MOSTLY) continue;
      const lost = (1 - share) * map.rows * CELL * 4;
      const score = y - Math.abs(x + size.width / 2 - middle) * 0.2 - lost;
      if (!best || score > best.score) best = { box, score };
    }
  }
  if (best) map.block(best.box);
  return best?.box ?? null;
}
