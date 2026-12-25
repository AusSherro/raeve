import { BetterSqliteDriver } from '@mikro-orm/better-sqlite';
import { MikroORM, type EntityManager } from '@mikro-orm/core';
import { Collection } from '../../dal/entity/collection.entity';
import { File } from '../../dal/entity/file.entity';
import { Garment } from '../../dal/entity/garment.entity';
import { OutfitCalendar } from '../../dal/entity/outfit-calendar.entity';
import { Outfit } from '../../dal/entity/outfit.entity';
import { OutfitRating } from '../../dal/entity/outfit-rating.entity';
import { PasswordReset } from '../../dal/entity/passwordReset.entity';
import { User } from '../../dal/entity/user.entity';
import { UserDevice } from '../../dal/entity/userDevice.entity';
import { WearLog } from '../../dal/entity/wear-log.entity';
import { GarmentStatus } from '../garment-status.enum';
import { GarmentService } from '../garment.service';
import { OutfitSuggestionService } from './outfit-suggestion.service';
import { TasteService } from './taste.service';
import { type PlanChoices, WeekPlanService } from './week-plan.service';

const MONDAY = '2027-01-04';
const TUESDAY = '2027-01-05';

describe('WeekPlanService', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let service: WeekPlanService;
  let suggestions: OutfitSuggestionService;
  let profilesEnabled: boolean;

  beforeEach(async () => {
    orm = await MikroORM.init({
      driver: BetterSqliteDriver,
      dbName: ':memory:',
      entities: [
        Collection,
        File,
        Garment,
        Outfit,
        OutfitCalendar,
        OutfitRating,
        PasswordReset,
        User,
        UserDevice,
        WearLog,
      ],
      allowGlobalContext: true,
    });
    await orm.schema.createSchema();
    em = orm.em;
    profilesEnabled = true;
    const repo = (entity: any): any => em.getRepository(entity);
    const profiles = { isEnabled: () => profilesEnabled } as any;
    const garments = new GarmentService(
      repo(Garment),
      repo(OutfitCalendar),
      undefined as any,
      repo(User),
      repo(WearLog),
      undefined as any,
      undefined as any,
      profiles,
    );
    suggestions = new OutfitSuggestionService(
      garments,
      { findPhotoColors: () => Promise.resolve(new Map()) } as any,
      { get: () => Promise.resolve({ aiEnabled: false }) } as any,
      undefined as any,
      new TasteService(em),
    );
    service = new WeekPlanService(
      em,
      garments,
      profiles,
      suggestions,
      undefined as any,
    );
  });

  afterEach(() => orm.close(true));

  async function addProfile(): Promise<User> {
    const user = em.create(User, { isProfile: true, password: '!' } as any);
    await em.persistAndFlush(user);
    return user;
  }

  async function add(
    category: string,
    owner?: User,
    data: Partial<Garment> = {},
  ): Promise<number> {
    const garment = em.create(Garment, {
      name: category,
      category,
      owner,
      ...data,
    } as any);
    await em.persistAndFlush(garment);
    return garment.id;
  }

  async function addMany(category: string, count: number, owner?: User) {
    const ids: number[] = [];
    for (let i = 0; i < count; i++) ids.push(await add(category, owner));
    return ids;
  }

  const plan = async (user?: User, choices: Partial<PlanChoices> = {}) => {
    em.clear();
    const { days } = await service.plan(user?.id, MONDAY, {
      outfits: new Map(),
      seen: new Map(),
      dress: new Map(),
      ...choices,
    });
    return days.map((day) => ({
      ...day,
      ids: day.garments.map(({ id }) => id),
    }));
  };

  const save = (user: User | undefined, days: Record<string, number[]>) => {
    em.clear();
    return service.save(user?.id, new Map(Object.entries(days)));
  };

  const calendar = async (user?: User) =>
    (
      await em
        .fork()
        .find(
          OutfitCalendar,
          { owner: user?.id ?? null },
          { populate: ['outfit.garments'], orderBy: { date: 'ASC' } },
        )
    ).map((entry) => ({
      date: entry.date.toISOString(),
      outfit: entry.outfit.id,
      ids: entry.outfit
        .unwrap()
        .garments.getItems()
        .map(({ id }) => id),
    }));

  it('fills seven days without wearing a top twice', async () => {
    const tops = await addMany('tops', 7);
    const bottoms = await addMany('bottoms', 3);
    const days = await plan();

    expect(days.map(({ date }) => date)).toEqual(
      ['04', '05', '06', '07', '08', '09', '10'].map((d) => `2027-01-${d}`),
    );
    const worn = days.map(({ ids }) => ids.find((id) => tops.includes(id)));
    expect(new Set(worn)).toEqual(new Set(tops));
    const trousers = days.map(({ ids }) =>
      ids.find((id) => bottoms.includes(id)),
    );
    trousers.forEach((id, i) => {
      expect([trousers[i + 1], trousers[i + 2]]).not.toContain(id);
    });
    expect(days.flatMap(({ repeats }) => repeats)).toEqual([]);
  });

  it('says so when a small wardrobe has to repeat', async () => {
    const [top] = await addMany('tops', 1);
    await addMany('bottoms', 3);
    const days = await plan();
    expect(days.every(({ ids }) => ids.includes(top))).toBe(true);
    expect(days[0].repeats).toEqual([]);
    expect(days[1].repeats).toEqual([top]);
  });

  it('leaves planned days alone and avoids their clothes nearby', async () => {
    const tops = await addMany('tops', 7);
    const bottoms = await addMany('bottoms', 3);
    await save(undefined, { [TUESDAY]: [tops[0], bottoms[0]] });

    const days = await plan();
    expect(days[1].ids).toEqual([]);
    expect(days[1].planned).toHaveLength(1);
    expect(days.flatMap(({ ids }) => ids)).not.toContain(tops[0]);

    expect(await save(undefined, { [TUESDAY]: [tops[1], bottoms[1]] })).toEqual(
      { saved: [], missed: 0 },
    );
    expect(await calendar()).toHaveLength(1);
  });

  it('avoids clothes worn just before the week', async () => {
    const tops = await addMany('tops', 8);
    await addMany('bottoms', 3);
    await em.persistAndFlush(
      em.create(WearLog, {
        date: new Date(2027, 0, 3, 9),
        garment: tops[7],
      } as any),
    );
    const days = await plan();
    expect(days.slice(0, 6).flatMap(({ ids }) => ids)).not.toContain(tops[7]);
  });

  it('swaps only the day that was asked for', async () => {
    await addMany('tops', 9);
    await addMany('bottoms', 4);
    const before = await plan();
    const outfits = new Map(before.map(({ date, ids }) => [date, ids]));
    const after = await plan(undefined, { outfits, swap: TUESDAY });
    after.forEach(({ date, ids }, i) => {
      if (date === TUESDAY) expect(ids).not.toEqual(before[i].ids);
      else expect(ids).toEqual(before[i].ids);
    });
  });

  it('always finds something else to swap in when there is any', async () => {
    const [plain, clash] = [
      await add('tops', undefined, { color: 'black' as any }),
      await add('tops', undefined, { color: 'orange' as any }),
    ];
    const jeans = await add('bottoms', undefined, { color: 'purple' as any });
    const outfits = new Map([[MONDAY, [plain, jeans]]]);
    const [monday] = await plan(undefined, { outfits, swap: MONDAY });
    expect(monday.ids).toEqual([clash, jeans]);

    const only = new Map([[MONDAY, [plain, jeans]]]);
    await em.nativeDelete(Garment, { id: clash });
    const [stuck] = await plan(undefined, { outfits: only, swap: MONDAY });
    expect(stuck.ids).toEqual([plain, jeans]);
    expect(stuck.noOther).toBe(true);
  });

  it('never gives two people the same shared garment on one day', async () => {
    const [me, partner] = [await addProfile(), await addProfile()];
    const coat = await add('outerwear', me, { shared: true });
    await addMany('tops', 7, me);
    await addMany('bottoms', 3, me);
    const [theirTop] = await addMany('tops', 1, partner);
    await save(partner, { [TUESDAY]: [theirTop, coat] });

    const days = await plan(me);
    expect(days[0].ids).toContain(coat);
    expect(days[1].ids).not.toContain(coat);
    expect(days[1].ids).not.toContain(theirTop);
    // Someone else's plan doesn't fill the day
    expect(days[1].ids.length).toBeGreaterThan(0);

    // Taken while this plan was still open
    const [mine] = days[1].ids;
    expect(
      await save(me, { [MONDAY]: days[0].ids, [TUESDAY]: [mine, coat] }),
    ).toEqual({ saved: [MONDAY], missed: 1 });
    expect(await calendar(partner)).toHaveLength(1);
  });

  it("refuses clothes that aren't available to this person", async () => {
    const [me, partner] = [await addProfile(), await addProfile()];
    const top = await add('tops', me);
    const lent = await add('bottoms', me, { status: GarmentStatus.LENT });
    const theirs = await add('bottoms', partner);
    expect(
      await save(me, { [MONDAY]: [top, theirs], [TUESDAY]: [top, lent] }),
    ).toEqual({ saved: [], missed: 2 });
    expect(await calendar(me)).toEqual([]);
  });

  it("learns from each person's own ratings", async () => {
    const [me, partner] = [await addProfile(), await addProfile()];
    const shared = { shared: true };
    const plain = await add('tops', me, shared);
    const loud = await add('tops', me, shared);
    const jeans = await add('bottoms', me, shared);
    const firstDays = async (user: User) => {
      const seen = new Set<string>();
      for (let i = 0; i < 25; i++) seen.add(String((await plan(user))[0].ids));
      return [...seen].sort();
    };

    await suggestions.rate(me.id, [jeans, loud], false);
    expect(await firstDays(me)).toEqual([`${plain},${jeans}`]);
    expect(await firstDays(partner)).toHaveLength(2);

    // Changing one's mind replaces the rating, and taking it back removes it
    const outfits = new Map([[MONDAY, [loud, jeans]]]);
    const likedOnMonday = async () => (await plan(me, { outfits }))[0].liked;
    expect(await likedOnMonday()).toBe(false);
    await suggestions.rate(me.id, [loud, jeans], true);
    expect(await em.count(OutfitRating)).toBe(1);
    expect(await likedOnMonday()).toBe(true);
    await suggestions.rate(me.id, [loud, jeans], undefined);
    expect(await em.count(OutfitRating)).toBe(0);
  });

  it("refuses to rate clothes this person can't see", async () => {
    const [me, partner] = [await addProfile(), await addProfile()];
    const mine = await add('tops', me);
    const theirs = await add('bottoms', partner);
    await expect(suggestions.rate(me.id, [mine, theirs], true)).rejects.toThrow(
      'not available',
    );
    expect(await em.count(OutfitRating)).toBe(0);
  });

  it('keeps login accounts apart', async () => {
    const [me, other] = [await addProfile(), await addProfile()];
    const coat = await add('outerwear', other, { shared: true });
    const top = await add('tops', me);
    profilesEnabled = false;
    const days = await plan(me);
    expect(days.flatMap(({ ids }) => ids)).not.toContain(coat);
    expect(days[0].ids).toEqual([top]);
  });

  it('saves at UTC midnight and reuses an outfit with the same clothes', async () => {
    const me = await addProfile();
    const top = await add('tops', me, { name: 'Linen shirt' });
    const bottom = await add('bottoms', me, { name: 'Jeans' });
    await save(me, { [MONDAY]: [top, bottom], [TUESDAY]: [bottom, top] });

    const entries = await calendar(me);
    expect(entries.map(({ date }) => date)).toEqual([
      `${MONDAY}T00:00:00.000Z`,
      `${TUESDAY}T00:00:00.000Z`,
    ]);
    expect(entries[0].outfit).toBe(entries[1].outfit);
    const [outfit] = await em.fork().find(Outfit, {});
    expect(outfit.name).toBe('Linen shirt + Jeans');
    expect(outfit.owner?.id).toBe(me.id);
    expect(outfit.slots).toEqual([
      { category: 'tops', garmentId: top },
      { category: 'bottoms', garmentId: bottom },
    ]);
  });
});
