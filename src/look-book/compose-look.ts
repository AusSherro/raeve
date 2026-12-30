import sharp from 'sharp';
import { PAPER } from './look-colors';
import { type LookGarment, type Piece, preparePiece } from './pieces';
import type { Layers, Scene, Style } from './scene';
import { PAGE } from './scenery';
import { closeups } from './styles/closeups';
import { magazine } from './styles/magazine';
import { pop } from './styles/pop';
import { scrapbook } from './styles/scrapbook';
import { studio } from './styles/studio';
import { sunlight } from './styles/sunlight';

const STYLES = { sunlight, magazine, scrapbook, studio, closeups, pop };
export type LookStyle = keyof typeof STYLES;
export const LOOK_STYLES = Object.keys(STYLES) as LookStyle[];

export interface LookPage extends Omit<Scene, 'pieces'> {
  style: LookStyle;
}

/** Turn an outfit into one styled picture. Returns a JPEG without metadata. */
export const composeLook = (garments: LookGarment[], page: LookPage) =>
  compose(garments, page, STYLES[page.style].look);

/** The front of a look book, with one piece from each outfit. */
export const composeCover = (garments: LookGarment[], page: LookPage) =>
  compose(garments, page, STYLES[page.style].cover);

async function compose(
  garments: LookGarment[],
  page: LookPage,
  draw: Style['look'],
): Promise<Buffer> {
  const pieces: Piece[] = [];
  // One after another, because every photo takes a lot of memory
  for (const garment of garments) pieces.push(await preparePiece(garment));
  const layers: Layers = await draw({ ...page, pieces });
  const picture = await sharp({
    create: { ...PAGE, channels: 3, background: PAPER },
  })
    .composite(layers)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return sharp(picture.data, { raw: picture.info })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
    .toBuffer();
}
