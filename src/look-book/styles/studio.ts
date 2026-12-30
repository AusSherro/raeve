import type { Slot } from '../../wardrobe/suggest/garment-look';
import { type Placed, realSize } from '../arrange';
import { drawText, shorten } from '../lettering';
import { pickBackdrop } from '../look-colors';
import { hangOnRails, metal, RAIL_THICKNESS } from '../rail';
import {
  blockHeight,
  drawLines,
  fitTitle,
  FULL_PAGE,
  isPhotoLook,
  layOut,
  namedPieces,
  paintPieces,
  rect,
  runningText,
  type Scene,
  type Style,
} from '../scene';
import { filmGrain, PAGE, svgLayer } from '../scenery';

/** Coats hang at the back. */
const HANGING: Slot[] = ['outerwear', 'dress', 'top', 'other', 'bottom'];
const WALLS = [
  { ground: '#b9b2a8', light: '#dcd6cc', dark: '#8b8379', ink: '#201c18' },
  { ground: '#8f3b2e', light: '#b95a48', dark: '#5f211a', ink: '#ffe3d3' },
  { ground: '#40566b', light: '#627d96', dark: '#263748', ink: '#e8f1fa' },
  { ground: '#d9a7a0', light: '#efc6c0', dark: '#b57d76', ink: '#3b1512' },
  { ground: '#5e6b4a', light: '#84936c', dark: '#3b4530', ink: '#f4f6e6' },
];
const EDGE = 84;
const INNER = PAGE.width - EDGE * 2;
/** Where the wall curves into the floor, and where shoes stand. */
const HORIZON = 1500;
const LIST = { face: 'body', size: 46, width: INNER, maxLines: 3 } as const;
const ON_FLOOR = new Set<Slot>(['footwear', 'bag', 'accessory']);

