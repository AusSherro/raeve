import sharp from 'sharp';
import {
  arrange,
  type Box,
  divide,
  type Placed,
  realSize,
  type Size,
} from './arrange';
import {
  CAP_HEIGHT,
  drawText,
  type Face,
  fitText,
  type FittedText,
  shorten,
  textWidth,
} from './lettering';
import {
  accentHue,
  INK,
  isDark,
  oklchToHex,
  panelColors,
  PAPER,
  TAPE,
} from './look-colors';
import { paintPiece, type Shadow } from './paint';
import { type LookGarment, type Piece, preparePiece } from './pieces';

export const LOOK_STYLES = [
  'flatlay',
  'magazine',
  'stickers',
  'blocks',
] as const;
export type LookStyle = (typeof LOOK_STYLES)[number];

export interface LookPage {
  style: LookStyle;
  /** Left out when empty, which gives the clothes more room. */
  title?: string;
  /** Whether to list what the pieces are. */
  captions?: boolean;
  /** Small sign-off in a corner. */
  brandName: string;
}

export interface CoverPage extends LookPage {
  subtitle?: string;
}

/** Portrait 4:5, the tallest shape every photo app shows without cropping. */
export const PAGE: Size = { width: 1620, height: 2025 };
const MARGIN = 90;
const INNER = PAGE.width - MARGIN * 2;
const WALL = '#dfe8dc';
const MAT = '#1d4334';
const MAX_CAPTIONS = 8;
const SOFT_SHADOW: Shadow = { blur: 34, offset: 26, opacity: 0.3 };
const STICKER_SHADOW: Shadow = { blur: 16, offset: 12, opacity: 0.4 };

/** What a page looks like apart from the clothes. */
interface Design {
  under: string;
  over?: string;
  placed: Placed[];
  shadow: Shadow;
  outline?: number;
}

/** Turn an outfit into one styled picture. Returns a JPEG without metadata. */
export async function composeLook(
  garments: LookGarment[],
  page: LookPage,
): Promise<Buffer> {
  const pieces = await prepareAll(garments);
  return render(DESIGNS[page.style](pieces, page), pieces);
}

/** The front of a look book: one piece from each outfit, on a rail. */
export async function composeCover(
  garments: LookGarment[],
  page: CoverPage,
): Promise<Buffer> {
  const pieces = await prepareAll(garments);
  return render(designCover(pieces, page), pieces);
}

/** One after another, because every photo takes a lot of memory. */
async function prepareAll(garments: LookGarment[]): Promise<Piece[]> {
  const pieces: Piece[] = [];
  for (const garment of garments) pieces.push(await preparePiece(garment));
  return pieces;
}

async function render(design: Design, pieces: Piece[]): Promise<Buffer> {
  const layers: sharp.OverlayOptions[] = [];
  for (const placed of design.placed) {
    const piece = pieces[placed.index];
    const image =
      piece.kind === 'photo' ? await framePhoto(piece.image) : piece.image;
    layers.push(
      ...(await paintPiece(image, placed, PAGE, {
        shadow: design.shadow,
        // Prints and tags have an edge of their own.
        outline: piece.kind === 'cutout' ? design.outline : undefined,
      })),
    );
  }
  if (design.over) layers.push({ input: svg(design.over), left: 0, top: 0 });
  const picture = await sharp(svg(design.under))
    .composite(layers)
    .png({ compressionLevel: 0 })
    .toBuffer();
  return sharp(picture)
    .flatten({ background: PAPER })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
    .toBuffer();
}

