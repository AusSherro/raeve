import type { Garment } from '../../dal/entity/garment.entity';
import { GarmentStatus } from '../garment-status.enum';
import { findUnworn } from './unworn';

const NOW = new Date('2027-08-01T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

const garment = (data: Partial<Garment> & { addedDaysAgo?: number }) => {
  const { addedDaysAgo = 200, ...rest } = data;
  return {
    id: 1,
    category: 'tops',
    status: GarmentStatus.AVAILABLE,
    wishlist: false,
    photo: { createdOn: daysAgo(addedDaysAgo).toISOString() },
    photos: { getItems: () => [] },
    ...rest,
  } as unknown as Garment;
};

/** Another garment, worn every few days all year. */
const RECORDED = Array.from({ length: 60 }, (_, i) => ({
  garmentId: 99,
  date: daysAgo(i * 6),
}));

const found = (item: Garment, wears = RECORDED) =>
  findUnworn([item], wears, NOW).length > 0;

describe('findUnworn', () => {
  it('points at clothes without a wear in half a year', () => {
    expect(found(garment({}))).toBe(true);
    expect(found(garment({ addedDaysAgo: 170 }))).toBe(false);
  });

  it('leaves a new wardrobe alone, however old the clothes are', () => {
    expect(found(garment({ addedDaysAgo: 5, purchasedAt: '2019-01-01' }))).toBe(
      false,
    );
  });

  it('starts at the purchase for something that was a wish before', () => {
    expect(
      found(garment({ addedDaysAgo: 400, purchasedAt: '2027-06-01' })),
    ).toBe(false);
  });

  it('counts from the last wear, whoever wore it', () => {
    const worn = (days: number) => [
      ...RECORDED,
      { garmentId: 1, date: daysAgo(days) },
    ];
    expect(found(garment({ addedDaysAgo: 390 }), worn(30))).toBe(false);
    expect(found(garment({ addedDaysAgo: 390 }), worn(190))).toBe(true);
  });

  it('says nothing when wears are hardly ever recorded', () => {
    expect(found(garment({}), [])).toBe(false);
    expect(found(garment({}), RECORDED.slice(0, 5))).toBe(false);
  });

  it('gives coats and seasonal clothes a year', () => {
    expect(found(garment({ category: 'outerwear' }))).toBe(false);
    expect(found(garment({ tags: { season: ['summer'] } }))).toBe(false);
    expect(
      found(garment({ category: 'outerwear', addedDaysAgo: 370 }), [
        ...RECORDED,
      ]),
    ).toBe(true);
  });

  it('asks again only half a year after "Keep"', () => {
    expect(found(garment({ addedDaysAgo: 390, keptAt: daysAgo(10) }))).toBe(
      false,
    );
    expect(found(garment({ addedDaysAgo: 390, keptAt: daysAgo(190) }))).toBe(
      true,
    );
  });

  it('skips wishes, what is on the pile or gone, and what is lent out', () => {
    expect(found(garment({ wishlist: true }))).toBe(false);
    expect(found(garment({ pile: 'sell' }))).toBe(false);
    expect(found(garment({ goneAt: NOW }))).toBe(false);
    expect(found(garment({ status: GarmentStatus.LENT }))).toBe(false);
  });
});
