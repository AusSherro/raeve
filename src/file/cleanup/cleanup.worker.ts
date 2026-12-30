import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import type { FoundAccessories } from './accessories';
import {
  cutOutGarment,
  findAccessories,
  findClothes,
  findPerson,
} from './clothes-models';
import { freshenCutout } from './freshen-cutout';
import type {
  CleanupMessage,
  CleanupRequest,
  CleanupResult,
} from './photo-cleaner';
import {
  cutOutPiece,
  drawPieces,
  type Grid,
  guessPieces,
  hasPieces,
} from './worn-clothes';

/**
 * Runs in its own process, started by PhotoCleaner. Cutting out a photo needs
 * one to three gigabytes of memory and several seconds of processor time, which
 * would otherwise freeze the app.
 */
type RemoveBackground =
  typeof import('@imgly/background-removal-node').removeBackground;

const MODEL_FOLDER = dirname(require.resolve('@imgly/background-removal-node'));

/** Also steps in when the best model can't be used. */
const IMGLY_MODEL =
  process.env.CLEANUP_MODEL === 'best'
    ? 'medium'
    : (process.env.CLEANUP_MODEL as 'small' | 'medium' | 'large');

const send = (message: CleanupMessage) => process.send?.(message);

const loading: Promise<RemoveBackground | undefined> =
  process.env.CLEANUP_MODEL === 'off'
    ? Promise.resolve(undefined)
    : import('@imgly/background-removal-node').then(
        (module) => module.removeBackground,
        (err) => {
          console.warn('Background removal does not run here:', err);
          return undefined;
        },
      );

/** How long each step of the current photo took, in milliseconds. */
let took: Record<string, number> = {};

async function time<T>(step: string, work: Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await work;
  } finally {
    took[step] = Math.round(performance.now() - start);
  }
}

async function cutOut(photo: Buffer, id: number): Promise<Buffer> {
  if (process.env.CLEANUP_MODEL === 'best') {
    try {
      return await cutOutGarment(photo, process.env.MODEL_FOLDER!, () =>
        send({ type: 'downloading', id, what: 'cut-out model (973 MB)' }),
      );
    } catch (err) {
      console.warn('Could not use the best cut-out model:', err);
    }
  }
  const removeBackground = await loading;
  if (!removeBackground) throw new Error('Background removal is unavailable');
  const { format } = await sharp(photo).metadata();
  const blob = await removeBackground(
    new Blob([new Uint8Array(photo)], { type: `image/${format}` }),
    {
      // The default depends on the folder the app was started from.
      publicPath: `${pathToFileURL(MODEL_FOLDER).href}/`,
      model: IMGLY_MODEL,
      output: { format: 'image/webp', quality: 0.92 },
    },
  );
  return Buffer.from(await blob.arrayBuffer());
}

/** Which clothes are worn in the photo, or null if it isn't of a person. */
async function lookForClothes(
  photo: Buffer,
  { id, worn, seen }: CleanupRequest,
): Promise<WornClothes | null> {
  if (worn === false) return null;
  const person = seen?.person ?? (await time('person', findPerson(photo)));
  if (!person.worn && !worn) return null;
  let grid: Grid;
  try {
    grid =
      seen?.grid ??
      (await time(
        'clothes',
        findClothes(photo, process.env.MODEL_FOLDER!, () =>
          send({ type: 'downloading', id, what: 'clothes model (176 MB)' }),
        ),
      ));
  } catch (err) {
    console.warn('Could not use the clothes model:', err);
    grid = guessPieces(person);
  }
  if (!hasPieces(grid)) grid = guessPieces(person);
  const accessories = await time(
    'accessories',
    findAccessories(photo, person.around),
  ).catch((err) => {
    console.warn('Could not look for shoes, bags and hats:', err);
    return undefined;
  });
  return { grid, accessories, certain: !!worn || person.face };
}

interface WornClothes {
  grid: Grid;
  accessories?: FoundAccessories;
  /** False when the "person" may be a hand, or cloth in the colour of skin. */
  certain: boolean;
}

async function cleanPhoto(request: CleanupRequest): Promise<CleanupResult> {
  const photo = Buffer.from(request.photo);
  if (request.masks && request.piece) {
    const cutout = await cutOutPiece(
      photo,
      Buffer.from(request.masks),
      request.piece,
    );
    return { cutout, fresh: await freshenCutout(cutout, photo, true) };
  }
  if (request.cutout) {
    const cutout = Buffer.from(request.cutout);
    const fresh = await freshenCutout(cutout, photo, request.chosen);
    return { cutout, fresh };
  }
  const cutout = await time('background', cutOut(photo, request.id));
  const clothes = await lookForClothes(photo, request).catch((err) => {
    console.warn('Could not look for a person:', err);
    return null;
  });
  if (
    clothes &&
    (hasPieces(clothes.grid) || clothes.accessories?.masks.length)
  ) {
    const { grid, accessories } = clothes;
    const worn = await time(
      'masks',
      drawPieces(photo, grid, cutout, accessories),
    );
    return { cutout, fresh: null, worn };
  }
  return {
    cutout,
    fresh: await freshenCutout(cutout, photo),
    person: clothes?.certain,
  };
}

async function clean(request: CleanupRequest): Promise<void> {
  const { id } = request;
  took = {};
  try {
    const result = await time('total', cleanPhoto(request));
    send({ type: 'done', id, took, ...result });
  } catch (err) {
    send({ type: 'failed', id, reason: String(err) });
  }
}

process.on('message', (request: CleanupRequest) => void clean(request));
// Never outlive the app.
process.on('disconnect', () => process.exit());
void loading.then((model) => send({ type: 'ready', canCutOut: !!model }));
