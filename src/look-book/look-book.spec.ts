import sharp from 'sharp';
import {
  arrange,
  bounds,
  cluster,
  divide,
  realSize,
  type Shape,
} from './arrange';
import { composeCover, composeLook, LOOK_STYLES } from './compose-look';
import { findSpot, findSpotOn, PageMap } from './labels';
import { FACES, fitText, hasOwnFont, textWidth } from './lettering';
import { picturePdf } from './picture-pdf';
import { type LookGarment, preparePiece } from './pieces';
import { pickBackdrop } from './look-colors';
import { PAGE } from './scenery';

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

  it('piles pieces up inside the space', () => {
    for (let count = 1; count <= outfit.length; count++) {
      const placed = cluster(outfit.slice(0, count), AREA);
      const box = bounds(placed);
      expect(placed).toHaveLength(count);
      expect(box.x).toBeGreaterThanOrEqual(AREA.x - 1);
      expect(box.y).toBeGreaterThanOrEqual(AREA.y - 1);
      expect(box.width).toBeLessThanOrEqual(AREA.width + 1);
      expect(box.height).toBeLessThanOrEqual(AREA.height + 1);
    }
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

describe('labels', () => {
  const size = { width: 150, height: 60 };
  const everywhere = { x: 0, y: 0, ...PAGE };
  const reach = { gap: 20, reach: 200 };

  it('go beside their piece without covering anything', async () => {
    const map = new PageMap(PAGE);
    const block = (
      width: number,
      height: number,
      left: number,
      top: number,
    ) => ({
      width,
      height,
      left,
      top,
      data: Buffer.alloc(width * height * 4, 255),
    });
    await map.add(0, block(300, 600, 300, 300));
    await map.add(1, block(300, 600, 900, 300));
    const spots = [0, 1, 0].map((i) =>
      findSpot(map, i, size, everywhere, reach),
    );
    const apart = (a: typeof everywhere, b: typeof everywhere) =>
      a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y;
    const boxes = spots.map((spot) => ({ ...everywhere, ...spot?.box }));
    expect(apart(boxes[0], boxes[2])).toBe(true);
    for (const box of boxes) {
      expect(apart(box, { x: 300, y: 300, width: 300, height: 600 })).toBe(
        true,
      );
    }
    map.block(everywhere);
    expect(findSpot(map, 0, size, everywhere, reach)).toBeNull();
  });

  it('names a piece narrower than its label', async () => {
    const map = new PageMap(PAGE);
    const strip = { width: 210, height: 600, left: 600, top: 600 };
    await map.add(0, { ...strip, data: Buffer.alloc(210 * 600 * 4, 255) });
    const box = findSpotOn(map, 0, { width: 300, height: 60 });
    expect(box).toMatchObject({ width: 300, height: 60 });
    expect(box?.y).toBeGreaterThanOrEqual(600);
    map.block({ x: 0, y: 0, ...PAGE });
    expect(findSpotOn(map, 0, { width: 300, height: 60 })).toBeNull();
  });
});

describe('pickBackdrop', () => {
  const backdrops = ['#ffffff', '#101010', '#7a1f1f'].map((ground) => ({
    ground,
  }));

  it('avoids the colour of the clothes', () => {
    expect(pickBackdrop(['#fafafa'], backdrops).ground).not.toBe('#ffffff');
    expect(pickBackdrop(['#181818'], backdrops).ground).toBe('#ffffff');
  });

  it('changes from page to page', () => {
    const picked = [0, 1].map(
      (turn) => pickBackdrop(['#3a7bd5'], backdrops, turn).ground,
    );
    expect(new Set(picked).size).toBe(2);
  });
});

describe('lettering', () => {
  it.each(Object.keys(FACES) as (keyof typeof FACES)[])(
    'finds the font for %s',
    (face) => {
      expect(hasOwnFont(face)).toBe(true);
    },
  );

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
      const page = { style, title: 'Out & about', captions: true };
      for (const picture of [
        await composeLook(garments, page),
        await composeLook(garments.slice(2), { ...page, turn: 1 }),
        await composeLook([], { style }),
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
