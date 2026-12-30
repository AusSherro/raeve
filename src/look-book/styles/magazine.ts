import { findSpot } from '../labels';
import { drawText, shorten, textWidth } from '../lettering';
import { pickBackdrop } from '../look-colors';
import {
  blockHeight,
  drawLines,
  fitTitle,
  FULL_PAGE,
  isPhotoLook,
  labelOnPieces,
  labelPanels,
  layOut,
  namedPieces,
  paintPieces,
  rect,
  runningText,
  type Scene,
  type Style,
} from '../scene';
import { filmGrain, PAGE, svgLayer } from '../scenery';

const BACKDROPS = [
  { ground: '#e4573d', edge: '#c23a26', masthead: '#fff4e6', ink: '#fff4e6' },
  { ground: '#f1c6c4', edge: '#dfa19f', masthead: '#c4142b', ink: '#3a0d12' },
  { ground: '#2f56c4', edge: '#1c3a96', masthead: '#ffe9dc', ink: '#ffffff' },
  { ground: '#f2c13d', edge: '#dda11d', masthead: '#1d1a14', ink: '#1d1a14' },
  { ground: '#a9c7e8', edge: '#82a8d2', masthead: '#d2321e', ink: '#13233a' },
  { ground: '#17614b', edge: '#0c4636', masthead: '#f7c9d4', ink: '#fdeef0' },
];
const EDGE = 64;
const INNER = PAGE.width - EDGE * 2;
const SHADOW = { blur: 46, offset: 40, opacity: 0.32 };
const LINE = { face: 'italic', size: 66 } as const;

const LABEL = { face: 'italic', size: 60 } as const;

/** A front page: the title as the masthead, the clothes as the star. */
async function draw(scene: Scene, isCover: boolean) {
  const colors = pickBackdrop(
    scene.pieces.map(({ color }) => color),
    BACKDROPS,
    scene.turn,
  );
  const leading = 0.9;
  const title = fitTitle(scene.title, 'masthead', {
    width: INNER,
    maxSize: 520,
    oneLine: 165,
    minSize: 96,
  });
  const titleHeight = blockHeight(title, leading);
  // The clothes cover the foot of the masthead, but never enough to hide it.
  const top = title.lines.length
    ? EDGE + titleHeight + title.size * (isPhotoLook(scene) ? 0.3 : -0.06)
    : 50;
  const subtitle = shorten(scene.subtitle ?? '', 'italic', 72, INNER);
  const bottom = PAGE.height - (subtitle ? 190 : 50);
  const { placed, under, panels } = layOut(
    scene,
    { x: 10, y: top, width: PAGE.width - 20, height: bottom - top },
    { isCover },
  );
  const { layers, map } = await paintPieces(scene.pieces, placed, {
    shadow: SHADOW,
  });
  map.block({ x: 0, y: 0, width: PAGE.width, height: EDGE + titleHeight + 40 });
  let lines = '';
  const crowded: { index: number; name: string }[] = [];
  for (const { index, name } of panels ? [] : namedPieces(scene)) {
    const rows = runningText(
      name.split(' '),
      { ...LINE, width: 430, maxLines: 3 },
      ' ',
    );
    const width = Math.max(
      ...rows.map((row) => textWidth(row, LINE.face, LINE.size)),
    );
    const size = { width, height: rows.length * 58 + 22 };
    const area = {
      x: EDGE,
      y: top,
      width: INNER,
      height: PAGE.height - EDGE - top,
    };
    const spot = findSpot(map, index, size, area, { gap: 26, reach: 170 });
    if (!spot) {
      crowded.push({ index, name });
      continue;
    }
    lines += rect(
      { ...spot.box, height: 4 },
      colors.ink,
      'transform="translate(0 0)"',
    );
    rows.forEach((row, i) => {
      lines += drawText(row, spot.box.x, spot.box.y + 62 + i * 58, {
        ...LINE,
        fill: colors.ink,
      });
    });
  }
  return [
    svgLayer(
      `<defs><radialGradient id="g" cx="0.5" cy="0.42" r="0.85"><stop offset="0.25" stop-color="${colors.ground}"/><stop offset="1" stop-color="${colors.edge}"/></radialGradient></defs>` +
        rect(FULL_PAGE, 'url(#g)') +
        drawLines(title, {
          x: PAGE.width / 2,
          y: EDGE + title.size * 0.7,
          face: 'masthead',
          fill: colors.masthead,
          leading,
          anchor: 'middle',
        }) +
        under,
    ),
    ...layers,
    svgLayer(
      lines +
        labelOnPieces(map, crowded, LABEL) +
        (panels ? labelPanels(panels, namedPieces(scene), LABEL) : '') +
        drawText(subtitle, PAGE.width / 2, PAGE.height - 84, {
          face: 'italic',
          size: 72,
          fill: colors.ink,
          anchor: 'middle',
        }),
    ),
    await filmGrain(),
  ];
}

export const magazine: Style = {
  look: (scene) => draw(scene, false),
  cover: (scene) => draw(scene, true),
};
