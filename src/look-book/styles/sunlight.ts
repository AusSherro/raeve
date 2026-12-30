import { drawText, shorten } from '../lettering';
import { pickBackdrop } from '../look-colors';
import { hangOnRails, metal, RAIL_THICKNESS } from '../rail';
import {
  blockHeight,
  drawLines,
  FULL_PAGE,
  fitTitle,
  isPhotoLook,
  layOut,
  namedPieces,
  paintPieces,
  rect,
  runningText,
  type Scene,
  type Style,
  tile,
} from '../scene';
import { PAGE, svgLayer, texture, windowLight } from '../scenery';

const LINENS = [
  { ground: '#f0e7d8', ink: '#2b211a' },
  { ground: '#dda883', ink: '#25120b' },
  { ground: '#a9b597', ink: '#1d2415' },
  { ground: '#9db3c6', ink: '#101c28' },
];
const EDGE = 84;
const MAX_HUNG = 3;
const SUN_SHADOW = { blur: 13, offset: 24, opacity: 0.42, slant: -0.8 };
const LIST = { face: 'body', size: 46, width: PAGE.width - EDGE * 2 } as const;

/** Laid out on linen, with the sun coming in through a window. */
async function look(scene: Scene) {
  const { ground, ink } = pickBackdrop(
    scene.pieces.map(({ color }) => color),
    LINENS,
    scene.turn,
  );
  const title = fitTitle(scene.title, 'serif', {
    width: PAGE.width - EDGE * 2,
    maxSize: 190,
    oneLine: 120,
    minSize: 96,
  });
  const names = runningText(
    namedPieces(scene).map(({ name }) => name),
    { ...LIST, maxLines: 3 },
  );
  const listHeight = names.length * 62;
  const titleHeight = blockHeight(title, 0.92);
  const textHeight = titleHeight + listHeight + (names.length ? 24 : 0);
  // Every other page has its title at the top.
  const above = (scene.turn ?? 0) % 2 === 1;
  const textTop = above ? EDGE : PAGE.height - EDGE - textHeight;
  const room = PAGE.height - 90 - (textHeight ? textHeight + EDGE + 10 : 0);
  const { placed, under } = layOut(scene, {
    x: 30,
    y: above && textHeight ? textHeight + EDGE + 50 : 45,
    width: PAGE.width - 60,
    height: room,
  });
  const { layers } = await paintPieces(scene.pieces, placed, {
    shadow: SUN_SHADOW,
  });
  return [
    svgLayer(rect(FULL_PAGE, ground)),
    await texture('linen'),
    svgLayer(under),
    ...layers,
    await windowLight(
      textHeight ? { y: textTop, height: textHeight } : undefined,
    ),
    svgLayer(
      drawLines(title, {
        x: EDGE - title.size * 0.03,
        y: textTop + title.size * 0.7,
        face: 'serif',
        fill: ink,
        leading: 0.92,
      }) +
        names
          .map((line, i) =>
            drawText(
              line,
              EDGE,
              textTop + textHeight - (names.length - 1 - i) * 62,
              {
                ...LIST,
                fill: ink,
              },
            ),
          )
          .join(''),
    ),
  ];
}

/** A brass rail against a sunny wall. */
async function cover(scene: Scene) {
  const { ground, ink } = pickBackdrop(
    scene.pieces.map(({ color }) => color),
    LINENS,
    scene.turn,
  );
  const title = fitTitle(scene.title, 'serif', {
    width: PAGE.width - EDGE * 2,
    maxSize: 330,
    oneLine: 230,
    minSize: 130,
  });
  const subtitle = shorten(scene.subtitle ?? '', 'body', 46, LIST.width);
  const base = PAGE.height - EDGE;
  const titleBase = base - (subtitle ? 100 : 0);
  const top = titleBase - blockHeight(title, 0.86);
  const lettering = () =>
    svgLayer(
      drawLines(title, {
        x: EDGE - title.size * 0.03,
        y: top + title.size * 0.7,
        face: 'serif',
        fill: ink,
        leading: 0.86,
      }) +
        drawText(subtitle, EDGE, base, { face: 'body', size: 46, fill: ink }),
    );
  const rail = 110;
  const space = { x: 0, y: 30, width: PAGE.width, height: top - 90 };
  if (isPhotoLook(scene)) {
    const { placed, under } = tile(scene.pieces, space);
    const { layers } = await paintPieces(scene.pieces, placed, {
      shadow: SUN_SHADOW,
    });
    return [
      svgLayer(rect(FULL_PAGE, ground)),
      await texture('plaster'),
      svgLayer(under),
      ...layers,
      await windowLight({ y: top, height: base - top }),
      lettering(),
    ];
  }
  const { placed, hangers, rails } = hangOnRails(
    scene.pieces,
    // A few large pieces look better here than many small ones.
    scene.pieces.map((_, i) => i).slice(0, MAX_HUNG),
    // The ones at the ends may run off the page a little.
    { x: -40, y: rail, width: PAGE.width + 80, height: top - 80 - rail },
    0.52,
  );
  const { layers } = await paintPieces(scene.pieces, placed, {
    shadow: { ...SUN_SHADOW, blur: 20, offset: 46, slant: -0.9 },
  });
  return [
    svgLayer(rect(FULL_PAGE, ground)),
    await texture('plaster'),
    svgLayer(
      `<defs>${metal('#7a5620', '#c19648', '#f7dfa4')}</defs>` +
        rails
          .map(
            (y) =>
              `<rect y="${y + 34}" width="${PAGE.width}" height="${RAIL_THICKNESS}" fill="#241a12" opacity="0.28"/>` +
              `<rect y="${y - RAIL_THICKNESS / 2}" width="${PAGE.width}" height="${RAIL_THICKNESS}" fill="url(#rail)"/>`,
          )
          .join('') +
        hangers,
    ),
    ...layers,
    await windowLight({ y: top, height: base - top }),
    lettering(),
  ];
}

export const sunlight: Style = { look, cover };
