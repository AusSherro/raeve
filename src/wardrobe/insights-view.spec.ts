import {
  costCurve,
  type InsightGarment,
  LAST_WORN,
  lastWornGroup,
  layOutRail,
  measureWears,
} from './insights-view';

const garment = (
  id: number,
  extra: Partial<InsightGarment> = {},
): InsightGarment => ({ id, category: 'tops', wearCount: 0, ...extra });

describe('insights view', () => {
  describe('measureWears', () => {
    it('shows a small wardrobe whole, worn or not', () => {
      const all = [garment(1), garment(2, { wearCount: 1 }), garment(3)];
      const tapes = measureWears([all[1]], all);
      expect(tapes.garments.map((g) => g.id)).toEqual([2, 1, 3]);
      expect(tapes).toMatchObject({ showsAll: true, scale: 10, unit: 1 });
    });

    it('ranks a bigger wardrobe without filling in unworn garments', () => {
      const all = Array.from({ length: 9 }, (_, i) =>
        garment(i, { wearCount: i < 2 ? 60 : 0 }),
      );
      const tapes = measureWears(all.slice(0, 2), all);
      expect(tapes.garments.map((g) => g.id)).toEqual([0, 1]);
      expect(tapes).toMatchObject({ showsAll: false, scale: 60, unit: 5 });
      expect(tapes.garments[0].marks).toEqual([25, 50]);
    });

    it('knows what was already worn today', () => {
      const now = new Date(2026, 5, 15, 20);
      const all = [
        garment(1, { lastWornAt: new Date(2026, 5, 15) }),
        garment(2, { lastWornAt: new Date(2026, 5, 14) }),
      ];
      const { garments } = measureWears([], all, now);
      expect(garments.map((g) => g.wornToday)).toEqual([true, false]);
    });
  });

  it('places every garment once in each order, largest group first', () => {
    const rail = layOutRail(
      [
        garment(1, { category: 'dresses', color: 'red' }),
        garment(2, { color: 'blue' }),
        garment(3, { color: 'blue' }),
        garment(4),
      ],
      [{ key: (g) => g.category }, { key: (g) => g.color }],
    );
    expect(rail.groups[0].map((g) => [g.key, g.count])).toEqual([
      ['tops', 3],
      ['dresses', 1],
    ]);
    // Garments without a colour come last, however many there are.
    expect(rail.groups[1].map((g) => g.key)).toEqual(['blue', 'red', '']);
    for (const order of [0, 1]) {
      const places = rail.items.map((g) => g.at[order]);
      expect(new Set(places).size).toBe(4);
      expect(Math.max(...places) + rail.item).toBeLessThanOrEqual(rail.width);
    }
  });

  it('groups by how long ago something was worn', () => {
    const now = new Date(2026, 5, 15);
    const dates = [
      new Date(2026, 5, 1),
      new Date(2026, 0, 1),
      new Date(2024, 0, 1),
      undefined,
    ];
    expect(dates.map((date) => lastWornGroup(date, now))).toEqual(LAST_WORN);
  });

  it('draws the cost from full price down to the latest wear', () => {
    const curve = costCurve(90, 2);
    expect(curve.past.startsWith('0,0 ')).toBe(true);
    expect(curve.past.endsWith(`${curve.x},${curve.y}`)).toBe(true);
    expect(curve.y).toBe(50);
    expect(curve.nextCost).toBe(30);
    expect(costCurve(90, 1).x).toBe(0);
  });
});
