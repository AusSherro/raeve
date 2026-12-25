import sharp from 'sharp';
import { GarmentColor } from './garment-color.enum';
import { readPhotoColors, toGarmentColor } from './photo-colors';

describe('toGarmentColor', () => {
  it.each([
    ['#0a0a0a', GarmentColor.BLACK],
    ['#ffffff', GarmentColor.WHITE],
    ['#8a8a8a', GarmentColor.GREY],
    ['#e8dcc4', GarmentColor.BEIGE],
    ['#d2b48c', GarmentColor.BEIGE],
    ['#6b4423', GarmentColor.BROWN],
    ['#c81e1e', GarmentColor.RED],
    ['#800020', GarmentColor.RED],
    ['#ffb6c1', GarmentColor.PINK],
    ['#ff69b4', GarmentColor.PINK],
    ['#f07818', GarmentColor.ORANGE],
    ['#ffd700', GarmentColor.YELLOW],
    ['#2e7d32', GarmentColor.GREEN],
    ['#6b6b2a', GarmentColor.GREEN],
    ['#1f2a44', GarmentColor.BLUE],
    ['#5b7fa6', GarmentColor.BLUE],
    ['#6a3d9a', GarmentColor.PURPLE],
  ])('names %s %s', (hex, expected) => {
    expect(toGarmentColor(hex)).toBe(expected);
  });
});

describe('readPhotoColors', () => {
  const block = (width: number, height: number, background: string) =>
    sharp({ create: { width, height, channels: 4, background } })
      .png()
      .toBuffer();

  it('ignores the transparent area of a cut-out', async () => {
    const image = await sharp({
      create: { width: 200, height: 200, channels: 4, background: '#00000000' },
    })
      .composite([{ input: await block(80, 80, '#c81e1e') }])
      .png()
      .toBuffer();
    const result = await readPhotoColors(image);
    expect(result).toMatchObject({ main: GarmentColor.RED, cutout: true });
    expect(result.colors).toHaveLength(1);
  });

  it('reads the centre when the background is still there', async () => {
    const image = await sharp(await block(200, 200, '#ffffff'))
      .composite([{ input: await block(110, 110, '#1f2a44') }])
      .jpeg()
      .toBuffer();
    const result = await readPhotoColors(image);
    expect(result).toMatchObject({ main: GarmentColor.BLUE, cutout: false });
  });

  it('calls three or more bright colours a pattern', async () => {
    const image = await sharp(await block(90, 90, '#c81e1e'))
      .composite([
        { input: await block(30, 90, '#2e7d32'), left: 0, top: 0 },
        { input: await block(30, 90, '#ffd700'), left: 60, top: 0 },
      ])
      .png()
      .toBuffer();
    expect((await readPhotoColors(image)).main).toBe(GarmentColor.PATTERN);
  });

  it('rejects a file that is not an image', async () => {
    await expect(readPhotoColors(Buffer.from('nope'))).rejects.toThrow();
  });
});
