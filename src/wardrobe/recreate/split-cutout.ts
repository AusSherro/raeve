import sharp from 'sharp';

/** Side of the small copy that is searched for separate things. */
const SIZE = 200;
const VISIBLE = 128;
/** Share of the largest thing below which another is a crumb or a shadow. */
const SMALLEST = 0.06;
const MOST = 8;

/**
 * Clothes laid out side by side, each on its own and the largest first. A
 * cut-out of one garment comes back as it is.
 */
export async function splitCutout(image: Buffer): Promise<Buffer[]> {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .extractChannel(3)
    .resize(SIZE, SIZE, { fit: 'inside' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const areas = findAreas(data, info.width);
  const [largest] = areas;
  const things = areas
    .filter(({ length }) => length >= largest.length * SMALLEST)
    .slice(0, MOST);
  if (things.length < 2) return [image];
  return Promise.all(
    things.map((area) => cutOutArea(image, area, info.width, info.height)),
  );
}

/** Connected visible pixels, the largest area first. */
function findAreas(alpha: Buffer, width: number): number[][] {
  const seen = new Uint8Array(alpha.length);
  const areas: number[][] = [];
  for (let start = 0; start < alpha.length; start++) {
    if (seen[start] || alpha[start] < VISIBLE) continue;
    const area = [start];
    seen[start] = 1;
    for (let next = 0; next < area.length; next++) {
      const at = area[next];
      const x = at % width;
      const around = [
        x > 0 ? at - 1 : -1,
        x < width - 1 ? at + 1 : -1,
        at - width,
        at + width,
      ];
      for (const other of around) {
        if (other < 0 || other >= alpha.length) continue;
        if (seen[other] || alpha[other] < VISIBLE) continue;
        seen[other] = 1;
        area.push(other);
      }
    }
    areas.push(area);
  }
  return areas.sort((a, b) => b.length - a.length);
}

async function cutOutArea(
  image: Buffer,
  area: number[],
  width: number,
  height: number,
): Promise<Buffer> {
  // One pixel larger all around, so that soft edges aren't lost.
  const mask = Buffer.alloc(width * height * 4);
  for (const at of area) {
    const x = at % width;
    const y = Math.floor(at / width);
    for (
      let row = Math.max(0, y - 1);
      row <= Math.min(height - 1, y + 1);
      row++
    )
      for (
        let column = Math.max(0, x - 1);
        column <= Math.min(width - 1, x + 1);
        column++
      )
        mask[(row * width + column) * 4 + 3] = 255;
  }
  const size = await sharp(image).metadata();
  const cover = await sharp(mask, { raw: { width, height, channels: 4 } })
    .resize(size.width, size.height, { fit: 'fill' })
    .png()
    .toBuffer();
  const alone = await sharp(image)
    .ensureAlpha()
    .composite([{ input: cover, blend: 'dest-in' }])
    .png()
    .toBuffer();
  return sharp(alone).trim().webp({ quality: 92 }).toBuffer();
}
