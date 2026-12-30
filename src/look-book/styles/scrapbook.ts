import { arrange, type Box, cluster } from '../arrange';
import { findSpot, type LabelSpot } from '../labels';
import { drawText, shorten, textWidth } from '../lettering';
import {
  blockHeight,
  drawLines,
  fitTitle,
  FULL_PAGE,
  labelOnPieces,
  namedPieces,
  outfitHue,
  paintPieces,
  rect,
  type Scene,
  type Style,
} from '../scene';
import { PAGE, randomFrom, svgLayer, texture, tone } from '../scenery';

const PENCIL = '#2c2a33';
const EDGE = 80;
const INNER = PAGE.width - EDGE * 2;
const NOTE = { face: 'hand', size: 74, fill: PENCIL } as const;

/** A strip of paper with torn edges. */
function tornPaper(box: Box, fill: string, angle: number, seed: number) {
  const random = randomFrom(seed);
  const points: string[] = [];
  const side = (
    from: [number, number],
    to: [number, number],
    rough: number,
  ) => {
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 14);
    for (let i = 0; i < steps; i++) {
      const x = from[0] + ((to[0] - from[0]) * i) / steps;
      const y = from[1] + ((to[1] - from[1]) * i) / steps;
      points.push(
        `${(x + (random() - 0.5) * rough).toFixed(1)} ${(y + (random() - 0.5) * rough).toFixed(1)}`,
      );
    }
  };
  const { x, y, width, height } = box;
  side([x, y], [x + width, y], 3);
  side([x + width, y], [x + width, y + height], 13);
  side([x + width, y + height], [x, y + height], 17);
  side([x, y + height], [x, y], 3);
  const shape = `M${points.join('L')}Z`;
  const turn = `rotate(${angle} ${x + width / 2} ${y + height / 2})`;
  return (
    `<g transform="${turn}"><path d="${shape}" transform="translate(5 9)" fill="#2a2018" opacity="0.28" filter="url(#lift)"/>` +
    // The white core of the paper shows along the tear.
    `<path d="${shape}" fill="#fffdf8" stroke="#fffdf8" stroke-width="13" stroke-linejoin="round"/><path d="${shape}" fill="${fill}"/></g>`
  );
}

/** A see-through strip of tape with cut ends. */
function tape(x: number, y: number, angle: number, fill: string) {
  const [w, h] = [190, 52];
  let zigzag = `M${-w / 2} ${-h / 2}H${w / 2}`;
  for (let i = 1; i <= 6; i++) {
    zigzag += `L${w / 2 + (i % 2 ? 7 : 0)} ${-h / 2 + (h * i) / 6}`;
  }
  zigzag += `H${-w / 2}`;
  for (let i = 5; i >= 0; i--) {
    zigzag += `L${-w / 2 - (i % 2 ? 7 : 0)} ${-h / 2 + (h * i) / 6}`;
  }
  return `<path transform="translate(${x} ${y}) rotate(${angle})" d="${zigzag}Z" fill="${fill}" opacity="0.72"/>`;
}

