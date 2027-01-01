import sharp from 'sharp';

/** The garment is looked for in a copy this size, where dust disappears. */
const SEARCH_SIZE = 200;
/** Fainter than this is background. */
const VISIBLE_ALPHA = 24;
/** Room left around the garment, as in freshened photos. */
const MARGIN = 0.03;

/**
 * An image without the empty space around its garment, so that making it
 * smaller doesn't waste detail on nothing. Photos that still have their
 * background stay whole. The image passed in is not changed.
 */
export async function cropToGarment(image: Buffer): Promise<sharp.Sharp> {
  const whole = sharp(image);
  const { width, height, hasAlpha } = await whole.metadata();
  if (!hasAlpha) return whole;
  const { data, info } = await sharp(image)
    .resize(SEARCH_SIZE, SEARCH_SIZE, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const box = { left: info.width, top: info.height, right: 0, bottom: 0 };
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels] < VISIBLE_ALPHA) continue;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x + 1);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y + 1);
    }
  }
  if (box.right <= box.left) return whole;
  const scale = width / info.width;
  // At least one step of the small copy, for an edge that fell between two.
  const room =
    Math.max(1, Math.max(box.right - box.left, box.bottom - box.top) * MARGIN) *
    scale;
  const left = Math.max(0, Math.floor(box.left * scale - room));
  const top = Math.max(0, Math.floor(box.top * scale - room));
  return whole.extract({
    left,
    top,
    width: Math.min(width, Math.ceil(box.right * scale + room)) - left,
    height: Math.min(height, Math.ceil(box.bottom * scale + room)) - top,
  });
}