/** The outfit on a clothes rail in a photo studio, under one lamp. */
async function draw(scene: Scene, isCover: boolean) {
  const { pieces } = scene;
  const { light, dark, ground, ink } = pickBackdrop(
    pieces.map(({ color }) => color),
    WALLS,
    scene.turn,
  );
  const title = fitTitle(scene.title, 'display', {
    width: INNER,
    maxSize: isCover ? 520 : 420,
    oneLine: 210,
    minSize: 150,
  });
  const leading = 0.84;
  const titleHeight = blockHeight(title, leading);
  const lines = isCover
    ? [shorten(scene.subtitle ?? '', 'body', 46, INNER)].filter(Boolean)
    : runningText(
        namedPieces(scene).map(({ name }) => name),
        LIST,
      );
  const size = isCover ? 46 : LIST.size;
  const listTop = PAGE.height - EDGE + 10 - (lines.length - 1) * 62;
  const all = pieces.map((_, i) => i);
  const onFloor = all.filter((i) => ON_FLOOR.has(pieces[i].slot));
  const hung = all
    .filter((i) => !onFloor.includes(i))
    .sort(
      (a, b) =>
        HANGING.indexOf(pieces[a].slot) - HANGING.indexOf(pieces[b].slot),
    );
  const rail = EDGE + titleHeight + (titleHeight ? 90 : 60);
  const ground0 = listTop - (lines.length ? 115 : 40);
  const frame = { left: 130, right: PAGE.width - 130 };

  let placed: Placed[];
  let under = '';
  let hangers = '';
  let rails: number[] = [];
  const usesRail = hung.length > 0 && !isPhotoLook(scene);
  if (usesRail) {
    const drop = onFloor.length ? ground0 - 200 : ground0 - 60;
    const rack = hangOnRails(
      pieces,
      hung,
      {
        x: frame.left + 50,
        y: rail,
        width: frame.right - frame.left - 100,
        height: drop - rail,
      },
      isCover ? 0.72 : 0.62,
    );
    ({ hangers, rails } = rack);
    placed = [
      ...rack.placed,
      ...stand(scene, onFloor, ground0, rack.scale, frame),
    ];
  } else {
    // Shoes and bags alone go near the floor.
    const top = isPhotoLook(scene) ? rail : Math.max(rail, ground0 - 950);
    ({ placed, under } = layOut(scene, {
      x: EDGE,
      y: top,
      width: INNER,
      height: ground0 - top,
    }));
  }
  const { layers } = await paintPieces(pieces, placed, {
    shadow: { blur: 40, offset: 34, opacity: 0.38, slant: 0.7 },
  });
  const post = (x: number) =>
    `<rect x="${x - 11}" y="${rail - 4}" width="22" height="${ground0 - rail - 10}" fill="url(#post)"/>` +
    `<rect x="${x - 60}" y="${ground0 - 22}" width="120" height="18" rx="9" fill="url(#rail)"/>`;
  const standing = placed
    .filter(({ index }) => usesRail && onFloor.includes(index))
    .map(
      ({ x, y, width, height }) =>
        `<ellipse cx="${x}" cy="${y + height / 2 - 6}" rx="${width * 0.52}" ry="26" fill="#000" opacity="0.5" filter="url(#soft)"/>`,
    )
    .join('');
  return [
    svgLayer(
      `<defs>${metal('#3b3a3a', '#9b9998', '#f3f1ef')}
      <radialGradient id="wall" cx="0.42" cy="0.3" r="0.8"><stop offset="0" stop-color="${light}"/><stop offset="0.5" stop-color="${ground}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
      <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${light}" stop-opacity="0"/><stop offset="0.3" stop-color="${light}" stop-opacity="0.75"/><stop offset="1" stop-color="${ground}" stop-opacity="0.6"/></linearGradient>
      <filter id="soft" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="16"/></filter></defs>` +
        rect(FULL_PAGE, 'url(#wall)') +
        rect(
          {
            x: 0,
            y: HORIZON,
            width: PAGE.width,
            height: PAGE.height - HORIZON,
          },
          'url(#floor)',
        ) +
        drawLines(title, {
          x: EDGE - title.size * 0.02,
          y: EDGE + title.size * 0.7,
          face: 'display',
          fill: ink,
          leading,
        }) +
        (usesRail
          ? `<ellipse cx="${PAGE.width / 2}" cy="${ground0 - 4}" rx="${PAGE.width * 0.42}" ry="22" fill="#000" opacity="0.28" filter="url(#soft)"/>` +
            post(frame.left) +
            post(frame.right) +
            rails
              .map(
                (y) =>
                  `<rect x="${frame.left - 40}" y="${y - RAIL_THICKNESS / 2}" width="${frame.right - frame.left + 80}" height="${RAIL_THICKNESS}" rx="10" fill="url(#rail)"/>`,
              )
              .join('') +
            hangers
          : '') +
        under +
        standing +
        lines
          .map((line, i) =>
            drawText(line, EDGE, listTop + i * 62, {
              face: 'body',
              size,
              fill: ink,
            }),
          )
          .join(''),
    ),
    ...layers,
    await filmGrain(),
  ];
}

/** Stand shoes and bags on the floor, spread out below the clothes. */
function stand(
  { pieces }: Scene,
  indexes: number[],
  ground: number,
  scale: number,
  frame: { left: number; right: number },
): Placed[] {
  const sizes = indexes.map((index) => realSize(pieces[index]));
  const total = sizes.reduce((sum, { width }) => sum + width, 0);
  const room = frame.right - frame.left - 80;
  const size = Math.min(Math.max(scale, 8.5), room / (total * 1.1), 11);
  const gap = (room - total * size) / (sizes.length + 1);
  let left = frame.left + 40 + gap;
  return sizes.map(({ width, height }, i): Placed => {
    const x = left + (width * size) / 2;
    left += width * size + gap;
    return {
      index: indexes[i],
      x,
      y: ground - (height * size) / 2 + 14,
      width: width * size,
      height: height * size,
      angle: 0,
    };
  });
}

export const studio: Style = {
  look: (scene) => draw(scene, false),
  cover: (scene) => draw(scene, true),
};
