/**
 * Pictures for pages with nothing on them yet: paper sewing patterns on the
 * rail, around one piece that's already made up. Each hangs like any other
 * garment, so it swings like one.
 */
type Hanging = 'hanger' | 'clips' | 'hook';

interface Pattern {
  hangs: Hanging;
  /** Width and height of the drawing. */
  size: [number, number];
  /** Outer edge, cut from paper. */
  cut: string;
  /** Folds and seams, inside the edge. */
  folds?: string;
  /** Colour of the cloth, for the ones that aren't paper. */
  cloth?: string;
  /** Yellow parts. */
  tape?: string;
  dark?: string;
  /** Straight grain: where the arrow runs, as "x top bottom". */
  grain?: [number, number, number];
}

const PATTERNS = {
  tee: {
    hangs: 'hanger',
    size: [150, 134],
    cut: 'M44 8 59 3c4 13 28 13 32 0l15 5c12 4 20 11 26 23l15 31-27 13-11-20c2 26 0 50 2 73-24 5-48 5-72 0 2-23 0-47 2-73L30 75 3 62l15-31C24 19 32 12 44 8Z',
    folds: 'M40 55c0-16 1-32 4-47M110 55c0-16-1-32-4-47',
    grain: [75, 46, 104],
  },
  trousers: {
    hangs: 'clips',
    size: [104, 196],
    cut: 'M20 3h64l15 190H64L52 62 40 193H5Z',
    folds: 'M19 17h66M30 17l-5 28M74 17l5 28',
    grain: [27, 80, 160],
  },
  dress: {
    hangs: 'hanger',
    size: [134, 212],
    cut: 'M42 4h12c2 20 24 20 26 0h12c-2 28 4 40 1 68l37 128c-40 12-86 12-126 0L41 72c-3-28 3-40 1-68Z',
    folds: 'M41 72c17 5 35 5 52 0',
    grain: [67, 100, 176],
  },
  bag: {
    hangs: 'hook',
    size: [130, 140],
    cut: 'M12 62h106l9 64c1 7-3 11-10 11H13c-7 0-11-4-10-11Z',
    folds: 'M28 62C28-14 102-14 102 62M8 90c34 18 80 18 114 0',
    tape: 'M55 92h20v16H55Z',
  },
  suitcase: {
    hangs: 'hook',
    size: [168, 146],
    cloth: '#e4572e',
    cut: 'M18 34h132c9 0 15 6 15 15v79c0 9-6 15-15 15H18c-9 0-15-6-15-15V49c0-9 6-15 15-15Z',
    folds: 'M60 34V16c0-8 5-13 13-13h22c8 0 13 5 13 13v18M126 34v109',
    tape: 'M34 34h12v109H34Z',
  },
  heart: {
    hangs: 'hook',
    size: [140, 134],
    cloth: '#f2a0b5',
    cut: 'M70 131C24 100 3 74 3 45 3 22 20 6 41 6c12 0 23 6 29 17C76 12 87 6 99 6c21 0 38 16 38 39 0 29-21 55-67 86Z',
    tape: 'M70 32a7 7 0 1 1 0 14 7 7 0 0 1 0-14Z',
  },
  page: {
    hangs: 'clips',
    size: [140, 156],
    cut: 'M12 3h116c5 0 9 4 9 9v104l-37 37H12c-5 0-9-4-9-9V12c0-5 4-9 9-9Z',
    folds:
      'M137 116h-28c-5 0-9 4-9 9v28M24 62h20M60 62h20M96 62h20M24 88h20M96 88h20M24 114h20M60 114h20',
    tape: 'M3 34V12c0-5 4-9 9-9h116c5 0 9 4 9 9v22ZM58 78h24v20H58Z',
  },
  lens: {
    hangs: 'hook',
    size: [120, 176],
    cloth: '#bfe0f2',
    cut: 'M60 62a55 55 0 1 1 0 110 55 55 0 0 1 0-110Z',
    folds: 'M30 100c6-10 14-16 24-18M88 134c-5 9-12 15-21 18',
    dark: 'M50 6h20l3 44H47ZM54 50h12v13H54Z',
  },
  shoes: {
    hangs: 'clips',
    size: [170, 92],
    cut: 'M8 16c12 8 27 7 36-6l44 34c13 10 26 13 42 15 21 3 36 12 37 30H3V30c0-6 1-11 5-14Z',
    folds: 'M3 74h164M52 36l12-14M66 47l12-14M80 57l12-14',
  },
  hat: {
    hangs: 'hook',
    size: [176, 104],
    cut: 'M44 66C46 26 56 3 71 3c7 0 10 5 17 5s10-5 17-5c15 0 25 23 27 63 26 3 41 9 41 16 0 11-38 19-85 19S3 93 3 82c0-7 15-13 41-16Z',
    folds: 'M44 66c-1 6-1 8 0 12 24 8 64 8 88 0 1-4 1-6 0-12',
    tape: 'M45 52c26 9 60 9 86 0l1 14c-24 9-64 9-88 0Z',
  },
  // One of a pair: what you find when a page is missing
  sock: {
    hangs: 'clips',
    size: [110, 170],
    cloth: '#8fc7e8',
    cut: 'M34 3h52l2 92c0 8 3 14 5 22 6 24-6 38-22 44l-34 9c-18 4-32-6-33-22-1-12 6-20 17-25 9-4 13-10 13-20Z',
    folds: 'M34 26h53M35 58h52M35 72h52',
    tape: 'M5 142c5 2 26 2 33 28-18 4-33-6-34-22Z',
  },
  // Raeve's computer has nodded off
  mask: {
    hangs: 'hook',
    size: [180, 120],
    cloth: '#b9a5e3',
    cut: 'M90 42c30-12 62-10 74 2 10 12 10 40-2 56-14 18-44 20-60 2-6-6-18-6-24 0-16 18-46 16-60-2C6 84 6 56 16 44c12-12 44-14 74-2Z',
    folds:
      'M16 44C40-10 140-10 164 44M36 72c8 10 24 10 32 0M112 72c8 10 24 10 32 0M42 79l-4 7M52 81v8M62 79l4 7M118 79l-4 7M128 81v8M138 79l4 7',
  },
  coat: {
    hangs: 'hanger',
    size: [150, 210],
    cut: 'M46 8 60 3h30l14 5c14 6 21 16 24 32l19 84-27 7-14-52c0 40 2 80 9 118-26 13-54 13-80 0 7-38 9-78 9-118l-14 52-27-7 19-84C25 24 32 14 46 8Z',
    folds:
      'M60 3l15 60L90 3M75 63v143M44 79V45M106 79V45M50 128l18-4M100 128l-18-4',
  },
  measure: {
    hangs: 'hook',
    size: [92, 214],
    cloth: '#ffd028',
    cut: 'M26 3h40c13 0 23 10 23 23v168H63V32H29v112H3V26C3 13 13 3 26 3Z',
    folds:
      'M89 56H77M89 76H71M89 96H77M89 116H71M89 136H77M89 156H71M89 176H77M3 56h12M3 76h18M3 96h12M3 116h18',
    dark: 'M63 197h26v14H63ZM3 147h26v14H3Z',
  },
} satisfies Record<string, Pattern>;

