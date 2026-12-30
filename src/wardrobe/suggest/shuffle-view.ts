import type { I18nContext } from 'nestjs-i18n';
import type { Garment } from '../../dal/entity/garment.entity';
import type { DressLevel, Reason } from './outfit-engine';
import { ratingView } from './rating-view';
import type { OutfitSuggestion } from './outfit-suggestion.service';

export const DRESS_LEVELS: DressLevel[] = ['casual', 'smart', 'formal'];

/** Links on the page carry the choices, so there is nothing to store. */
export function buildShuffleView(
  suggestion: OutfitSuggestion,
  chosen: { dress?: DressLevel; keep: number[] },
  i18n: I18nContext,
) {
  const { garments, weather } = suggestion;
  const ids = garments.map(({ id }) => id);
  const kept = chosen.keep.filter((id) => ids.includes(id));
  const link = (dress?: DressLevel) => {
    const query = new URLSearchParams();
    if (dress) query.set('dress', dress);
    if (kept.length) query.set('keep', kept.join(','));
    const changing = ids.filter((id) => !kept.includes(id));
    if (changing.length) query.set('avoid', changing.join(','));
    return `/outfits/shuffle?${query}`;
  };

  return {
    pieces: garments.map((garment) => ({
      id: garment.id,
      name: garment.name,
      category: garment.category,
      color: garment.color,
      photo: garment.photo,
      kept: kept.includes(garment.id),
    })),
    reasons: suggestion.reasons.map((reason) =>
      reasonText(reason, garments, i18n),
    ),
    rating: ratingView(ids, suggestion.liked, 'today'),
    weather,
    weatherProblem: suggestion.weatherProblem,
    // The town is enough; the state and country only helped to find it.
    placeName: suggestion.placeName?.split(',')[0],
    unread: suggestion.unread,
    dress: chosen.dress,
    builderHref: `/outfits/new?pieces=${ids.join(',')}`,
    dressOptions: [undefined, ...DRESS_LEVELS].map((level) => ({
      label: i18n.t(`lang.DRESS_${(level ?? 'any').toUpperCase()}`),
      href: link(level),
      active: level === chosen.dress,
    })),
  };
}

export function reasonText(
  reason: Reason,
  garments: Garment[],
  i18n: I18nContext,
): string {
  const garment =
    'pieceId' in reason
      ? garments.find(({ id }) => id === reason.pieceId)
      : undefined;
  return i18n.t(`lang.WHY_${reason.kind.toUpperCase()}`, {
    args: {
      name: garment?.name || garment?.category,
      fabric:
        'fabric' in reason
          ? i18n.t(`lang.FABRIC_${reason.fabric.toUpperCase()}`)
          : undefined,
    },
  });
}
