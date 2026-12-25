import sharp from 'sharp';
import { findTilt, freshenCutout } from './freshen-cutout';

// These work on full-size images, which can pass Jest's 5 s limit on a busy machine.
jest.setTimeout(30_000);

/** A picture drawn as SVG, on a transparent background. */
const draw = (shapes: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">${shapes}</svg>`,
    ),
  )
    .png()
    .toBuffer();

const TEE =
  'M60 90 L140 60 H260 L340 90 L320 160 L270 150 V340 H130 V150 L80 160 Z';

const pixels = async (image: Buffer) => {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};

/** Difference between the brightest and darkest pixel in the middle row. */
const contrast = async (image: Buffer) => {
  const { data, width, height } = await pixels(image);
  const values: number[] = [];
  const row = Math.floor(height * 0.6) * width;
  for (let x = Math.floor(width * 0.4); x < width * 0.6; x++) {
    values.push(data[(row + x) * 4 + 1]);
  }
  return Math.max(...values) - Math.min(...values);
};

const stripes = (color: string, blur: number) =>
  `<defs><filter id="b"><feGaussianBlur stdDeviation="${blur}"/></filter></defs>
   <path d="${TEE}" fill="#4a6fa5"/>
   <g filter="url(#b)">${[160, 185, 210, 235]
     .map(
       (x) => `<rect x="${x}" y="180" width="8" height="130" fill="${color}"/>`,
     )
     .join('')}</g>`;

describe('freshenCutout', () => {
  it('leaves ordinary photos and failed cut-outs alone', async () => {
    const photo = await draw('<rect width="400" height="400" fill="red"/>');
    const lost = await draw('<rect x="9" y="9" width="30" height="9"/>');

    expect(await freshenCutout(photo)).toBeNull();
    expect(await freshenCutout(lost)).toBeNull();
  });

  it('crops to the garment and drops stray specks', async () => {
    const image = await draw(
      `<path d="${TEE}" fill="#333"/><circle cx="380" cy="380" r="6"/>`,
    );
    const fresh = await pixels((await freshenCutout(image))!);

    // The garment is 280 by 280, plus a small margin on each side.
    expect(Math.abs(fresh.width - 296)).toBeLessThan(6);
    expect(Math.abs(fresh.height - 296)).toBeLessThan(6);
  });

  it('straightens a crooked garment', async () => {
    const tilted = await draw(
      `<path d="${TEE}" fill="#333" transform="rotate(-9 200 200) translate(20 20) scale(0.9)"/>`,
    );
    const degrees = findTilt(await pixels(tilted));
    expect(degrees).toBeGreaterThanOrEqual(8);
    expect(degrees).toBeLessThanOrEqual(10);

    const fresh = await pixels((await freshenCutout(tilted))!);
    expect(Math.abs(findTilt(fresh))).toBeLessThanOrEqual(1);
  });

  it('eases out soft creases but keeps a print', async () => {
    const creased = await draw(stripes('#3d5f92', 3));
    const printed = await draw(stripes('#f2d43b', 0.5));

    expect(await contrast((await freshenCutout(creased))!)).toBeLessThan(
      (await contrast(creased)) * 0.6,
    );
    expect(await contrast((await freshenCutout(printed))!)).toBeGreaterThan(
      (await contrast(printed)) * 0.8,
    );
  });

  it('fills faded patches from the original photo', async () => {
    const original = await draw(
      `<rect width="400" height="400" fill="#eee"/><path d="${TEE}" fill="#702050"/>`,
    );
    const faded = await draw(
      `<path d="${TEE}" fill="#aaa" fill-opacity="0.4"/>`,
    );
    const { data, width, height } = await pixels(
      (await freshenCutout(faded, original))!,
    );
    const middle = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;

    expect(data[middle + 3]).toBe(255);
    expect(data[middle]).toBeGreaterThan(data[middle + 1] + 40);
  });
});