/** A hand-drawn arrow, bowed a little, from a note to a piece. */
function arrow({ box, target }: LabelSpot, bow: number) {
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const clamp = (v: number, min: number, max: number) =>
    Math.min(Math.max(v, min), max);
  // From the side of the note nearest to the piece
  const start = {
    x: clamp(target.x, box.x - 8, box.x + box.width + 8),
    y: clamp(target.y, box.y + 4, box.y + box.height - 2),
  };
  const [dx, dy] = [target.x - start.x, target.y - start.y];
  const length = Math.hypot(dx, dy);
  if (length < 34) return '';
  const side = centre.x < target.x ? bow : -bow;
  const middle = {
    x: start.x + dx / 2 - (dy / length) * side,
    y: start.y + dy / 2 + (dx / length) * side,
  };
  // Reach a little way onto the piece.
  const end = {
    x: target.x + (dx / length) * 22,
    y: target.y + (dy / length) * 22,
  };
  const heading = Math.atan2(end.y - middle.y, end.x - middle.x);
  const head = [2.6, -2.6]
    .map(
      (turn) =>
        `M${end.x + Math.cos(heading + turn) * 25} ${end.y + Math.sin(heading + turn) * 25}L${end.x} ${end.y}`,
    )
    .join('');
  const path = `M${start.x} ${start.y}Q${middle.x} ${middle.y} ${end.x} ${end.y}${head}`;
  return (
    `<path d="${path}" fill="none" stroke="#fffdf8" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>` +
    `<path d="${path}" fill="none" stroke="${PENCIL}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
  );
}

/** Stickers on torn paper, with tape and handwritten notes. */
async function draw(scene: Scene, isCover: boolean) {
  const h = outfitHue(scene.pieces).h + ((scene.turn ?? 0) % 3) * 65;
  const sheets = [
    tone(0.84, 0.075, h + 180),
    tone(0.9, 0.06, h + 40),
    tone(0.72, 0.09, h - 30),
  ];
  const title = fitTitle(scene.title, 'hand', {
    width: INNER - 60,
    maxSize: 250,
    oneLine: 170,
    minSize: 130,
  });
  const leading = 0.72;
  const titleHeight = blockHeight(title, leading);
  const subtitle = shorten(scene.subtitle ?? '', 'hand', 72, INNER);
  const top = title.lines.length ? 90 + titleHeight + 70 : 90;
  const bottom = PAGE.height - (subtitle ? 190 : 80);
  // Prints with tape suit a scrapbook, so photos are never tiled here.
  const area = {
    x: 70,
    y: top,
    width: PAGE.width - 140,
    height: bottom - top,
  };
  const placed =
    isCover || scene.pieces.length > 8
      ? cluster(scene.pieces, area, 7)
      : arrange(
          scene.pieces,
          // Leave the notes some room.
          scene.captions
            ? {
                ...area,
                x: area.x + 60,
                width: area.width - 120,
                height: area.height - 50,
              }
            : area,
          1.5,
        );
  const { layers, map } = await paintPieces(scene.pieces, placed, {
    shadow: { blur: 9, offset: 10, opacity: 0.36 },
    outline: 12,
  });
  let notes = '';
  let arrows = '';
  const crowded: { index: number; name: string }[] = [];
  const room = {
    x: 50,
    y: top - 30,
    width: PAGE.width - 100,
    height: PAGE.height - 50 - top,
  };
  for (const { index, name } of namedPieces(scene)) {
    const text = shorten(name, NOTE.face, NOTE.size, 700);
    const size = {
      width: textWidth(text, NOTE.face, NOTE.size),
      height: 66,
    };
    const spot =
      findSpot(map, index, size, room, { gap: 85, reach: 190 }) ??
      findSpot(map, index, size, room, { gap: 15, reach: 420 });
    if (!spot) {
      crowded.push({ index, name });
      continue;
    }
    notes += drawText(text, spot.box.x, spot.box.y + 54, NOTE);
    arrows += arrow(spot, 26);
  }
  const tapes = placed
    .filter(({ index }) => scene.pieces[index].kind !== 'cutout')
    .map(({ x, y, height, angle }, i) =>
      tape(x, y - height / 2, angle + (i % 2 ? 4 : -5), sheets[1]),
    )
    .join('');
  const middle = top + (bottom - top) / 2;
  return [
    svgLayer(
      `<defs><filter id="lift"><feGaussianBlur stdDeviation="7"/></filter><pattern id="dots" width="45" height="45" patternUnits="userSpaceOnUse"><circle cx="22" cy="22" r="2.600" fill="#a99f8d"/></pattern></defs>` +
        rect(FULL_PAGE, '#f6f0e4') +
        rect(FULL_PAGE, 'url(#dots)', 'opacity="0.55"') +
        tornPaper(
          { x: 210, y: top + 40, width: 860, height: bottom - top - 220 },
          sheets[0],
          -3,
          11,
        ) +
        tornPaper(
          { x: 900, y: middle - 60, width: 640, height: bottom - middle - 20 },
          sheets[2],
          4,
          12,
        ) +
        tornPaper(
          { x: 90, y: bottom - 420, width: 620, height: 330 },
          sheets[1],
          2,
          13,
        ) +
        tape(330, top + 60, -32, '#efe3b8') +
        tape(1500, middle - 40, 38, '#efe3b8') +
        drawLines(title, {
          x: EDGE + 10,
          y: 90 + title.size * 0.7,
          face: 'hand',
          fill: PENCIL,
          leading,
        }) +
        drawText(subtitle, EDGE + 10, PAGE.height - 84, { ...NOTE, size: 72 }),
    ),
    await texture('paper'),
    ...layers,
    svgLayer(tapes + arrows + notes + labelOnPieces(map, crowded, NOTE)),
  ];
}

export const scrapbook: Style = {
  look: (scene) => draw(scene, false),
  cover: (scene) => draw(scene, true),
};
