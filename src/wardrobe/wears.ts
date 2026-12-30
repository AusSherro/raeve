import type { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import type { WearLog } from '../dal/entity/wear-log.entity';

export interface Wear {
  garmentId: number;
  date: Date;
}

/**
 * Every wear of every garment. Something ticked as worn in the calendar and
 * also logged as worn by the same person that day was only worn once.
 */
export function toWears(entries: OutfitCalendar[], logs: WearLog[]): Wear[] {
  const wears = new Map<string, Wear>();
  const add = (garmentId: number, date: Date, ownerId?: number) => {
    const key = `${garmentId}/${ownerId ?? ''}/${date.toDateString()}`;
    if (!wears.has(key)) wears.set(key, { garmentId, date });
  };
  for (const entry of entries) {
    for (const garment of entry.outfit.unwrap().garments.getItems()) {
      add(garment.id, entry.wornAt!, entry.owner?.id);
    }
  }
  for (const log of logs) add(log.garment.id, log.date, log.owner?.id);
  return [...wears.values()];
}

/** How often each garment was worn. */
export function countWears(
  entries: OutfitCalendar[],
  logs: WearLog[],
): Map<number, number> {
  return tally(toWears(entries, logs));
}

export function tally(wears: Wear[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const { garmentId } of wears) {
    counts.set(garmentId, (counts.get(garmentId) ?? 0) + 1);
  }
  return counts;
}
