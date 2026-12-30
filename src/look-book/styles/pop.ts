import { findSpot } from '../labels';
import { drawText, fitText, shorten, textWidth } from '../lettering';
import { pickBackdrop } from '../look-colors';
import {
  FULL_PAGE,
  chip,
  chipSize,
  isPhotoLook,
  labelOnPieces,
  labelPanels,
  layOut,
  namedPieces,
  paintPieces,
  rect,
  type Scene,
  type Style,
} from '../scene';
import { PAGE, svgLayer } from '../scenery';

const INKED = '#17130f';
const PALETTES = [
  { ground: '#ff5a36', shape: '#ffc928', dots: '#d93a1c', text: '#fff7e8' },
  { ground: '#2b4bff', shape: '#ff8fc7', dots: '#1733c9', text: '#fff7e8' },
  { ground: '#ff9ecb', shape: '#e8341c', dots: '#f277b0', text: '#17130f' },
  { ground: '#ffc928', shape: '#2b62ff', dots: '#f0ad00', text: '#17130f' },
  { ground: '#12a066', shape: '#ffb3d6', dots: '#0b7f4f', text: '#fff7e8' },
];
const SUBTITLE = { face: 'loud', size: 40, border: INKED } as const;
const LABEL = { face: 'body', size: 44, border: INKED } as const;

/** Dots that shrink away from one corner, like cheap colour printing. */
function halftone(fill: string): string {
  const step = 34;
  let dots = '';
  for (let row = 0; row * step < PAGE.height + step; row++) {
    for (let column = 0; column * step < PAGE.width + step; column++) {
      const x = column * step + (row % 2 ? step / 2 : 0);
      const y = row * step * 0.87;
      const far = Math.hypot(x - PAGE.width, y) / 2100;
      const r = 17 * (1 - far * 1.15);
      if (r > 1.5) {
        dots += `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
      }
    }
  }
  return `<path d="${dots}" fill="${fill}"/>`;
}

function burst(x: number, y: number, radius: number, fill: string): string {
  const points = 18;
  const path = Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 ? radius * 0.8 : radius;
    const angle = (i * Math.PI) / points;
    return `${(x + Math.cos(angle) * r).toFixed(1)} ${(y + Math.sin(angle) * r).toFixed(1)}`;
  });
  return `<path d="M${path.join('L')}Z" fill="${fill}"/>`;
}

/** A gig poster: loud colours, a burst and the title shouted. */
async function draw(scene: Scene, isCover: boolean) {
  const colors = pickBackdrop(
    scene.pieces.map(({ color }) => color),
    PALETTES,
    scene.turn,
  );
  const width = PAGE.width - 100;
  const title = fitText(scene.title ?? '', 'loud', {
    width,
    maxLines: 2,
    maxSize: 330,
    minSize: 70,
  });
  // Every line as wide as the page, like a wood type poster
  const lines = title.lines.map((text) => {
    const size = Math.min(
      (width / textWidth(text, 'loud', 100)) * 100,
      title.lines.length > 1 ? 300 : 360,
    );
    return { text, size };
  });
  const subtitle = shorten(
    scene.subtitle ?? '',
    SUBTITLE.face,
    SUBTITLE.size,
    width - 60,
  );
  const subtitleSize = chipSize(subtitle, SUBTITLE);
  let y = 56;
  let letters = '';
  for (const { text, size } of lines) {
    y += size * 0.72;
    letters += drawText(text, PAGE.width / 2, y, {
      face: 'loud',
      size,
      fill: colors.text,
      anchor: 'middle',
    });
    y += 34;
  }
  const last = lines.at(-1);
  const top = last
    ? y - 34 + last.size * (isPhotoLook(scene) ? 0.3 : -0.24)
    : 60;
  const bottom = PAGE.height - (subtitle ? 150 : 60);
  const { placed, under, panels } = layOut(
    scene,
    {
      x: 60,
      y: top,
      width: PAGE.width - 120,
      height: bottom - top,
    },
    {
      tilt: 1.6,
      isCover,
    },
  );
  const { layers, map } = await paintPieces(scene.pieces, placed, {
    shadow: { blur: 0, offset: 20, opacity: 1, slant: 0.9, solid: INKED },
    outline: 13,
  });
  map.block({ x: 0, y: 0, width: PAGE.width, height: y });
  let labels = '';
  const crowded: { index: number; name: string }[] = [];
  const area = {
    x: 50,
    y,
    width: PAGE.width - 100,
    height: PAGE.height - 50 - y,
  };
  for (const { index, name } of panels ? [] : namedPieces(scene)) {
    const text = shorten(name, LABEL.face, LABEL.size, 520);
    const size = chipSize(text, LABEL);
    const spot = findSpot(map, index, size, area, { gap: 10, reach: 260 });
    if (!spot) {
      crowded.push({ index, name });
      continue;
    }
    labels += chip(text, spot.box, LABEL);
  }
  labels += panels
    ? labelPanels(panels, namedPieces(scene), LABEL)
    : labelOnPieces(map, crowded, LABEL);
  return [
    svgLayer(
      rect(FULL_PAGE, colors.ground) +
        halftone(colors.dots) +
        burst(PAGE.width / 2, (top + bottom) / 2 + 40, 800, colors.shape) +
        letters +
        under,
    ),
    ...layers,
    svgLayer(
      labels +
        (subtitle
          ? chip(
              subtitle,
              {
                x: (PAGE.width - subtitleSize.width) / 2,
                y: PAGE.height - 50 - subtitleSize.height,
                ...subtitleSize,
              },
              SUBTITLE,
            )
          : ''),
    ),
  ];
}

export const pop: Style = {
  look: (scene) => draw(scene, false),
  cover: (scene) => draw(scene, true),
};
