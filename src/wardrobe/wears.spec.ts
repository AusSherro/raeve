import { countWears } from './wears';

describe('countWears', () => {
  const entry = (wornAt: Date, ownerId: number): any => ({
    wornAt,
    owner: { id: ownerId },
    outfit: { unwrap: () => ({ garments: { getItems: () => [{ id: 1 }] } }) },
  });
  const log = (date: Date, ownerId: number): any => ({
    date,
    owner: { id: ownerId },
    garment: { id: 1 },
  });

  it('counts one wear for a day that is both ticked and logged', () => {
    const entries = [entry(new Date(2026, 2, 4, 12), 1)];
    expect(countWears(entries, [log(new Date(2026, 2, 4, 8), 1)])).toEqual(
      new Map([[1, 1]]),
    );
  });

  it('counts other days and other people separately', () => {
    const entries = [entry(new Date(2026, 2, 4, 12), 1)];
    const logs = [
      log(new Date(2026, 2, 5, 8), 1),
      log(new Date(2026, 2, 4, 8), 2),
    ];
    expect(countWears(entries, logs)).toEqual(new Map([[1, 3]]));
  });
});
