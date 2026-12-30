import type { I18nContext } from 'nestjs-i18n';
import type { Garment } from '../../dal/entity/garment.entity';
import type { Match, Picks } from './match-look';
import type { RecreatedLook } from './recreate.service';

/** Read "0:12,2:0": garment 12 for the first piece, and none for the third. */
export function readPicks(value: unknown): Picks {
  const pairs = typeof value === 'string' ? value.split(',').slice(0, 20) : [];
  return new Map(
    pairs
      .map((pair) => /^(\d{1,2}):(\d{1,9})$/.exec(pair))
      .flatMap((found) =>
        found ? [[Number(found[1]), Number(found[2])] as const] : [],
      ),
  );
}

/** Links on the page carry the choices, so there is nothing to store. */
export function buildRecreateView(
  id: string,
  { matches, extra, asked, problem }: RecreatedLook,
  picks: Picks,
  i18n: I18nContext,
) {
  const link = (index: number, garmentId: number) => {
    const next = new Map(picks).set(index, garmentId);
    const query = [...next].map((pair) => pair.join(':')).join(',');
    return `/recreate/${id}?pick=${query}`;
  };
  const swap = (index: number, garmentId: number) => {
    const page = link(index, garmentId);
    return { page, part: page.replace('?', '/result?') };
  };
  const nameOf = ({ worn }: Match): string =>
    worn.name || i18n.t(`lang.CATEGORY_${worn.category.toUpperCase()}`);
  const missing = matches.filter(
    ({ level, leftOut }) => !leftOut && (level === 'far' || level === 'none'),
  );
  const pieces = [...matches.flatMap(({ chosen }) => chosen ?? []), ...extra];

  return {
    id,
    asked,
    problemKey: problem && `lang.AI_PROBLEM_${problem.toUpperCase()}`,
    empty: !matches.length,
    verdict: i18n.t(`lang.RECREATE_${verdict(matches, missing)}`),
    missing: missing.map(nameOf).join(', '),
    pieces: pieces.map(toPiece),
    builderHref: `/outfits/new?pieces=${pieces.map(({ id }) => id).join(',')}`,
    rows: matches.map((match, index) => {
      const { worn, options, chosen, level, leftOut } = match;
      const isMissing = missing.includes(match);
      return {
        name: nameOf(match),
        category: worn.category,
        image:
          worn.image &&
          `/recreate/${id}/piece/${index}${asked ? '?asked' : ''}`,
        level,
        levelLabel: i18n.t(
          `lang.RECREATE_LEVEL_${leftOut ? 'OUT' : level.toUpperCase()}`,
        ),
        options: options.map((garment) => ({
          ...toPiece(garment),
          active: garment === chosen,
          href: swap(index, garment.id),
        })),
        leftOut,
        without: options.length && !!chosen && swap(index, 0),
        wishHref: isMissing ? wishLink(match, nameOf(match)) : undefined,
      };
    }),
    extra: extra.map(toPiece),
  };
}

const toPiece = ({ id, name, category, color, photo }: Garment) => ({
  id,
  name,
  category,
  color,
  photo,
});

function verdict(matches: Match[], missing: Match[]): string {
  if (missing.length === matches.length) return 'NONE';
  if (missing.length) return 'PARTLY';
  return matches.every(({ level }) => level === 'close') ? 'CLOSE' : 'NEAR';
}

/** The add form, set to the wishlist, to look for the piece in a shop. */
function wishLink({ worn }: Match, name: string): string {
  const fields = {
    wishlist: 'true',
    name,
    category: worn.category,
    color: worn.color ?? '',
  };
  return `/wardrobe/new?${new URLSearchParams(fields)}`;
}
