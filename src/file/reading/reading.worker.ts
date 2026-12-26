import sharp from 'sharp';
import {
  type DownloadedModel,
  downloadModel,
  findClothes,
  findPerson,
  runModel,
} from '../cleanup/clothes-models';
import {
  coversCloth,
  cutOutPiece,
  drawPieces,
  type Grid,
  guessPieces,
  hasPieces,
} from '../cleanup/worn-clothes';
import type { SeenPerson } from '../cleanup/seen-people';
import type { ReadingMessage, ReadingRequest } from './photo-reader';

/**
 * Runs in its own process, started by PhotoReader, apart from the one that
 * cuts photos out: someone filling in the add form shouldn't have to wait for
 * a batch of photos to be cleaned up.
 */

/** LAION's CLIP ViT-B/32, the half that looks at images. MIT licence. */
const IMAGE_MODEL: DownloadedModel = {
  url: 'https://clip-as-service.s3.us-east-2.amazonaws.com/models-436c69702d61732d53657276696365/onnx/ViT-B-32-laion2b_e16/visual.onnx',
  sha256: '0685c0b2e6b9cdf6eff0d54fc99c42b284ffe3d39872a8ff5f675bcb13a09ed1',
  file: 'photo-reading.onnx',
};
const IMAGE_SIZE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const SPREAD = [0.26862954, 0.26130258, 0.27577711];
/** Plenty to recognise a garment, and quick to work with. */
const LARGEST_SIDE = 1024;
const HEARTBEAT_MS = 20_000;

const folder = process.env.MODEL_FOLDER!;
const send = (message: ReadingMessage) => process.send?.(message);
const ignoreDownload = () => undefined;

/** Down to the largest piece of clothing, if someone is wearing it. */
async function withoutPerson(
  photo: Buffer,
): Promise<{ photo: Buffer; person?: SeenPerson }> {
  const person = await findPerson(photo);
  if (!person.worn) return { photo };
  let seen: SeenPerson | undefined;
  let grid: Grid;
  try {
    grid = await findClothes(photo, folder, ignoreDownload);
    if (hasPieces(grid) && coversCloth(person, grid)) seen = { person, grid };
  } catch (err) {
    console.warn('Could not use the clothes model:', err);
    grid = guessPieces(person);
  }
  if (!hasPieces(grid)) return { photo };
  const { names, masks } = await drawPieces(photo, grid);
  const piece = await cutOutPiece(photo, masks, names[0]);
  return { photo: await sharp(piece).trim().toBuffer(), person: seen };
}

async function read({
  photo,
  piece,
}: ReadingRequest): Promise<{ seen: number[]; person?: SeenPerson }> {
  const model = await downloadModel(IMAGE_MODEL, folder, ignoreDownload);
  const small = await sharp(photo)
    .autoOrient()
    .resize(LARGEST_SIDE, LARGEST_SIDE, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .png({ compressionLevel: 1 })
    .toBuffer();
  const garment = piece ? { photo: small } : await withoutPerson(small);
  const data = await sharp(garment.photo)
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .resize(IMAGE_SIZE, IMAGE_SIZE, { fit: 'contain', background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer();
  const plane = IMAGE_SIZE ** 2;
  const pixels = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) {
      pixels[c * plane + i] = (data[i * 3 + c] / 255 - MEAN[c]) / SPREAD[c];
    }
  }
  const seen = await runModel(model, pixels, [1, 3, IMAGE_SIZE, IMAGE_SIZE]);
  return { seen: Array.from(seen), person: garment.person };
}

let queue = Promise.resolve();
let waiting = 0;

process.on('message', (request: ReadingRequest) => {
  waiting++;
  queue = queue
    .then(() => read(request))
    .then(
      (answer) => void send({ id: request.id, ...answer }),
      (err) => void send({ id: request.id, problem: String(err) }),
    )
    .finally(() => waiting--);
});
// Tells the app that a slow download is still going.
setInterval(() => waiting && send({ busy: true }), HEARTBEAT_MS);
// Never outlive the app.
process.on('disconnect', () => process.exit());
