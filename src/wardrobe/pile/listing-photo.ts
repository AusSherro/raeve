import sharp from 'sharp';

const SIZE = 1440;
/** The garment's longest side, leaving some room around it. */
const GARMENT_SIZE = 1210;
/** Light enough to look clean, dark enough for white clothes to stand out. */
const BACKDROP = '#eceae5';
const SHADOW = [40, 36, 30];
const SHADOW_STRENGTH = 0.3;
const SHADOW_DROP = 14;

/**
 * A picture for a listing: the garment on a plain square, or an uncut photo as
 * it is. Always a JPEG, because shops don't take see-through pictures, and
 * without the photo's own details, such as where it was taken.
 */
export async function listingPhoto(photo: Buffer): Promise<Buffer> {
  const { isOpaque } = await sharp(photo).stats();
  if (isOpaque) {
    return sharp(photo)
      .rotate()
      .resize(SIZE, SIZE, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();
  }
  const { data: garment, info } = await sharp(await trimmed(photo))
    .resize(GARMENT_SIZE, GARMENT_SIZE, { fit: 'inside' })
    .png()
    .toBuffer({ resolveWithObject: true });
  const left = Math.round((SIZE - info.width) / 2);
  const top = Math.round((SIZE - info.height) / 2);
  // The garment's own shape in faint brown, blurred
  const pixels = await sharp(garment).ensureAlpha().raw().toBuffer();
  for (let i = 0; i < pixels.length; i += 4) {
    pixels.set(SHADOW, i);
    pixels[i + 3] *= SHADOW_STRENGTH;
  }
  const shadow = await sharp(pixels, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .extend({
      top: top + SHADOW_DROP,
      bottom: SIZE - info.height - top - SHADOW_DROP,
      left,
      right: SIZE - info.width - left,
      background: { r: SHADOW[0], g: SHADOW[1], b: SHADOW[2], alpha: 0 },
    })
    .png()
    .toBuffer();
  return sharp({
    create: { width: SIZE, height: SIZE, channels: 3, background: BACKDROP },
  })
    .composite([
      { input: await sharp(shadow).blur(22).png().toBuffer() },
      { input: garment, left, top },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();
}

/** Without the empty margins, unless nothing would be left. */
async function trimmed(photo: Buffer): Promise<Buffer> {
  try {
    return await sharp(photo)
      .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 10 })
      .png()
      .toBuffer();
  } catch {
    return photo;
  }
}