type PatternName = keyof typeof PATTERNS;

/** Finished clothes, from public/assets/garments, by width and height. */
const MADE_UP = {
  hoodie: [240, 224],
  dress: [200, 340],
  bomber: [240, 204],
} as const;

/** The middle piece is the large, coloured one. */
const SCENES: Record<
  string,
  [PatternName, PatternName | { made: keyof typeof MADE_UP }, PatternName]
> = {
  wardrobe: ['trousers', { made: 'hoodie' }, 'dress'],
  outfits: ['coat', { made: 'dress' }, 'bag'],
  calendar: ['tee', 'page', 'trousers'],
  collections: ['dress', { made: 'bomber' }, 'coat'],
  packing: ['hat', 'suitcase', 'tee'],
  wishlist: ['bag', 'heart', 'dress'],
  pile: ['trousers', { made: 'bomber' }, 'bag'],
  search: ['tee', 'lens', 'dress'],
  missing: ['tee', 'sock', 'dress'],
  asleep: ['tee', 'mask', 'trousers'],
  insights: ['tee', 'measure', 'trousers'],
};

const FOR_CATEGORY: Record<string, PatternName> = {
  tops: 'tee',
  bottoms: 'trousers',
  dresses: 'dress',
  outerwear: 'coat',
  bags: 'bag',
  footwear: 'shoes',
  accessories: 'hat',
};

function drawing(name: PatternName): string {
  const { size, cut, folds, tape, dark, cloth, grain }: Pattern =
    PATTERNS[name];
  const [w, h] = size;
  const arrow =
    grain &&
    `M${grain[0]} ${grain[1]}V${grain[2]}m-5-7 5 7 5-7M${grain[0] - 5} ${grain[1] + 7}l5-7 5 7`;
  return [
    `<svg class="pattern" aria-hidden="true" viewBox="0 0 ${w} ${h}">`,
    `<path class="pattern__paper"${cloth ? ` style="fill:${cloth}"` : ''} d="${cut}"/>`,
    tape && `<path class="pattern__tape" d="${tape}"/>`,
    // Stitches run just inside the edge: the same shape, a little smaller
    `<path class="pattern__stitch" d="${cut}"/>`,
    dark && `<path class="pattern__dark" d="${dark}"/>`,
    folds && `<path class="pattern__fold" d="${folds}"/>`,
    arrow && `<path class="pattern__fold" d="${arrow}"/>`,
    `<path class="pattern__edge" pathLength="1" d="${cut}"/>`,
    '</svg>',
  ]
    .filter(Boolean)
    .join('');
}

const hanging = (hangs: Hanging, w: number, h: number, art: string) =>
  `<span class="hang hang--${hangs}" data-hang style="--w:${w};--h:${h}"><span class="hang__hook"></span><span class="hang__box">${art}</span></span>`;

/** Three pieces on the rail. Goes inside .wardrobe-empty.on-rail. */
export function emptyArt(name?: string): string {
  const key = name && Object.hasOwn(SCENES, name) ? name : 'wardrobe';
  const pieces = SCENES[key].map((piece) => {
    if (typeof piece === 'object') {
      const [w, h] = MADE_UP[piece.made];
      // Drawn at a larger scale than the patterns
      return hanging(
        'hanger',
        w * 0.62,
        h * 0.62,
        `<img src="/assets/garments/${piece.made}.svg" alt="" />`,
      );
    }
    const { hangs, size } = PATTERNS[piece];
    return hanging(hangs, size[0], size[1], drawing(piece));
  });
  return `<div class="empty-art empty-art--${key}" aria-hidden="true">${pieces.join('')}</div>`;
}

/** The pattern for one kind of garment, for when there is no photo of it. */
export function standIn(category?: string | null): string {
  const key = String(category ?? '').toLowerCase();
  return drawing(Object.hasOwn(FOR_CATEGORY, key) ? FOR_CATEGORY[key] : 'tee');
}
