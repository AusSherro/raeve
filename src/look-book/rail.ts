import type { Box, Placed } from './arrange';
import { realSize } from './arrange';
import type { Piece } from './pieces';

export const RAIL_THICKNESS = 20;
/** How far below the rail a hanger's shoulders are. */
const HOOK = 92;

/** Shades of a round metal bar, across (`rail`) and upright (`post`). */
export const metal = (dark: string, mid: string, light: string) => {
  const stops = `<stop offset="0" stop-color="${mid}"/><stop offset="0.25" stop-color="${light}"/><stop offset="0.5" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/>`;
  return `<linearGradient id="rail" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient><linearGradient id="post" x1="0" y1="0" x2="1" y2="0">${stops}</linearGradient><linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9b184"/><stop offset="1" stop-color="#a87848"/></linearGradient>`;
};

/** Hang pieces side by side, as large as they fit, overlapping if crowded. */
export function hang(
  pieces: Piece[],
  indexes: number[],
  /** From the top of the rail to as low as clothes may reach. */
  space: Box,
  /** How much of each piece must stay in view. */
  least: number,
): { placed: Placed[]; hangers: string; scale: number } {
  const sizes = indexes.map((index) => realSize(pieces[index]));
  const tallest = Math.max(1, ...sizes.map(({ height }) => height));
  const spanAt = (reach: number) =>
    sizes.reduce(
      (sum, { width }, i) => sum + width * (i < sizes.length - 1 ? reach : 1),
      0,
    );
  const scaleAt = (reach: number) =>
    Math.min(
      space.width / (spanAt(reach) || 1),
      (space.height - HOOK) / tallest,
    );
  // Crowd the rail only as far as it lets the clothes be larger.
  const reach = [1.02, 0.92, 0.82, 0.72, 0.62, 0.52, 0.42]
    .filter((share) => share >= least)
    .reduce((best, next) =>
      scaleAt(next) > scaleAt(best) * 1.01 ? next : best,
    );
  const scale = scaleAt(reach);
  let left = space.x + (space.width - spanAt(reach) * scale) / 2;
  let hangers = '';
  const placed = sizes.map((size, i): Placed => {
    const width = size.width * scale;
    const height = size.height * scale;
    const x = left + width / 2;
    left += width * reach;
    const y = space.y + HOOK;
    hangers += drawHanger(x, space.y, Math.min(width * 0.3, 190), y);
    return { index: indexes[i], x, y: y + height / 2, width, height, angle: 0 };
  });
  return { placed, hangers, scale };
}

/** Hang clothes on one rail, or on two if that lets them be larger. */
export function hangOnRails(
  pieces: Piece[],
  indexes: number[],
  space: Box,
  least: number,
) {
  const one = hang(pieces, indexes, space, least);
  const single = { ...one, rails: [space.y] };
  if (indexes.length < 4) return single;
  const half = Math.ceil(indexes.length / 2);
  const rows = [indexes.slice(0, half), indexes.slice(half)];
  const tallest = rows.map((row) =>
    Math.max(...row.map((index) => realSize(pieces[index]).height)),
  );
  // Hangers need the same room on both rails, whatever hangs there.
  const share = tallest[0] / (tallest[0] + tallest[1]);
  const upper = (space.height - HOOK * 2) * share + HOOK;
  const [first, second] = [
    hang(pieces, rows[0], { ...space, height: upper }, least),
    hang(
      pieces,
      rows[1],
      {
        ...space,
        y: space.y + upper,
        height: space.height - upper,
      },
      least,
    ),
  ];
  const scale = Math.min(first.scale, second.scale);
  if (scale < one.scale * 1.15) return single;
  return {
    // The upper row hangs in front of the lower rail.
    placed: [...second.placed, ...first.placed],
    hangers: first.hangers + second.hangers,
    scale,
    rails: [space.y, space.y + upper],
  };
}

function drawHanger(x: number, rail: number, half: number, y: number) {
  const hook = `M${x - 15} ${rail + 8}C${x - 20} ${rail - 22} ${x + 24} ${rail - 26} ${x + 20} ${rail + 10}C${x + 17} ${rail + 30} ${x} ${rail + 30} ${x} ${y - 24}`;
  const wood = `M${x} ${y - 30}C${x + half * 0.4} ${y - 24} ${x + half * 0.8} ${y + 4} ${x + half} ${y + 34}L${x + half - 10} ${y + 46}C${x + half * 0.6} ${y + 18} ${x - half * 0.6} ${y + 18} ${x - half + 10} ${y + 46}L${x - half} ${y + 34}C${x - half * 0.8} ${y + 4} ${x - half * 0.4} ${y - 24} ${x} ${y - 30}Z`;
  return `<path d="${wood}" fill="url(#wood)"/><path d="${hook}" fill="none" stroke="#4a4744" stroke-width="7" stroke-linecap="round"/><path d="${hook}" fill="none" stroke="#c9c5bf" stroke-width="2.500" stroke-linecap="round"/>`;
}
