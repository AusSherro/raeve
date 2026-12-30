/** Turns wardrobe figures into the shapes the insights page draws. */

export interface InsightGarment {
  id: number;
  name?: string;
  category: string;
  color?: string;
  photo?: string | null;
  wearCount: number;
  lastWornAt?: Date;
}

/* ── Tape measures ──────────────────────────────────────────────────────── */

const TAPES = 5;
/** Below this many wears the tape isn't full, so one wear never looks huge. */
const SHORTEST_SCALE = 10;

/**
 * The most worn garments, each with a tape as long as its wears. A wardrobe too
 * small to rank shows everything in it, worn or not.
 */
export function measureWears(
  mostWorn: InsightGarment[],
  garments: InsightGarment[],
  now = new Date(),
) {
  const showsAll = garments.length <= TAPES;
  const shown = mostWorn.slice(0, TAPES);
  if (!shown.length || showsAll) {
    const ids = new Set(shown.map((garment) => garment.id));
    const rest = garments.filter((garment) => !ids.has(garment.id));
    shown.push(...rest.slice(0, TAPES - shown.length));
  }
  const scale = Math.max(SHORTEST_SCALE, ...shown.map((g) => g.wearCount));
  // Marks closer together than this would run into each other.
  const unit = scale <= 40 ? 1 : scale <= 200 ? 5 : 25;
  const today = now.toDateString();
  const wornToday = new Set(
    garments
      .filter((garment) => garment.lastWornAt?.toDateString() === today)
      .map((garment) => garment.id),
  );
  return {
    scale,
    unit,
    showsAll,
    garments: shown.map((garment) => ({
      ...garment,
      wornToday: wornToday.has(garment.id),
      marks: Array.from(
        { length: Math.floor((garment.wearCount - 1) / (unit * 5)) },
        (_, i) => (i + 1) * unit * 5,
      ),
    })),
  };
}

/* ── The whole wardrobe on one rail ─────────────────────────────────────── */

export interface RailGrouping {
  /** Which group a garment belongs in, or undefined to put it last. */
  key: (garment: InsightGarment) => string | undefined;
  /** Fixed order of the groups. Biggest first when left out. */
  order?: string[];
}

/** Distances are in ems, and the page scales the em to fit. */
const RAIL_WIDTH = 84;

/**
 * Places every garment along one rail, once for each way of sorting it, so the
 * page can slide them from one order to another.
 */
export function layOutRail(
  garments: InsightGarment[],
  groupings: RailGrouping[],
) {
  const item = garments.length <= 6 ? 10 : 11;
  const items = garments.map((garment) => ({
    ...garment,
    at: [] as number[],
  }));
  const layouts = groupings.map(({ key, order }, index) => {
    const groups = new Map<string, typeof items>();
    for (const garment of items) {
      const group = key(garment) ?? '';
      groups.set(group, [...(groups.get(group) ?? []), garment]);
    }
    const sorted = [...groups].sort(([a, inA], [b, inB]) =>
      order
        ? order.indexOf(a) - order.indexOf(b)
        : Number(a === '') - Number(b === '') || inB.length - inA.length,
    );

    const lead = item * (garments.length <= 6 ? 1.05 : 0.62);
    const spare = garments.length - sorted.length;
    const step = spare
      ? Math.min(
          item * 0.95,
          Math.max(1.5, (RAIL_WIDTH - sorted.length * lead) / spare),
        )
      : 0;
    let x = 0;
    const labels = sorted.map(([group, members]) => {
      const start = x;
      members.forEach((garment, i) => {
        garment.at[index] = round(start + i * step);
      });
      x += (members.length - 1) * step + lead;
      return { key: group, count: members.length, at: round(start) };
    });
    return { labels, width: x - lead + item };
  });
  return {
    items,
    item,
    width: round(Math.max(item, ...layouts.map((layout) => layout.width))),
    groups: layouts.map((layout) => layout.labels),
  };
}

/** How long ago something was worn, as a group on the rail. */
export const LAST_WORN = ['month', 'year', 'older', 'never'];

export function lastWornGroup(
  lastWornAt: Date | undefined,
  now = new Date(),
): string {
  if (!lastWornAt) return 'never';
  const month = new Date(now);
  month.setDate(month.getDate() - 30);
  if (lastWornAt >= month) return 'month';
  const year = new Date(now);
  year.setFullYear(year.getFullYear() - 1);
  return lastWornAt >= year ? 'year' : 'older';
}

/* ── Cost per wear ──────────────────────────────────────────────────────── */

const CURVE_POINTS = 48;

/**
 * How the cost per wear has come down and where it goes next, drawn in a box of
 * 100 by 100 with the full price at the top and nothing at the bottom.
 */
export function costCurve(price: number, wears: number) {
  const last = Math.max(8, Math.ceil(wears * 1.5));
  const x = (n: number) => ((n - 1) / (last - 1)) * 100;
  const y = (n: number) => 100 - 100 / n;
  const line = (from: number, to: number) =>
    Array.from({ length: CURVE_POINTS + 1 }, (_, i) => {
      // Closer together at the start, where the curve bends most.
      const n = from + (to - from) * (i / CURVE_POINTS) ** 2;
      return `${round(x(n))},${round(y(n))}`;
    }).join(' ');
  return {
    past: line(1, wears),
    future: line(wears, last),
    x: round(x(wears)),
    y: round(y(wears)),
    nextCost: price / (wears + 1),
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
