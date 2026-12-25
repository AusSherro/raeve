import type { Garment } from '../dal/entity/garment.entity';
import type { LaundryRules } from '../dal/entity/wardrobe-settings.entity';
import { GarmentStatus } from './garment-status.enum';

export const MAX_WEARS_BEFORE_WASH = 99;

/** Keep whole numbers from 1 to 99; anything else means "never move it". */
export function parseLaundryRules(
  raw: Record<string, unknown> | undefined,
): LaundryRules {
  const rules: LaundryRules = {};
  for (const [category, value] of Object.entries(raw ?? {})) {
    const wears = Number(value);
    if (
      Number.isInteger(wears) &&
      wears >= 1 &&
      wears <= MAX_WEARS_BEFORE_WASH
    ) {
      rules[category.trim().toLowerCase()] = wears;
    }
  }
  return rules;
}

/** Whether a garment has been worn often enough to need a wash. */
export function isDueForWash(garment: Garment, rules?: LaundryRules): boolean {
  const limit = rules?.[garment.category.trim().toLowerCase()];
  return limit != null && garment.wearsSinceWash >= limit;
}

/** Set a garment's status. Leaving the laundry means it has been washed. */
export function changeStatus(garment: Garment, status: GarmentStatus): void {
  if (
    garment.status === GarmentStatus.LAUNDRY &&
    status !== GarmentStatus.LAUNDRY
  ) {
    garment.wearsSinceWash = 0;
  }
  garment.status = status;
}
