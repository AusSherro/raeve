import { suggestForDay } from './day-outfit';

describe('suggestForDay', () => {
  const tee = { id: 1, slot: 'top' as const, colors: [], warmth: 2 };
  const jumper = { id: 2, slot: 'top' as const, colors: [], warmth: 4 };
  const jeans = { id: 3, slot: 'bottom' as const, colors: [] };
  const uses = new Map([[tee.id, ['2027-01-04']]]);
  const ids = (pieces: (typeof tee | typeof jeans)[], high: number) =>
    suggestForDay(pieces, uses, {
      date: '2027-01-06',
      weather: { low: high - 10, high, rainChance: 0 },
    })?.pieces.map(({ id }) => id);

  it('repeats a tee rather than wearing a jumper in the heat', () => {
    expect(ids([tee, jumper, jeans], 37)).toEqual([tee.id, jeans.id]);
    expect(ids([tee, jumper, jeans], 16)).toEqual([jumper.id, jeans.id]);
  });

  it('still suggests the jumper when it is the only top', () => {
    expect(ids([jumper, jeans], 37)).toEqual([jumper.id, jeans.id]);
  });
});
