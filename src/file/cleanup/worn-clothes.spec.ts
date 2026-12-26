import sharp from 'sharp';
import { MASK_SIZE, placeRegion } from './accessories';
import {
  coversCloth,
  cutOutPiece,
  drawPieces,
  guessPieces,
  hasPieces,
  listPieces,
  readClothes,
  readPerson,
} from './worn-clothes';

jest.setTimeout(30_000);

const SIZE = 64;

/** Scores of a model, from which label wins at each pixel. */
const scores = (
  labels: number,
  label: (x: number, y: number) => number,
  planes: boolean,
) => {
  const result = new Float32Array(SIZE * SIZE * labels);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const wins = label(i % SIZE, Math.floor(i / SIZE));
    result[planes ? wins * SIZE * SIZE + i : i * labels + wins] = 9;
  }
  return result;
};

const inside = (x: number, y: number, box: number[]) =>
  x >= box[0] && y >= box[1] && x < box[2] && y < box[3];

describe('worn clothes', () => {
  const person = (label: (x: number, y: number) => number) =>
    readPerson(scores(6, label, false));
  const clothes = (label: (x: number, y: number) => number) =>
    readClothes(scores(4, label, true));

  it('tells a person from a hand holding a hanger', () => {
    const face = person((x, y) => (inside(x, y, [28, 4, 36, 12]) ? 3 : 4));
    expect(face).toMatchObject({ worn: true, face: true });
    const hand = person((x, y) => (inside(x, y, [30, 0, 36, 6]) ? 2 : 4));
    expect(hand).toMatchObject({ worn: false, face: false });
  });

  it('gives each piece its own mask and hides everything else', async () => {
    const grid = clothes((x, y) => {
      if (inside(x, y, [30, 20, 33, 23])) return 2; // A stray patch in the top.
      if (inside(x, y, [2, 2, 4, 4])) return 1; // A stray patch elsewhere.
      if (inside(x, y, [16, 10, 48, 34])) return 1;
      return inside(x, y, [20, 34, 44, 54]) ? 2 : 0;
    });
    const photo = await sharp({
      create: { width: 256, height: 256, channels: 3, background: '#4060a0' },
    })
      .png()
      .toBuffer();
    const { names, masks } = await drawPieces(photo, grid);
    expect(names).toEqual(['upper', 'lower']);

    const alphaAt = async (piece: 'upper' | 'lower' | 'all') => {
      const { data } = await sharp(await cutOutPiece(photo, masks, piece))
        .extractChannel(3)
        .raw()
        .toBuffer({ resolveWithObject: true });
      return [
        [126, 86],
        [128, 180],
        [12, 12],
        [240, 240],
      ].map(([x, y]) => (data[y * 256 + x] > 128 ? 1 : 0));
    };
    expect(await alphaAt('upper')).toEqual([1, 0, 0, 0]);
    expect(await alphaAt('lower')).toEqual([0, 1, 0, 0]);
    expect(await alphaAt('all')).toEqual([1, 1, 0, 0]);
  });

  it('puts shoes where they were found when zooming in', async () => {
    const photo = await sharp({
      create: { width: 200, height: 400, channels: 3, background: 'grey' },
    })
      .png()
      .toBuffer();
    // The lower half of the photo fills the square image from side to side.
    const view = placeRegion(
      { left: 0, top: 0.5, right: 1, bottom: 1 },
      { width: 200, height: 400 },
    );
    const mask = new Float32Array(MASK_SIZE ** 2);
    for (let i = 0; i < mask.length; i++) {
      if (inside(i % MASK_SIZE, Math.floor(i / MASK_SIZE), [40, 100, 120, 140]))
        mask[i] = 1;
    }
    const trousers = clothes((x, y) => (inside(x, y, [10, 8, 54, 56]) ? 2 : 0));
    const { names, masks } = await drawPieces(photo, trousers, undefined, {
      view,
      masks: [{ name: 'shoes', mask }],
    });
    expect(names).toEqual(['lower', 'shoes']);
    expect(await listPieces(photo, masks)).toEqual(['lower', 'shoes']);

    const alpha = async (piece: 'lower' | 'shoes' | 'all') => {
      const data = await sharp(await cutOutPiece(photo, masks, piece))
        .extractChannel(3)
        .raw()
        .toBuffer();
      return [100, 350, 390].map((y) => (data[y * 200 + 100] > 128 ? 1 : 0));
    };
    expect(await alpha('shoes')).toEqual([0, 1, 0]);
    // The trousers end where the shoes begin.
    expect(await alpha('lower')).toEqual([1, 0, 0]);
    expect(await alpha('all')).toEqual([1, 1, 0]);
  });

  it('notices when most of the cloth was missed', () => {
    const wearer = person((x, y) => (inside(x, y, [16, 8, 48, 56]) ? 4 : 0));
    const top = clothes((x, y) => (inside(x, y, [16, 8, 48, 20]) ? 1 : 0));
    const all = clothes((x, y) => (inside(x, y, [16, 8, 48, 52]) ? 1 : 0));
    expect(coversCloth(wearer, top)).toBe(false);
    expect(coversCloth(wearer, all)).toBe(true);
  });

  it('zooms in on the person, with some room around', () => {
    const { around } = person((x, y) =>
      inside(x, y, [24, 16, 40, 56]) ? 4 : 0,
    );
    expect(around.left).toBeCloseTo(0.3);
    expect(around.top).toBeCloseTo(0.175);
    expect(around.right).toBeCloseTo(0.7);
    expect(around.bottom).toBeCloseTo(0.95);
  });

  it('keeps legs that show below a coat as a piece of their own', async () => {
    const grid = clothes((x, y) => {
      if (inside(x, y, [12, 4, 52, 50])) return 3;
      return inside(x, y, [26, 50, 38, 64]) ? 2 : 0;
    });
    const photo = await sharp({
      create: { width: 64, height: 64, channels: 3, background: 'grey' },
    })
      .png()
      .toBuffer();
    expect((await drawPieces(photo, grid)).names).toEqual(['full', 'lower']);
  });

  it('falls back to where there is cloth, and finds none on bare skin', () => {
    const bikini = person((x, y) => {
      if (inside(x, y, [20, 12, 44, 20])) return 4;
      if (inside(x, y, [20, 34, 44, 44])) return 4;
      return inside(x, y, [16, 0, 48, 64]) ? 2 : 0;
    });
    const grid = guessPieces(bikini);
    expect(grid.piece[15 * SIZE + 30]).toBe(0);
    expect(grid.piece[40 * SIZE + 30]).toBe(1);
    expect(hasPieces(guessPieces(person(() => 2)))).toBe(false);
  });
});
