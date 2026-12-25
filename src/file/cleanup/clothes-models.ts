import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, mkdir, rename, rm } from 'node:fs/promises';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import type { InferenceSession, Tensor } from 'onnxruntime-common';
import sharp from 'sharp';
import {
  ACCESSORIES_SIZE,
  type FoundAccessories,
  placeRegion,
  readAccessories,
  type Region,
} from './accessories';
import {
  CLOTHES_SIZE,
  PERSON_SIZE,
  type PersonLabels,
  readClothes,
  readPerson,
} from './worn-clothes';

const PERSON_MODEL = join(process.cwd(), 'models', 'person-segmentation.onnx');
const ACCESSORIES_MODEL = join(process.cwd(), 'models', 'accessories.onnx');
/** A model that is too large to come with the app. */
export interface DownloadedModel {
  url: string;
  sha256: string;
  file: string;
}

const CLOTHES_MODEL: DownloadedModel = {
  url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net_cloth_seg.onnx',
  sha256: '6d2cbc27bfbdc989e1fd325656d65902ecc6a3ccbe94b2d3655ec114efcb128e',
  file: 'clothes-segmentation.onnx',
};

const sessions = new Map<string, Promise<InferenceSession>>();

/** Give a model one image and return the first of its answers. */
export async function runModel(
  path: string,
  pixels: Float32Array,
  shape: number[],
): Promise<Float32Array> {
  const [answer] = await runForAll(path, pixels, shape, 1);
  return answer.data as Float32Array;
}

/** Give a model one image and return its first few answers. */
async function runForAll(
  path: string,
  pixels: Float32Array,
  shape: number[],
  count: number,
): Promise<Tensor[]> {
  const { InferenceSession, Tensor } = await import('onnxruntime-node');
  const known = sessions.get(path);
  const loading =
    known ??
    InferenceSession.create(path, {
      // Gives memory back between photos instead of holding on to the peak.
      enableCpuMemArena: false,
      logSeverityLevel: 3,
    });
  if (!known) {
    sessions.set(path, loading);
    loading.catch(() => sessions.delete(path));
  }
  const model = await loading;
  const names = model.outputNames.slice(0, count);
  const answer: Record<string, Tensor> = await model.run(
    { [model.inputNames[0]]: new Tensor('float32', pixels, shape) },
    names,
  );
  return names.map((name) => answer[name]);
}

const readPixels = (photo: Buffer, size: number): Promise<Buffer> =>
  sharp(photo)
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .resize(size, size, { fit: 'fill' })
    .raw()
    .toBuffer();

/** Look for a person in the photo. Takes a fraction of a second. */
export async function findPerson(photo: Buffer): Promise<PersonLabels> {
  const data = await readPixels(photo, PERSON_SIZE);
  const pixels = Float32Array.from(data, (value) => value / 255);
  return readPerson(
    await runModel(PERSON_MODEL, pixels, [1, PERSON_SIZE, PERSON_SIZE, 3]),
  );
}

/** Look for shoes, a bag and a hat, zoomed in on whoever wears them. */
export async function findAccessories(
  photo: Buffer,
  around: Region,
): Promise<FoundAccessories> {
  const { width, height } = await sharp(photo).metadata();
  const view = placeRegion(around, { width, height });
  const size = ACCESSORIES_SIZE;
  const data = await sharp(photo)
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .extract(view)
    .resize(size, size, { fit: 'contain', background: '#727272' })
    .raw()
    .toBuffer();
  const plane = size ** 2;
  const pixels = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) pixels[c * plane + i] = data[i * 3 + c] / 255;
  }
  const [boxes, parts] = await runForAll(
    ACCESSORIES_MODEL,
    pixels,
    [1, 3, size, size],
    2,
  );
  return {
    view,
    masks: readAccessories(
      boxes.data as Float32Array,
      parts.data as Float32Array,
      boxes.dims[2],
    ),
  };
}

/** Tell tops, bottoms and dresses apart. Downloads its model the first time. */
export async function findClothes(
  photo: Buffer,
  folder: string,
  onDownload: () => void,
) {
  const model = await downloadModel(CLOTHES_MODEL, folder, onDownload);
  const data = await readPixels(photo, CLOTHES_SIZE);
  const plane = CLOTHES_SIZE ** 2;
  const pixels = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) {
      pixels[c * plane + i] = data[i * 3 + c] / 127.5 - 1;
    }
  }
  return readClothes(
    await runModel(model, pixels, [1, 3, CLOTHES_SIZE, CLOTHES_SIZE]),
  );
}

/** Where a model is, after downloading it if this is its first use. */
export async function downloadModel(
  { url, sha256, file }: DownloadedModel,
  folder: string,
  onDownload: () => void,
): Promise<string> {
  const path = join(folder, file);
  const present = await access(path).then(
    () => true,
    () => false,
  );
  if (present) return path;

  onDownload();
  // Node gives each address 250 ms to connect, which distant ones miss.
  setDefaultAutoSelectFamilyAttemptTimeout(2500);
  await mkdir(folder, { recursive: true });
  const partial = `${path}.${process.pid}.part`;
  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`Downloading ${file} answered HTTP ${response.status}`);
    }
    await pipeline(
      Readable.fromWeb(response.body as ReadableStream),
      createWriteStream(partial),
    );
    const hash = createHash('sha256');
    await pipeline(createReadStream(partial), hash);
    if (hash.digest('hex') !== sha256) {
      throw new Error(`${file} did not download correctly`);
    }
    await rename(partial, path);
  } catch (err) {
    await rm(partial, { force: true });
    throw err;
  }
  return path;
}