function svg(content: string): Buffer {
  const { width, height } = PAGE;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`,
  );
}

const rect = (box: Box, fill: string) =>
  `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="${fill}"/>`;

const FULL_PAGE: Box = { x: 0, y: 0, ...PAGE };

/** An ordinary photo becomes a print with a white edge. */
async function framePhoto(image: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(image).metadata();
  const edge = Math.round(Math.min(width, height) * 0.045);
  return sharp(image)
    .extend({
      top: edge,
      bottom: edge,
      left: edge,
      right: edge,
      background: PAPER,
    })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

interface Column {
  x: number;
  width: number;
  /** Baseline of the first line. */
  y: number;
}

function drawLines(
  { lines, size }: FittedText,
  look: { x: number; y: number; face: Face; fill: string; leading: number },
): string {
  return lines
    .map((line, i) =>
      drawText(line, look.x, look.y + i * size * look.leading, {
        face: look.face,
        size,
        fill: look.fill,
      }),
    )
    .join('');
}

function listCaptions(pieces: Piece[], page: LookPage): string[] {
  if (!page.captions) return [];
  // A swing tag says its name already.
  const named = pieces.filter((piece) => piece.kind !== 'tag');
  return [
    ...new Set(named.map((piece) => piece.caption).filter(Boolean)),
  ].slice(0, MAX_CAPTIONS);
}

function drawCaptions(
  captions: string[],
  column: Column,
  look: { face: Face; size: number; leading: number; fill: string },
): string {
  return captions
    .map((caption, i) =>
      drawText(
        shorten(caption, look.face, look.size, column.width),
        column.x,
        column.y + i * look.leading,
        look,
      ),
    )
    .join('');
}

const signature = (brandName: string, fill: string, y: number) =>
  drawText(brandName, PAGE.width - MARGIN, y, {
    face: 'display',
    size: 52,
    fill,
    anchor: 'end',
  });

/** Clothes laid out on a pale floor, with the title large underneath. */
function designFlatlay(pieces: Piece[], page: LookPage): Design {
  const captions = listCaptions(pieces, page);
  const titleWidth = captions.length ? INNER * 0.56 : INNER * 0.82;
  const title = fitText(page.title ?? '', 'display', {
    width: titleWidth,
    maxLines: 2,
    maxSize: 250,
    minSize: 90,
  });
  const leading = 0.86;
  const base = PAGE.height - MARGIN;
  const titleHeight = title.lines.length
    ? title.size * (CAP_HEIGHT + (title.lines.length - 1) * leading)
    : 0;
  const listHeight = captions.length * 50 + 40;
  const footer = Math.max(titleHeight, captions.length ? listHeight + 40 : 52);
  const listX = title.lines.length ? MARGIN + INNER * 0.62 : MARGIN;
  return {
    under:
      rect(FULL_PAGE, WALL) +
      drawLines(title, {
        x: MARGIN,
        y: base - titleHeight + title.size * CAP_HEIGHT,
        face: 'display',
        fill: INK,
        leading,
      }) +
      drawCaptions(
        captions,
        {
          x: listX,
          width: PAGE.width - MARGIN - listX,
          y: base - footer + 32,
        },
        { face: 'body', size: 38, leading: 50, fill: INK },
      ) +
      signature(page.brandName, INK, base),
    placed: arrange(pieces, {
      x: MARGIN,
      y: MARGIN,
      width: INNER,
      height: base - footer - 80 - MARGIN,
    }),
    shadow: SOFT_SHADOW,
  };
}

/** A magazine page: the clothes stand in front of a huge serif title. */
function designMagazine(pieces: Piece[], page: LookPage): Design {
  const accent = accentHue(pieces.map((piece) => piece.color));
  const tone = (l: number, c: number) =>
    oklchToHex({ l, c: Math.min(accent.c, c), h: accent.h });
  const ground = tone(0.87, 0.055);
  const text = tone(0.3, 0.09);
  const captions = listCaptions(pieces, page);
  const space = { width: INNER, maxSize: 440, minSize: 210 };
  const oneLine = fitText(page.title ?? '', 'serif', { ...space, maxLines: 1 });
  const title = oneLine.lines[0]?.endsWith('…')
    ? fitText(page.title ?? '', 'serif', {
        width: INNER,
        maxLines: 2,
        maxSize: 280,
        minSize: 130,
      })
    : oneLine;
  const leading = 0.82;
  const firstLine = MARGIN + title.size * CAP_HEIGHT;
  const lastLine =
    firstLine + Math.max(title.lines.length - 1, 0) * title.size * leading;
  // The clothes cover the foot of the title, but never enough to hide it.
  const top = title.lines.length ? lastLine - title.size * 0.24 : MARGIN;
  const rows = Math.ceil(captions.length / 2);
  const base = PAGE.height - MARGIN;
  const bottom = base - Math.max(rows * 56, 56) - 50;
  const column = (INNER - 260) / 2;
  return {
    under:
      rect(FULL_PAGE, ground) +
      drawLines(title, {
        x: MARGIN - title.size * 0.03,
        y: firstLine,
        face: 'serif',
        fill: text,
        leading,
      }) +
      [captions.slice(0, rows), captions.slice(rows)]
        .map((list, i) =>
          drawCaptions(
            list,
            {
              x: MARGIN + i * column,
              width: column - 40,
              y: base - (rows - 1) * 56,
            },
            { face: 'italic', size: 48, leading: 56, fill: text },
          ),
        )
        .join('') +
      signature(page.brandName, text, base),
    placed: arrange(pieces, {
      x: MARGIN * 0.7,
      y: top,
      width: PAGE.width - MARGIN * 1.4,
      height: bottom - top,
    }),
    shadow: { ...SOFT_SHADOW, blur: 44, offset: 34 },
  };
}

/** Cut-out stickers on a dressmaker's cutting mat. */
function designStickers(pieces: Piece[], page: LookPage): Design {
  const captions = listCaptions(pieces, page);
  const title = fitText(page.title ?? '', 'display', {
    width: INNER * 0.8,
    maxLines: 1,
    maxSize: 170,
    minSize: 84,
  });
  const text = title.lines[0] ?? '';
  const stripWidth = textWidth(text, 'display', title.size) + 110;
  const stripHeight = title.size * 1.15;
  const base = PAGE.height - MARGIN;
  const rows = Math.ceil(captions.length / 2);
  const listTop = captions.length ? base - (rows - 1) * 52 : base;
  const stripTop = listTop - (captions.length ? 62 : 0) - stripHeight;
  const bottom = text ? stripTop - 50 : listTop - 80;
  const column = (INNER - 220) / 2;
  const pale = '#dce9df';
  return {
    under: rect(FULL_PAGE, MAT) + drawMat(),
    over:
      (text
        ? `<g transform="rotate(-2 ${MARGIN} ${stripTop + stripHeight})">${rect(
            {
              x: MARGIN - 20,
              y: stripTop,
              width: stripWidth,
              height: stripHeight,
            },
            TAPE,
          )}${drawText(
            text,
            MARGIN + 35,
            stripTop + stripHeight / 2 + (title.size * CAP_HEIGHT) / 2,
            { face: 'display', size: title.size, fill: INK },
          )}</g>`
        : '') +
      [captions.slice(0, rows), captions.slice(rows)]
        .map((list, i) =>
          drawCaptions(
            list,
            { x: MARGIN + i * column, width: column - 40, y: listTop },
            { face: 'body', size: 38, leading: 52, fill: pale },
          ),
        )
        .join('') +
      signature(page.brandName, pale, base),
    placed: arrange(
      pieces,
      { x: MARGIN, y: MARGIN, width: INNER, height: bottom - MARGIN },
      1.7,
    ),
    shadow: STICKER_SHADOW,
    outline: 13,
  };
}

/** Grid lines, with every fifth one heavier. */
function drawMat(): string {
  const step = 54;
  let fine = '';
  let heavy = '';
  for (let i = 1; i * step < PAGE.height; i++) {
    const line =
      `M0 ${i * step}H${PAGE.width}` +
      (i * step < PAGE.width ? `M${i * step} 0V${PAGE.height}` : '');
    if (i % 5) fine += line;
    else heavy += line;
  }
  return `<g fill="none" stroke="#a9cdb8"><path d="${fine}" stroke-opacity="0.1" stroke-width="2"/><path d="${heavy}" stroke-opacity="0.24" stroke-width="3"/></g>`;
}

/** One panel of colour per piece, picked to suit it. */
function designBlocks(pieces: Piece[], page: LookPage): Design {
  const accent = accentHue(pieces.map((piece) => piece.color));
  const title = fitText(page.title ?? '', 'display', {
    width: INNER - 200,
    maxLines: 1,
    maxSize: 230,
    minSize: 90,
  });
  const band = title.lines.length ? title.size * CAP_HEIGHT + 110 : 110;
  const area = { ...FULL_PAGE, height: Math.round(PAGE.height - band) };
  const panels = divide(pieces, area);
  const fills = panelColors(
    pieces.map((piece) => piece.color),
    accent,
  );
  let under = rect(FULL_PAGE, INK);
  const placed = panels.map((panel, index): Placed => {
    const piece = pieces[index];
    const fill = fills[index];
    under += rect(panel, fill);
    const showName =
      page.captions && piece.caption !== '' && piece.kind !== 'tag';
    if (showName) {
      under += drawText(
        shorten(piece.caption, 'body', 36, panel.width - 80),
        panel.x + 40,
        panel.y + panel.height - 38,
        { face: 'body', size: 36, fill: isDark(fill) ? PAPER : INK },
      );
    }
    const inset = Math.min(panel.width, panel.height) * 0.08;
    const room = {
      width: panel.width - inset * 2,
      height: panel.height - inset * 2 - (showName ? 50 : 0),
    };
    const real = realSize(piece);
    const scale = Math.min(room.width / real.width, room.height / real.height);
    return {
      index,
      x: panel.x + panel.width / 2,
      y: panel.y + inset + room.height / 2,
      width: real.width * scale,
      height: real.height * scale,
      angle: 0,
    };
  });
  const base = PAGE.height - 55;
  return {
    under:
      under +
      drawLines(title, {
        x: 60,
        y: base,
        face: 'display',
        fill: TAPE,
        leading: 1,
      }) +
      signature(page.brandName, PAPER, base),
    placed,
    shadow: { ...SOFT_SHADOW, blur: 28, offset: 20 },
  };
}

const DESIGNS: Record<LookStyle, (pieces: Piece[], page: LookPage) => Design> =
  {
    flatlay: designFlatlay,
    magazine: designMagazine,
    stickers: designStickers,
    blocks: designBlocks,
  };

function coverColors(style: LookStyle, pieces: Piece[]) {
  switch (style) {
    case 'magazine': {
      const accent = accentHue(pieces.map((piece) => piece.color));
      const tone = (l: number, c: number) =>
        oklchToHex({ l, c: Math.min(accent.c, c), h: accent.h });
      return { ground: tone(0.87, 0.055), text: tone(0.3, 0.09) };
    }
    case 'stickers':
      return { ground: MAT, text: PAPER };
    case 'blocks':
      return { ground: TAPE, text: INK };
    default:
      return { ground: WALL, text: INK };
  }
}

function designCover(pieces: Piece[], page: CoverPage): Design {
  const { ground, text } = coverColors(page.style, pieces);
  const face = page.style === 'magazine' ? 'serif' : 'display';
  const title = fitText(page.title ?? '', face, {
    width: INNER,
    maxLines: 2,
    maxSize: 380,
    minSize: 120,
  });
  const leading = 0.84;
  const base = PAGE.height - MARGIN;
  const subtitle = shorten(page.subtitle ?? '', 'body', 44, INNER - 220);
  const lastLine = base - (subtitle === '' ? 0 : 130);
  const firstLine =
    lastLine - Math.max(title.lines.length - 1, 0) * title.size * leading;
  const railY = 150;
  const { placed, hangers } = hangPieces(pieces, {
    railY,
    height: firstLine - title.size * CAP_HEIGHT - 90 - railY,
    color: text,
  });
  return {
    under:
      rect(FULL_PAGE, ground) +
      (page.style === 'stickers' ? drawMat() : '') +
      RAIL_SHADES +
      `<rect y="${railY - 16}" width="${PAGE.width}" height="32" fill="url(#rail)"/>` +
      hangers +
      drawLines(title, { x: MARGIN, y: firstLine, face, fill: text, leading }) +
      drawText(subtitle, MARGIN, base, { face: 'body', size: 44, fill: text }) +
      signature(page.brandName, text, base),
    placed,
    shadow: SOFT_SHADOW,
    outline: page.style === 'stickers' ? 11 : undefined,
  };
}

const RAIL_SHADES = `<linearGradient id="rail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d7468"/><stop offset="0.28" stop-color="#f4f8f2"/><stop offset="0.48" stop-color="#cdd8cf"/><stop offset="0.82" stop-color="#6b8276"/><stop offset="1" stop-color="#42574b"/></linearGradient>`;
/** How far below the rail a hanger's shoulders are. */
const HOOK = 118;

/** Hang pieces side by side, as large as they fit, with a little overlap. */
function hangPieces(
  pieces: Piece[],
  rail: { railY: number; height: number; color: string },
): { placed: Placed[]; hangers: string } {
  const sizes = pieces.map(realSize);
  const tallest = Math.max(1, ...sizes.map(({ height }) => height));
  const spanAt = (reach: number) =>
    sizes.reduce(
      (sum, { width }, i) => sum + width * (i < sizes.length - 1 ? reach : 1),
      0,
    );
  const scaleAt = (reach: number) =>
    Math.min(
      (PAGE.width - MARGIN) / (spanAt(reach) || 1),
      (rail.height - HOOK) / tallest,
    );
  // Crowd the rail only as far as it lets the clothes be larger.
  const reach = [0.95, 0.85, 0.75, 0.65, 0.55].reduce((best, next) =>
    scaleAt(next) > scaleAt(best) * 1.01 ? next : best,
  );
  const span = spanAt(reach);
  const scale = scaleAt(reach);
  let left = (PAGE.width - span * scale) / 2;
  let hangers = '';
  const placed = sizes.map((size, index): Placed => {
    const width = size.width * scale;
    const height = size.height * scale;
    const x = left + width / 2;
    left += width * reach;
    const shoulders = Math.min(width * 0.2, 130);
    const y = rail.railY + HOOK;
    hangers += `<path d="M${x - 22} ${rail.railY - 14}a22 22 0 1 1 34 22c-8 6-12 10-12 22v${HOOK - 50}L${x - shoulders} ${y + 54}M${x} ${y - 14}L${x + shoulders} ${y + 54}" fill="none" stroke="${rail.color}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`;
    return { index, x, y: y + height / 2, width, height, angle: 0 };
  });
  return { placed, hangers };
}
