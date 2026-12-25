import type { FilterQuery } from '@mikro-orm/core';
import type { Garment } from '../dal/entity/garment.entity';

/**
 * Garments a person may see and use: their own, plus those other household
 * profiles have shared.  Login accounts never see each other's garments.
 */
export function visibleGarments(
  profilesEnabled: boolean,
  userId?: number,
): FilterQuery<Garment> {
  if (userId == null) return { owner: null };
  if (!profilesEnabled) return { owner: { id: userId } };
  return {
    $or: [
      { owner: { id: userId } },
      { shared: true, owner: { isProfile: true } },
    ],
  };
}

/** Narrow a filter to what a person may see. */
export function withVisibility(
  filters: FilterQuery<Garment>,
  profilesEnabled: boolean,
  userId?: number,
): FilterQuery<Garment> {
  const visible = visibleGarments(profilesEnabled, userId);
  return '$or' in (visible as object)
    ? { $and: [visible, filters] }
    : { ...(visible as object), ...(filters as object) };
}
