import sharp from 'sharp';
import { arrange, bounds, divide, realSize, type Shape } from './arrange';
import { composeCover, composeLook, LOOK_STYLES, PAGE } from './compose-look';
import { fitText, textWidth } from './lettering';
import { picturePdf } from './picture-pdf';
import { type LookGarment, preparePiece } from './pieces';

const AREA = { x: 100, y: 50, width: 1000, height: 1200 };

const shape = (slot: Shape['slot'], aspect: number, solid = false): Shape => ({
  slot,
  aspect,
  solid,
});

/** A coloured rectangle in the middle of a transparent picture. */
function cutout(color: string, width = 200, height = 300): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: color } })
    .extend({
      top: 80,
      bottom: 80,
      left: 80,
      right: 80,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp()
    .toBuffer();
}

const photo = (color: string) =>
  sharp({
    create: { width: 300, height: 400, channels: 3, background: color },
  })
    .withExif({ IFD0: { Copyright: 'secret place' } })
    .jpeg()
    .toBuffer();

describe('arrange', () => {
  const outfit = [
    shape('footwear', 1.4),
    shape('outerwear', 0.6),
    shape('bottom', 0.4),
    shape('bag', 0.9),
    shape('top', 1),
    shape('accessory', 1.2),
  ];

  it('keeps every piece inside the space, tilted ones included', () => {
    for (let count = 1; count <= outfit.length; count++) {
      const placed = arrange(outfit.slice(0, count), AREA, 1.7);
      expect(placed).toHaveLength(count);
      const box = bounds(placed);
      expect(box.x).toBeGreaterThanOrEqual(AREA.x - 1);
      expect(box.y).toBeGreaterThanOrEqual(AREA.y - 1);
      expect(box.width).toBeLessThanOrEqual(AREA.width + 1);
      expect(box.height).toBeLessThanOrEqual(AREA.height + 1);
    }
  });

  it('puts the top above the trousers and in front of the coat', () => {
    const placed = arrange(outfit, AREA);
    const at = (index: number) => placed.findIndex((p) => p.index === index);
    expect(placed[at(4)].y).toBeLessThan(placed[at(2)].y);
    expect(at(1)).toBeLessThan(at(4));
    expect(at(2)).toBeLessThan(at(4));
  });

  it('draws shoes smaller than trousers', () => {
    expect(realSize(outfit[0]).height).toBeLessThan(
      realSize(outfit[2]).height / 2,
    );
  });

  it('never covers an ordinary photo', () => {
    const placed = arrange(
      [shape('top', 0.8, true), shape('bag', 1, true), shape('bottom', 0.4)],
      AREA,
      0,
    );
    const box = (index: number) =>
      bounds(placed.filter((p) => p.index === index));
    const [top, bag, bottom] = [box(0), box(1), box(2)];
    expect(bottom.y).toBeGreaterThanOrEqual(top.y + top.height);
    const apart =
      bag.x >= top.x + top.width ||
      top.x >= bag.x + bag.width ||
      bag.y >= top.y + top.height;
    expect(apart).toBe(true);
  });

  it('divides the space without gaps or overlaps', () => {
    for (let count = 1; count <= outfit.length; count++) {
      const panels = divide(outfit.slice(0, count), AREA);
      const covered = panels.reduce((sum, p) => sum + p.width * p.height, 0);
      expect(panels).toHaveLength(count);
      expect(covered).toBe(AREA.width * AREA.height);
    }
  });
});

describe('lettering', () => {
  const space = { width: 600, maxLines: 2, maxSize: 200, minSize: 60 };

  it('fits titles into their space', () => {
    for (const text of ['Hi', 'Dinner somewhere good', 'Ж'.repeat(200)]) {
      const { lines, size } = fitText(text, 'display', space);
      expect(lines.length).toBeLessThanOrEqual(2);
      for (const line of lines) {
        expect(textWidth(line, 'display', size)).toBeLessThanOrEqual(600);
      }
    }
  });

  it('draws accents and Cyrillic, and leaves emoji out', () => {
    expect(textWidth('Żółć Прогулка', 'serif', 50)).toBeGreaterThan(100);
    expect(fitText('🎉', 'display', space).lines).toEqual([]);
    expect(fitText('Party 🎉', 'display', space).lines).toEqual(['Party']);
  });
});

describe('preparePiece', () => {
  it('uses the original when little is left of the cut-out', async () => {
    const piece = await preparePiece({
      slot: 'footwear',
      photo: await cutout('#a03020', 6, 6),
      original: () => photo('#a03020'),
    });
    expect(piece.kind).toBe('photo');
  });

  it('makes a tag for a garment without a readable photo', async () => {
    const piece = await preparePiece({
      slot: 'top',
      name: 'Nan’s cardigan',
      photo: Buffer.from('not a picture'),
    });
    expect(piece.kind).toBe('tag');
  });

  it('trims a cut-out to the garment', async () => {
    const piece = await preparePiece({
      slot: 'top',
      photo: await cutout('#a03020'),
    });
    expect(piece.kind).toBe('cutout');
    expect(piece.aspect).toBeCloseTo(2 / 3, 1);
  });
});

describe('look book pages', () => {
  const brandName = 'Raeve';
  let garments: LookGarment[];

  beforeAll(async () => {
    garments = [
      { slot: 'top', name: 'Shirt & <tie>', photo: await cutout('#f5f5f0') },
      { slot: 'bottom', name: 'Jeans', photo: await cutout('#223355', 120) },
      { slot: 'footwear', name: 'Boots', photo: await photo('#553311') },
      { slot: 'bag', name: 'Bag' },
    ];
  });

  it.each(LOOK_STYLES)(
    'draws a %s page and cover',
    async (style) => {
      const page = { style, title: 'Out & about', captions: true, brandName };
      for (const picture of [
        await composeLook(garments, page),
        await composeCover(garments.slice(0, 2), page),
        await composeCover([], page),
      ]) {
        const meta = await sharp(picture).metadata();
        expect(meta).toMatchObject({ format: 'jpeg', ...PAGE });
        expect([meta.exif, meta.xmp, meta.iptc]).toEqual([
          undefined,
          undefined,
          undefined,
        ]);
        expect(picture.includes('secret place')).toBe(false);
      }
    },
    30_000,
  );

  it('puts pictures in a PDF with correct offsets', async () => {
    const picture = await photo('#336699');
    const pdf = picturePdf([picture, picture], PAGE).toString('latin1');
    expect(pdf).toContain('/Count 2');
    const start = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(start, start + 4)).toBe('xref');
    const offsets = [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n/gm)];
    offsets.forEach(([, offset], i) =>
      expect(pdf.slice(Number(offset))).toMatch(new RegExp(`^${i + 1} 0 obj`)),
    );
    expect(offsets).toHaveLength(8);
  });
});
