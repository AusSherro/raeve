import sharp from 'sharp';
import { listingPhoto } from './listing-photo';
import { type ListingFacts, readEdits, writeListing } from './listing';

const WORDS = {
  forSale: (title: string) => `For sale: ${title}`,
  inSize: (size: string) => `size ${size}`,
  size: 'Size',
  color: 'Colour',
  fabric: 'Fabric',
  condition: 'Condition',
};
const DRESS: ListingFacts = {
  name: 'Palm leaf dress',
  category: 'Dresses',
  brand: 'Gorman',
  size: '10',
  color: 'blue',
  fabric: '80% linen, 20% cotton',
};
const write = (facts: Partial<ListingFacts> = {}) =>
  writeListing({ ...DRESS, ...facts }, WORDS);

describe('writeListing', () => {
  it('states what is known', () => {
    expect(write({ condition: 'Good' })).toEqual({
      title: 'Gorman Palm leaf dress, size 10',
      text: 'For sale: Gorman Palm leaf dress\n\nSize: 10\nColour: blue\nFabric: 80% linen, 20% cotton\nCondition: Good',
      hashtags: '#gorman #dresses #blue #linen',
    });
  });

  it('works with nothing but a category', () => {
    expect(writeListing({ category: 'Tops' }, WORDS)).toEqual({
      title: 'Tops',
      text: 'For sale: Tops',
      hashtags: '#tops',
    });
  });

  it("doesn't repeat a brand or size that is in the name", () => {
    expect(write({ name: 'GORMAN dress size 10' }).title).toBe(
      'GORMAN dress size 10',
    );
    // "S" is not in "dress"
    expect(write({ size: 'S' }).title).toBe('Gorman Palm leaf dress, size S');
  });

  it('keeps to the limits of the shops', () => {
    const { title, hashtags } = write({
      name: 'Very long '.repeat(20),
      styles: ['boho', 'vintage', 'date-night'],
    });
    expect(title.length).toBeLessThanOrEqual(100);
    expect(title).toMatch(/…, size 10$/);
    expect(hashtags.split(' ')).toHaveLength(5);
  });
});

describe('readEdits', () => {
  const before = write({ condition: 'Good' });
  const after = write({ condition: 'Fair' });

  it('keeps nothing when nothing was changed by hand', () => {
    expect(readEdits(before, before, after)).toBeUndefined();
    const text = before.text.replace(/\n/g, '\r\n');
    expect(readEdits({ text }, before, after)).toBeUndefined();
  });

  it('updates its own lines inside someone’s wording', () => {
    const text = `${before.text}\n\nSmall mark on the hem.`;
    expect(readEdits({ ...before, text }, before, after)).toEqual({
      text: `${after.text}\n\nSmall mark on the hem.`,
    });
  });

  it('adds a line that was not there before', () => {
    expect(readEdits({ text: 'My dress' }, write(), after)?.text).toBe(
      'My dress\nCondition: Fair',
    );
  });

  it('leaves out a line that was deleted by hand', () => {
    expect(readEdits({ text: 'My dress' }, before, after)?.text).toBe(
      'My dress',
    );
  });
});

describe('listingPhoto', () => {
  const picture = (alpha: number) =>
    sharp({
      create: {
        width: 300,
        height: 200,
        channels: 4,
        background: { r: 200, g: 0, b: 0, alpha },
      },
    });

  it('puts a cut-out on a plain square', async () => {
    const cutout = await picture(0)
      .composite([{ input: await picture(1).resize(60, 120).png().toBuffer() }])
      .webp()
      .toBuffer();
    const { data, info } = await sharp(await listingPhoto(cutout))
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([1440, 1440, 3]);
    const middle = (720 * 1440 + 720) * 3;
    expect(data[middle]).toBeGreaterThan(180);
    expect(data[middle + 1]).toBeLessThan(40);
    expect(data[0]).toBeGreaterThan(220);
  });

  it('leaves an uncut photo whole', async () => {
    const photo = await picture(1).removeAlpha().webp().toBuffer();
    const { width, height, format, exif } = await sharp(
      await listingPhoto(photo),
    ).metadata();
    expect([width, height, format]).toEqual([300, 200, 'jpeg']);
    expect(exif).toBeUndefined();
  });
});
