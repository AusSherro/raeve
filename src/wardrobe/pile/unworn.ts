import type { Garment } from '../../dal/entity/garment.entity';
import { GarmentCategory } from '../garment-category.enum';
import { GarmentStatus } from '../garment-status.enum';
import type { Wear } from '../wears';

const DAY = 24 * 60 * 60 * 1000;
/** Half a year without a wear, for clothes that suit most weather. */
const PATIENCE_DAYS = 182;
/** Coats and summer dresses get every season once before they are pointed at. */
const SEASONAL_PATIENCE_DAYS = 365;
/**
 * Going unworn only means something if wears are being ticked off. Without
 * this many days of them, the person may just not be using that button.
 */
const RECORDED_DAYS = 20;

export interface UnwornGarment {
  garment: Garment;
  lastWornAt?: Date;
  /** When Raeve first knew about it. */
  arrivedAt: Date;
}

/**
 * Clothes that have gone unworn long enough to ask about, longest first.
 *
 * Raeve only knows about wears since a garment was added, so the clock starts
 * then at the earliest, whatever its purchase date says. Garments without a
 * photo have no such date and are left alone.
 */
export function findUnworn(
  garments: Garment[],
  wears: Wear[],
  now = new Date(),
): UnwornGarment[] {
  const lastWorn = new Map<number, Date>();
  for (const { garmentId, date } of wears) {
    const latest = lastWorn.get(garmentId);
    if (!latest || date > latest) lastWorn.set(garmentId, date);
  }
  const recordedDays = [
    ...new Map(wears.map(({ date }) => [date.toDateString(), date])).values(),
  ];

  return garments
    .flatMap((garment) => {
      if (
        garment.wishlist ||
        garment.pile ||
        garment.goneAt ||
        garment.status !== GarmentStatus.AVAILABLE
      ) {
        return [];
      }
      const arrivedAt = arrivalOf(garment);
      if (!arrivedAt) return [];
      const lastWornAt = lastWorn.get(garment.id);
      const quietSince = Math.max(
        arrivedAt.getTime(),
        lastWornAt?.getTime() ?? 0,
        garment.keptAt?.getTime() ?? 0,
      );
      const patience = isSeasonal(garment)
        ? SEASONAL_PATIENCE_DAYS
        : PATIENCE_DAYS;
      if (now.getTime() - quietSince < patience * DAY) return [];
      const recorded = recordedDays.filter(
        (date) => date.getTime() > quietSince,
      ).length;
      if (recorded < RECORDED_DAYS) return [];
      return [{ garment, lastWornAt, arrivedAt, quietSince }];
    })
    .sort((a, b) => a.quietSince - b.quietSince)
    .map(({ garment, lastWornAt, arrivedAt }) => ({
      garment,
      lastWornAt,
      arrivedAt,
    }));
}

function isSeasonal({ category, tags }: Garment): boolean {
  return (
    category === (GarmentCategory.OUTERWEAR as string) || !!tags?.season?.length
  );
}

/** Its first photo's upload, or the day it was bought if that came later. */
function arrivalOf(garment: Garment): Date | undefined {
  const photos = [
    ...(garment.photo ? [garment.photo] : []),
    ...garment.photos.getItems(),
  ];
  const uploads = photos
    .map(({ createdOn }) => new Date(createdOn).getTime())
    .filter((time) => !Number.isNaN(time));
  if (!uploads.length) return undefined;
  const bought = garment.purchasedAt
    ? new Date(`${garment.purchasedAt}T00:00:00`).getTime()
    : 0;
  return new Date(Math.max(Math.min(...uploads), bought || 0));
}
