import sharp from 'sharp';
import { splitCutout } from './split-cutout';

const block = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();
const table = async (
  things: [left: number, width: number, height: number, color: string][],
) =>
  sharp({
    create: {
      width: 600,
      height: 400,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(
      await Promise.all(
        things.map(async ([left, width, height, color]) => ({
          input: await block(width, height, color),
          left,
          top: 20,
        })),
      ),
    )
    .webp({ lossless: true })
    .toBuffer();

describe('splitCutout', () => {
  it('takes clothes that lie side by side apart, the largest first', async () => {
    const image = await table([
      [20, 100, 100, '#c01010'],
      [200, 160, 300, '#1010c0'],
      [500, 8, 8, '#000000'],
    ]);
    const parts = await splitCutout(image);
    expect(parts).toHaveLength(2);
    const [{ width, height }, stats] = await Promise.all([
      sharp(parts[0]).metadata(),
      sharp(parts[0]).stats(),
    ]);
    expect(Math.abs(width - 160)).toBeLessThan(10);
    expect(Math.abs(height - 300)).toBeLessThan(10);
    expect(stats.dominant.b).toBeGreaterThan(stats.dominant.r);
  });

  it('leaves a single garment alone', async () => {
    const image = await table([[200, 160, 300, '#1010c0']]);
    expect(await splitCutout(image)).toEqual([image]);
  });
});
