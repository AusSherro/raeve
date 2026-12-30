import type { Garment } from '../../dal/entity/garment.entity';
import { GarmentCategory } from '../garment-category.enum';
import type { Slot } from '../suggest/garment-look';
import { judge } from './closest';
import { matchLook, type OwnedPiece, type WornPiece } from './match-look';
import { readPicks } from './recreate-view';
import { addPhotos, tidy } from './recreate.service';

const NAVY = '#1f2a4d';
const WHITE = '#f6f5f2';
const RED = '#b3202c';
const BLACK = '#161616';

const worn = (slot: Slot, type: string, color: string): WornPiece => ({
  slot,
  type,
  category: GarmentCategory.TOPS,
  colors: [color],
  pattern: 'plain',
});

const owned = (
  id: number,
  slot: Slot,
  type: string,
  color: string,
): OwnedPiece => ({
  garment: { id, name: `${color} ${type}` } as Garment,
  piece: { id, slot, colors: [color], daysSinceWorn: null },
  features: { type, colors: [color], pattern: 'plain' },
});

const ids = (garments: Garment[]) => garments.map(({ id }) => id);

describe('matchLook', () => {
  const wardrobe = [
    owned(1, 'top', 't_shirt', RED),
    owned(2, 'top', 't_shirt', WHITE),
    owned(3, 'bottom', 'jeans', NAVY),
    owned(4, 'bottom', 'skirt', BLACK),
    owned(5, 'bag', 'backpack', RED),
  ];

  it('picks the closest garment for each piece', () => {
    const { matches, extra } = matchLook(
      [worn('top', 't_shirt', WHITE), worn('bottom', 'trousers', NAVY)],
      wardrobe,
      new Map(),
    );
    expect(matches.map(({ chosen }) => chosen?.id)).toEqual([2, 3]);
    expect(matches[0].level).toBe('close');
    expect(ids(matches[0].options)).toEqual([2, 1]);
    expect(extra).toEqual([]);
  });

  it('says what is missing, without a poor stand-in for a bag', () => {
    const { matches } = matchLook(
      [
        worn('footwear', 'boots', BLACK),
        worn('bag', 'handbag', '#2f7d4a'),
        worn('bottom', 'shorts', RED),
      ],
      wardrobe,
      new Map(),
    );
    expect(matches.map(({ level }) => level)).toEqual(['none', 'none', 'far']);
    // It can still be chosen by hand.
    expect(ids(matches[1].options)).toEqual([5]);
  });

  it('follows what was picked, and uses nothing twice', () => {
    const look = [
      worn('top', 't_shirt', WHITE),
      worn('bottom', 'jeans', NAVY),
      worn('top', 't_shirt', WHITE),
    ];
    const { matches } = matchLook(look, wardrobe, readPicks('2:2,1:0'));
    expect(matches.map(({ chosen }) => chosen?.id)).toEqual([1, undefined, 2]);
    expect(matches[1].leftOut).toBe(true);
  });

  it('adds something below a photo that ends at the waist', () => {
    const look = [worn('top', 't_shirt', WHITE)];
    const { extra } = matchLook(look, wardrobe, new Map());
    expect(extra).toHaveLength(1);
    expect([3, 4]).toContain(extra[0].id);
  });

  it('looks among coats for what may be a cardigan or a jacket', () => {
    const blazer = owned(6, 'outerwear', 'blazer', NAVY);
    const { matches } = matchLook(
      [worn('top', 'blazer', NAVY), worn('bottom', 'jeans', NAVY)],
      [...wardrobe, blazer],
      new Map(),
    );
    expect(matches[0].chosen?.id).toBe(6);
  });

  it("doesn't put a coat on as a blouse", () => {
    const coat = owned(6, 'outerwear', 'coat', WHITE);
    const { matches } = matchLook(
      [worn('top', 'blouse', WHITE)],
      [owned(1, 'top', 't_shirt', RED), coat],
      new Map(),
    );
    expect(ids(matches[0].options)).toEqual([1]);
  });
});

describe('judge', () => {
  const tee = { type: 't_shirt', colors: [WHITE], pattern: 'plain' };

  it('needs the colour and the kind to agree', () => {
    expect(judge(tee, tee)).toBe('close');
    expect(judge(tee, { ...tee, colors: [RED] })).not.toBe('close');
    expect(judge(tee, { ...tee, type: 'hoodie' })).not.toBe('close');
    expect(judge(tee, { type: 'hoodie', colors: [RED] })).toBe('far');
  });
});

describe('tidy', () => {
  it('keeps the largest piece of each kind, in wearing order', () => {
    const shoes = worn('footwear', 'boots', BLACK);
    const dress = worn('dress', 'dress', RED);
    const lining = worn('dress', 'dress', WHITE);
    expect(tidy([shoes, dress, lining])).toEqual([dress, shoes]);
  });

  it('takes a top in the colour of the dress for a part of it', () => {
    const dress = worn('dress', 'dress', RED);
    const sleeves = worn('top', 'blouse', '#b8242f');
    const cardigan = worn('top', 'cardigan', WHITE);
    expect(tidy([dress, sleeves])).toEqual([dress]);
    expect(tidy([dress, cardigan])).toEqual([cardigan, dress]);
  });
});

describe('addPhotos', () => {
  const item = (slot: Slot, type: string, color: string) => ({
    slot,
    type,
    colors: [color],
    pattern: 'plain',
    name: `${type} in the photo`,
  });

  it('shows the cut-out of a jacket and T-shirt with the jacket', () => {
    const image = Buffer.from('cut-out');
    const pieces = addPhotos(
      [item('top', 't_shirt', WHITE), item('outerwear', 'blazer', NAVY)],
      [{ ...worn('top', 'shirt', NAVY), image }],
    );
    expect(pieces.map(({ slot }) => slot)).toEqual(['outerwear', 'top']);
    expect(pieces.map(({ image }) => image)).toEqual([image, undefined]);
  });

  it('keeps cut-outs with their own piece', () => {
    const image = Buffer.from('cut-out');
    const [top, bottom] = addPhotos(
      [item('bottom', 'jeans', NAVY), item('top', 't_shirt', WHITE)],
      [{ ...worn('bottom', 'trousers', NAVY), image }],
    );
    expect(top.image).toBeUndefined();
    expect(bottom.image).toBe(image);
    expect(bottom.type).toBe('jeans');
  });
});
