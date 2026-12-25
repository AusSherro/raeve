import { type Piece, suggestOutfit } from './outfit-engine';
import { isSameOutfit, learnTaste, type Rating, toRatedPiece } from './taste';

const NAVY = '#1f2a44';
const RED = '#c81e1e';
const GREY = '#8c8c8c';

const piece = (id: number, slot: Piece['slot'], color = '#222222'): Piece => ({
  id,
  slot,
  colors: [color],
  daysSinceWorn: 14,
});
const rate = (liked: boolean, ...pieces: Piece[]): Rating => ({
  liked,
  pieces: pieces.map(toRatedPiece),
});
/** How often each outfit comes up, since every suggestion includes chance. */
const tally = (wardrobe: Piece[], ratings: Rating[], times = 200) => {
  const taste = learnTaste(ratings);
  const counts = new Map<string, number>();
  for (let i = 0; i < times; i++) {
    const outfit = suggestOutfit(wardrobe, { taste })!.pieces;
    const key = outfit.map(({ id }) => id).join('+');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};

describe('learning taste', () => {
  const tops = [1, 2, 3].map((id) => piece(id, 'top'));
  const bottoms = [4, 5].map((id) => piece(id, 'bottom'));
  const wardrobe = [...tops, ...bottoms];

  it('stops suggesting an outfit that was turned down', () => {
    const counts = tally(wardrobe, [rate(false, tops[0], bottoms[0])]);
    expect(counts.get('1+4') ?? 0).toBe(0);
    // It says little about the pieces with other things
    expect(counts.get('1+5')).toBeGreaterThan(0);
    expect(counts.get('2+4')).toBeGreaterThan(0);
  });

  it('suggests a liked outfit more, without dropping the others', () => {
    const before = tally(wardrobe, []).get('1+4') ?? 0;
    const likes = Array.from({ length: 5 }, () =>
      rate(true, tops[0], bottoms[0]),
    );
    const after = tally(wardrobe, likes);
    expect(after.get('1+4')).toBeGreaterThan(before);
    expect(after.size).toBeGreaterThanOrEqual(4);
  });

  it('carries a dislike of a colour over to clothes never rated', () => {
    const ratings = [11, 12, 13].map((id) =>
      rate(false, piece(id, 'top', RED), piece(id + 10, 'bottom', NAVY)),
    );
    const wardrobe = [
      piece(1, 'top', RED),
      piece(2, 'top', GREY),
      piece(3, 'bottom', NAVY),
    ];
    // Red goes better with navy, until someone says otherwise
    expect(tally(wardrobe, []).get('2+3') ?? 0).toBeLessThan(70);
    expect(tally(wardrobe, ratings).get('2+3')).toBeGreaterThan(110);
  });

  it('still offers something when everything was turned down', () => {
    const only = [tops[0], bottoms[0]];
    expect(tally(only, [rate(false, ...only)], 1).get('1+4')).toBe(1);
  });

  it('mentions a favourite piece as a reason', () => {
    const only = [tops[0], bottoms[0]];
    const reasons = (ratings: Rating[]) =>
      suggestOutfit(only, { taste: learnTaste(ratings) })!.reasons;
    expect(reasons([rate(true, tops[0], bottoms[1])])).toContainEqual({
      kind: 'liked',
      pieceId: 1,
    });
    const mixed = [
      rate(true, tops[0], bottoms[1]),
      rate(false, tops[0], bottoms[0]),
    ];
    expect(reasons(mixed).some(({ kind }) => kind === 'liked')).toBe(false);
  });
});

describe('isSameOutfit', () => {
  const ids = (...list: (number | null)[]) =>
    list.map((garmentId) => ({ garmentId }));

  it('ignores the order, but not missing or extra pieces', () => {
    expect(isSameOutfit(ids(1, 2), ids(2, 1))).toBe(true);
    expect(isSameOutfit(ids(1, 2), ids(1))).toBe(false);
    expect(isSameOutfit(ids(1, 2), ids(1, 3))).toBe(false);
    expect(isSameOutfit(ids(1, null), ids(1, null))).toBe(false);
  });
});
