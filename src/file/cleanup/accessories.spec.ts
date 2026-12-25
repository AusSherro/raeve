import { MASK_SIZE, readAccessories } from './accessories';

const LABELS = 30;
const SHOE = 0;
const HANDBAG = 5;
const HAT = 8;
const DOG = 18;

type Box = [
  label: number,
  score: number,
  x: number,
  y: number,
  width: number,
  height: number,
];

/** What the model would answer; every mask fills its box. */
function answer(...found: Box[]) {
  const count = found.length;
  const boxes = new Float32Array((4 + LABELS + 32) * count);
  found.forEach(([label, score, x, y, width, height], at) => {
    [x, y, width, height].forEach((value, row) => {
      boxes[row * count + at] = value;
    });
    boxes[(4 + label) * count + at] = score;
    boxes[(4 + LABELS) * count + at] = 9;
  });
  const parts = new Float32Array(32 * MASK_SIZE ** 2).fill(
    1,
    0,
    MASK_SIZE ** 2,
  );
  return readAccessories(boxes, parts, count);
}

const area = (mask: Float32Array) =>
  mask.reduce((sum, value) => sum + (value > 0.5 ? 1 : 0), 0);

describe('readAccessories', () => {
  it('finds both shoes, even when the second is less certain', () => {
    const [shoes, ...others] = answer(
      [SHOE, 0.6, 200, 600, 80, 40],
      [SHOE, 0.55, 202, 600, 80, 40], // The same shoe again.
      [SHOE, 0.15, 320, 590, 80, 40],
    );
    expect(others).toEqual([]);
    expect(shoes.name).toBe('shoes');
    // Each 20 by 10 in the mask, give or take a rounded edge.
    expect(area(shoes.mask)).toBeGreaterThanOrEqual(400);
    expect(area(shoes.mask)).toBeLessThan(450);
  });

  it('only takes the best bag and hat, in a fixed order', () => {
    const found = answer(
      [HAT, 0.9, 300, 60, 100, 60],
      [HANDBAG, 0.8, 100, 300, 80, 80],
      [HANDBAG, 0.6, 500, 300, 160, 160],
    );
    expect(found.map(({ name }) => name)).toEqual(['bag', 'hat']);
    expect(area(found[0].mask)).toBe(400);
  });

  it('leaves out guesses, specks and things that look more like a dog', () => {
    expect(
      answer(
        [HAT, 0.4, 300, 60, 100, 60],
        [SHOE, 0.8, 200, 600, 12, 12],
        [DOG, 0.9, 100, 300, 80, 80],
        [HANDBAG, 0.7, 104, 300, 80, 80],
      ),
    ).toEqual([]);
  });
});
