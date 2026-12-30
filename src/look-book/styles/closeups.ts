import sharp from 'sharp';
import { hexToOklch } from '../../wardrobe/photo-colors';
import type { Box } from '../arrange';
import { drawText, shorten } from '../lettering';
import type { Piece } from '../pieces';
import {
  blockHeight,
  drawLines,
  fitTitle,
  FULL_PAGE,
  layOut,
  namedPieces,
  outfitHue,
  paintPieces,
  rect,
  runningText,
  type Scene,
  type Style,
} from '../scene';
import { PAGE, svgLayer, tone } from '../scenery';

const GAP = 14;
const LIST = { face: 'body', size: 46 } as const;

/** Part of a piece where there is only fabric, with the most to see in it. */
async function fabric(piece: Piece, shape: Box): Promise<Buffer | null> {
  if (piece.kind !== 'cutout') return null;
  const { width, height } = await sharp(piece.image).metadata();
  const scale = 160 / Math.max(width, height);
  const small = {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
  const data = await sharp(piece.image)
    .resize({ ...small, fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const aspect = shape.width / shape.height;
  let best: { score: number; box: Box } | undefined;
  for (const share of [0.56, 0.46, 0.38, 0.3]) {
    const w = Math.round(Math.min(small.width, small.height * aspect) * share);
    const h = Math.round(w / aspect);
    if (w < 8 || h < 8) continue;
    for (let y = 0; y + h <= small.height; y += 3) {
      for (let x = 0; x + w <= small.width; x += 3) {
        const score = detail(data, small.width, { x, y, width: w, height: h });
        if (score !== null && (!best || score > best.score)) {
          best = { score, box: { x, y, width: w, height: h } };
        }
      }
    }
    // Larger parts stay sharper, so smaller ones are a last resort.
    if (best) break;
  }
  if (!best) return null;
  const { box } = best;
  return sharp(piece.image)
    .extract({
      left: Math.floor(box.x / scale),
      top: Math.floor(box.y / scale),
      width: Math.min(Math.floor(box.width / scale), width),
      height: Math.min(Math.floor(box.height / scale), height),
    })
    .flatten({ background: piece.color })
    .resize({
      width: shape.width,
      height: shape.height,
      fit: 'cover',
      kernel: 'lanczos3',
    })
    .sharpen({ sigma: 1.4, m1: 0.6, m2: 1.6 })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

/** How lively a part of a small picture is. Null if it isn't all fabric. */
function detail(data: Buffer, stride: number, box: Box): number | null {
  let [sum, squares, count] = [0, 0, 0];
  for (let y = box.y; y < box.y + box.height; y += 2) {
    for (let x = box.x; x < box.x + box.width; x += 2) {
      const i = (y * stride + x) * 4;
      if (data[i + 3] < 250) return null;
      const light = data[i] * 0.3 + data[i + 1] * 0.6 + data[i + 2] * 0.1;
      sum += light;
      squares += light * light;
      count++;
    }
  }
  return squares / count - (sum / count) ** 2;
}

/** Clothes for whole panels of fabric, the most eye-catching first. */
const FABRIC_FIRST = [
  'dress',
  'top',
  'outerwear',
  'bottom',
  'bag',
  'accessory',
];

async function swatches(pieces: Piece[], panels: Box[]) {
  const candidates = pieces
    .map((piece, index) => ({ piece, index }))
    .filter(({ piece }) => piece.kind === 'cutout')
    .sort(
      (a, b) =>
        hexToOklch(b.piece.color).c - hexToOklch(a.piece.color).c ||
        FABRIC_FIRST.indexOf(a.piece.slot) - FABRIC_FIRST.indexOf(b.piece.slot),
    );
  const found: sharp.OverlayOptions[] = [];
  for (const { piece } of candidates) {
    const panel = panels[found.length];
    if (!panel) break;
    const input = await fabric(piece, panel);
    if (input) found.push({ input, left: panel.x, top: panel.y });
  }
  return found;
}

/** The outfit beside close-ups of what it is made of. */
async function draw(scene: Scene, isCover: boolean) {
  const { pieces } = scene;
  const hue = outfitHue(pieces);
  const pale = pieces.filter(({ color }) => hexToOklch(color).l > 0.78).length;
  const ground = pale
    ? tone(0.7, Math.min(hue.c, 0.05), hue.h)
    : tone(0.93, Math.min(hue.c, 0.022), hue.h);
  const title = fitTitle(scene.title, 'loud', {
    width: PAGE.width - 120,
    maxSize: 128,
    oneLine: 84,
    minSize: 60,
  });
  const leading = 1.02;
  const names = scene.subtitle
    ? [shorten(scene.subtitle, 'body', LIST.size, PAGE.width - 120)]
    : runningText(
        namedPieces(scene).map(({ name }) => name),
        { ...LIST, width: PAGE.width - 120, maxLines: 3 },
      );
  const titleHeight = blockHeight(title, leading);
  const footer = titleHeight + names.length * 62 + (names.length ? 30 : 0);
  const bottom = PAGE.height - (footer ? footer + 120 : GAP);
  const area = {
    x: GAP,
    y: GAP,
    width: PAGE.width - GAP * 2,
    height: bottom - GAP,
  };
  const tall = (area.height - GAP * 2) / 3;
  const narrow = 400;
  const panels = [0, 1, 2].map((i) => ({
    x: PAGE.width - GAP - narrow,
    y: Math.round(area.y + i * (tall + GAP)),
    width: narrow,
    height: Math.round(tall),
  }));
  const found = await swatches(pieces, panels);
  // With fewer fabrics than panels, the ones there are grow.
  const rows = found.length;
  const main = {
    ...area,
    width: rows ? area.width - narrow - GAP : area.width,
  };
  if (rows && rows < 3) {
    const height = Math.round((area.height - GAP * (rows - 1)) / rows);
    const larger = Array.from({ length: rows }, (_, i) => ({
      ...panels[0],
      y: area.y + i * (height + GAP),
      height,
    }));
    found.splice(0, rows, ...(await swatches(pieces, larger)));
  }
  const { placed, under } = layOut(
    scene,
    {
      x: main.x + 18,
      y: main.y + 40,
      width: main.width - 36,
      height: main.height - 80,
    },
    { isCover },
  );
  const { layers } = await paintPieces(pieces, placed, {
    shadow: { blur: 30, offset: 24, opacity: 0.26 },
  });
  const base = PAGE.height - 60;
  return [
    svgLayer(
      rect(FULL_PAGE, '#fbfaf7') +
        rect(main, ground) +
        under +
        drawLines(title, {
          x: 60,
          y: bottom + 56 + title.size * 0.7,
          face: 'loud',
          fill: '#191817',
          leading,
        }) +
        names
          .map((line, i) =>
            drawText(line, 60, base - (names.length - 1 - i) * 62, {
              face: 'body',
              size: LIST.size,
              fill: '#191817',
            }),
          )
          .join(''),
    ),
    ...found,
    ...layers,
  ];
}

export const closeups: Style = {
  look: (scene) => draw(scene, false),
  cover: (scene) => draw(scene, true),
};
