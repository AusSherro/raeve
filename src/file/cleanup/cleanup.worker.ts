import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { freshenCutout } from './freshen-cutout';
import type { CleanupMessage, CleanupRequest } from './photo-cleaner';

/**
 * Runs in its own process, started by PhotoCleaner. Cutting out a photo needs
 * about a gigabyte of memory and several seconds of processor time, which
 * would otherwise freeze the app.
 */
type RemoveBackground =
  typeof import('@imgly/background-removal-node').removeBackground;

const MODEL_FOLDER = dirname(require.resolve('@imgly/background-removal-node'));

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

async function cutOut(photo: Uint8Array): Promise<Buffer> {
  const removeBackground = await loading;
  if (!removeBackground) throw new Error('Background removal is unavailable');
  const { format } = await sharp(photo).metadata();
  const blob = await removeBackground(
    new Blob([new Uint8Array(photo)], { type: `image/${format}` }),
    {
      // The default depends on the folder the app was started from.
      publicPath: `${pathToFileURL(MODEL_FOLDER).href}/`,
      model: process.env.CLEANUP_MODEL as 'small' | 'medium' | 'large',
      output: { format: 'image/webp', quality: 0.92 },
    },
  );
  return Buffer.from(await blob.arrayBuffer());
}

async function clean({ id, photo, cutout }: CleanupRequest): Promise<void> {
  try {
    const cut = cutout ? Buffer.from(cutout) : await cutOut(photo);
    const fresh = await freshenCutout(cut, Buffer.from(photo));
    send({ type: 'done', id, cutout: cut, fresh });
  } catch (err) {
    send({ type: 'failed', id, reason: String(err) });
  }
}

process.on('message', (request: CleanupRequest) => void clean(request));
// Never outlive the app.
process.on('disconnect', () => process.exit());
void loading.then((model) => send({ type: 'ready', canCutOut: !!model }));
