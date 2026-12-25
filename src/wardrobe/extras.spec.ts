import { BetterSqliteDriver } from '@mikro-orm/better-sqlite';
import { MikroORM, type EntityManager } from '@mikro-orm/core';
import { Collection } from '../dal/entity/collection.entity';
import { File } from '../dal/entity/file.entity';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { PackingItem } from '../dal/entity/packing-item.entity';
import { PackingList } from '../dal/entity/packing-list.entity';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { User } from '../dal/entity/user.entity';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { WardrobeSettings } from '../dal/entity/wardrobe-settings.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { CalendarService } from './calendar.service';
import { GarmentService } from './garment.service';
import { GarmentStatus } from './garment-status.enum';
import { parseLaundryRules } from './laundry';
import { LaundryService } from './laundry.service';
import { isDateString, isTimeZone, localDateTime } from './local-date';
import { PackingService } from './packing.service';
import { ReminderService } from './reminder.service';
import { SettingsService } from './settings.service';
import { YearInsightsService } from './year-insights.service';

// These features are mostly about what ends up in the database, so they run
// against a real in-memory one.
describe('packing, laundry, insights and reminders', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let settings: SettingsService;
  let laundry: LaundryService;
  let packing: PackingService;
  let garments: GarmentService;
  let calendar: CalendarService;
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
        PackingItem,
        PackingList,
        PasswordReset,
        User,
        UserDevice,
        WardrobeSettings,
        WearLog,
      ],
      allowGlobalContext: true,
    });
    await orm.schema.createSchema();
    em = orm.em;
    const repo = (entity: any): any => em.getRepository(entity);
    profilesEnabled = false;
    const profiles = { isEnabled: () => profilesEnabled } as any;
    settings = new SettingsService(repo(WardrobeSettings), repo(User));
    laundry = new LaundryService(repo(Garment), settings, profiles);
    garments = new GarmentService(
      repo(Garment),
      repo(OutfitCalendar),
      undefined as any,
      repo(User),
      repo(WearLog),
      undefined as any,
      laundry,
      settings,
      profiles,
    );
    packing = new PackingService(em, laundry, garments);
    calendar = new CalendarService(
      repo(OutfitCalendar),
      repo(Outfit),
      repo(User),
      laundry,
    );
  });

  afterEach(() => orm.close(true));

  async function addUser(email: string): Promise<User> {
    const user = em.create(User, { email, password: 'x' } as any);
    await em.persistAndFlush(user);
    return user;
  }

  async function addGarment(data: Partial<Garment> = {}): Promise<Garment> {
    const garment = em.create(Garment, {
      name: 'Shirt',
      category: 'tops',
      ...data,
    } as any);
    await em.persistAndFlush(garment);
    return garment;
  }

  async function addOutfit(
    items: Garment[],
    name = 'Look',
    owner?: User,
  ): Promise<Outfit> {
    const outfit = em.create(Outfit, { name, owner });
    outfit.garments.set(items);
    await em.persistAndFlush(outfit);
    return outfit;
  }

  async function plan(outfit: Outfit, date: string, owner?: User) {
    const entry = em.create(OutfitCalendar, {
      outfit,
      owner,
      date: new Date(date),
    });
    await em.persistAndFlush(entry);
    return entry;
  }

  /** Read from the database, not from what is already in memory. */
  async function reload(garment: Garment): Promise<Garment> {
    return orm.em.fork().findOneOrFail(Garment, garment.id);
  }

  async function itemsOf(id: number): Promise<PackingItem[]> {
    em.clear();
    return (await packing.findOne(id)).items.getItems();
  }

  describe('packing lists', () => {
    it('adds outfits and collections once per garment, without wishlist items', async () => {
      const shirt = await addGarment();
      const jeans = await addGarment({ category: 'bottoms' });
      const wish = await addGarment({ wishlist: true });
      const outfit = await addOutfit([shirt, jeans, wish]);
      const collection = em.create(Collection, { name: 'Beach' });
      collection.outfits.set([outfit]);
      await em.persistAndFlush(collection);

      const list = await packing.create({ name: ' Trip ' });
      expect(list.name).toBe('Trip');
      expect(
        await packing.addItems(list.id, {
          garmentIds: [shirt.id],
          outfitIds: [outfit.id],
          collectionIds: [collection.id],
          label: 'Charger',
        }),
      ).toBe(3);
      em.clear();
      expect(await packing.addItems(list.id, { outfitIds: [outfit.id] })).toBe(
        0,
      );
      expect(await itemsOf(list.id)).toHaveLength(3);
    });

    it('keeps the garment status in step with the tick', async () => {
      const shirt = await addGarment();
      const list = await packing.create({ name: 'Trip' });
      await packing.addItems(list.id, { garmentIds: [shirt.id] });
      const [item] = await itemsOf(list.id);

      await packing.setPacked(list.id, item.id, true);
      expect((await reload(shirt)).status).toBe(GarmentStatus.PACKED);
      await packing.setPacked(list.id, item.id, false);
      expect((await reload(shirt)).status).toBe(GarmentStatus.AVAILABLE);
    });

    it('leaves a garment packed while another list still has it', async () => {
      const shirt = await addGarment();
      const lists = [
        await packing.create({ name: 'A' }),
        await packing.create({ name: 'B' }),
      ];
      for (const list of lists) {
        await packing.addItems(list.id, { garmentIds: [shirt.id] });
        const [item] = await itemsOf(list.id);
        await packing.setPacked(list.id, item.id, true);
      }
      await packing.remove(lists[0].id);
      expect((await reload(shirt)).status).toBe(GarmentStatus.PACKED);
      await packing.remove(lists[1].id);
      expect((await reload(shirt)).status).toBe(GarmentStatus.AVAILABLE);
      expect(await orm.em.fork().count(PackingItem)).toBe(0);
    });

    it('unpacks worn items into the laundry and does not touch lent ones', async () => {
      await laundry.saveRules({ tops: 1 });
      const worn = await addGarment({ wearsSinceWash: 1 });
      const clean = await addGarment();
      const lent = await addGarment();
      const list = await packing.create({ name: 'Trip' });
      await packing.addItems(list.id, {
        garmentIds: [worn.id, clean.id, lent.id],
      });
      for (const item of await itemsOf(list.id)) {
        await packing.setPacked(list.id, item.id, true);
      }
      await garments.update(lent.id, { status: GarmentStatus.LENT });
      em.clear();

      await packing.unpack(list.id, false);
      expect((await reload(worn)).status).toBe(GarmentStatus.LAUNDRY);
      expect((await reload(clean)).status).toBe(GarmentStatus.AVAILABLE);
      expect((await reload(lent)).status).toBe(GarmentStatus.LENT);
      expect((await itemsOf(list.id)).some((item) => item.packed)).toBe(false);
    });

    it('suggests outfits planned during the trip, first and last day included', async () => {
      const shirt = await addGarment();
      const coat = await addGarment();
      await plan(await addOutfit([shirt], 'first'), '2026-03-01');
      await plan(await addOutfit([coat], 'last'), '2026-03-03');
      await plan(await addOutfit([coat], 'after'), '2026-03-04');
      const list = await packing.create({
        name: 'Trip',
        startDate: '2026-03-01',
        endDate: '2026-03-03',
      });
      const names = async () =>
        (await packing.findPlannedOutfits(await packing.findOne(list.id))).map(
          (outfit) => outfit.name,
        );
      expect(await names()).toEqual(['first', 'last']);
      await packing.addItems(list.id, { garmentIds: [shirt.id] });
      em.clear();
      expect(await names()).toEqual(['last']);
    });

    it('rejects bad dates and a missing name', async () => {
      await expect(packing.create({ name: ' ' })).rejects.toThrow('Name');
      await expect(
        packing.create({ name: 'x', startDate: '2026-02-30' }),
      ).rejects.toThrow('Invalid date');
      await expect(
        packing.create({
          name: 'x',
          startDate: '2026-03-02',
          endDate: '2026-03-01',
        }),
      ).rejects.toThrow('end after');
    });

    it("never shows or packs another person's things", async () => {
      const [a, b] = [await addUser('a@x.y'), await addUser('b@x.y')];
      const theirs = await addGarment({ owner: a as any });
      const outfit = await addOutfit([theirs], 'Theirs', a);
      const list = await packing.create({ name: 'Mine' }, b.id);
      expect(
        await packing.addItems(
          list.id,
          { garmentIds: [theirs.id], outfitIds: [outfit.id] },
          b.id,
        ),
      ).toBe(0);
      await expect(packing.findOne(list.id, a.id)).rejects.toThrow();
      await expect(packing.findOne(list.id)).rejects.toThrow();
      expect(await packing.findAll(a.id)).toHaveLength(0);
    });
  });

  describe('shared garments', () => {
    let owner: User;
    let partner: User;
    let shared: Garment;
    let secret: Garment;

    beforeEach(async () => {
      profilesEnabled = true;
      [owner, partner] = [
        em.create(User, { password: '!', isProfile: true } as any),
        em.create(User, { password: '!', isProfile: true } as any),
      ];
      await em.persistAndFlush([owner, partner]);
      shared = await addGarment({
        name: 'Shared',
        shared: true,
        owner: owner as any,
      });
      secret = await addGarment({ name: 'Private', owner: owner as any });
    });

    it('can be packed by the other profile, private ones cannot', async () => {
      const list = await packing.create({ name: 'Trip' }, partner.id);
      const offered = await packing.findChoices(list, partner.id);
      expect(offered.garments.map((g) => g.id)).toEqual([shared.id]);
      expect(
        await packing.addItems(
          list.id,
          { garmentIds: [shared.id, secret.id] },
          partner.id,
        ),
      ).toBe(1);
    });

    it("follow the owner's laundry rules and show up for both", async () => {
      await laundry.saveRules({ tops: 1 }, owner.id);
      em.clear();
      await garments.logWear(shared.id, partner.id);
      expect((await reload(shared)).status).toBe(GarmentStatus.LAUNDRY);
      await garments.logWear(secret.id, owner.id);
      expect(await laundry.findInLaundry(partner.id)).toHaveLength(1);
      expect(await laundry.findInLaundry(owner.id)).toHaveLength(2);
    });

    it('are not called unworn when the other profile wears them', async () => {
      shared.purchasedAt = '2020-01-01';
      secret.purchasedAt = '2020-01-01';
      em.create(WearLog, {
        garment: shared,
        date: new Date(),
        owner: partner,
      } as any);
      await em.flush();
      const year = await new YearInsightsService(em).getPastYear(owner.id);
      expect(year.wearCount).toBe(0);
      expect(year.unworn.map((row) => row.name)).toEqual(['Private']);
    });
  });

  describe('laundry', () => {
    it('keeps only sensible rules', () => {
      expect(
        parseLaundryRules({ Tops: '2', bottoms: '', bags: '0', other: '1.5' }),
      ).toEqual({ tops: 2 });
    });

    it('moves a garment after the chosen number of wears and resets once washed', async () => {
      await laundry.saveRules({ tops: 2 });
      const shirt = await addGarment();
      const coat = await addGarment({ category: 'outerwear' });
      await laundry.wearAdded([shirt, coat]);
      expect((await reload(shirt)).status).toBe(GarmentStatus.AVAILABLE);
      await laundry.wearAdded([shirt, coat]);
      expect((await reload(shirt)).status).toBe(GarmentStatus.LAUNDRY);
      expect((await reload(coat)).status).toBe(GarmentStatus.AVAILABLE);

      expect(await laundry.markAllClean()).toBe(1);
      expect(await reload(shirt)).toMatchObject({
        status: GarmentStatus.AVAILABLE,
        wearsSinceWash: 0,
      });
    });

    it('moves nothing until a rule is set', async () => {
      const shirt = await addGarment({ wearsSinceWash: 50 });
      await laundry.wearAdded([shirt]);
      expect((await reload(shirt)).status).toBe(GarmentStatus.AVAILABLE);
    });

    it('undoes the move when a calendar wear is unmarked', async () => {
      await laundry.saveRules({ tops: 1 });
      const shirt = await addGarment();
      const entry = await plan(await addOutfit([shirt]), '2026-03-01');
      em.clear();
      await calendar.toggleWorn(entry.id);
      expect((await reload(shirt)).status).toBe(GarmentStatus.LAUNDRY);
      em.clear();
      await calendar.toggleWorn(entry.id);
      expect(await reload(shirt)).toMatchObject({
        status: GarmentStatus.AVAILABLE,
        wearsSinceWash: 0,
      });
    });

    it('counts "wore today" once per day', async () => {
      const shirt = await addGarment();
      await garments.logWear(shirt.id);
      await garments.logWear(shirt.id);
      expect((await reload(shirt)).wearsSinceWash).toBe(1);
    });
  });

  describe('bought it', () => {
    it('moves a wishlist item into the wardrobe with price and date', async () => {
      const wish = await addGarment({ wishlist: true, purchasePrice: 90 });
      await garments.markBought(wish.id, { price: 70, date: '2026-05-04' });
      expect(await reload(wish)).toMatchObject({
        wishlist: false,
        purchasePrice: 70,
        purchasedAt: '2026-05-04',
      });
    });

    it('keeps the listed price when none is given, and rejects bad input', async () => {
      const wish = await addGarment({ wishlist: true, purchasePrice: 90 });
      await expect(
        garments.markBought(wish.id, { price: NaN }),
      ).rejects.toThrow();
      await expect(
        garments.markBought(wish.id, { date: 'soon' }),
      ).rejects.toThrow();
      await garments.markBought(wish.id, {});
      expect((await reload(wish)).purchasePrice).toBe(90);
    });
  });

  describe('past year', () => {
    it('counts recent wears and lists what has gone unworn', async () => {
      const now = new Date(2026, 5, 15, 12);
      const shirt = await addGarment({
        name: 'Recent',
        purchasedAt: '2026-01-10',
        purchasePrice: 40,
      });
      const old = await addGarment({ name: 'Old' });
      await addGarment({ name: 'Never', purchasedAt: '2024-01-01' });
      await addGarment({ name: 'New', purchasedAt: '2026-06-01' });
      await addGarment({ name: 'Unknown age' });
      for (const [garment, date] of [
        [shirt, new Date(2026, 5, 1)],
        [shirt, new Date(2025, 6, 1)],
        [old, new Date(2025, 0, 1)],
      ] as const) {
        em.create(WearLog, { garment, date });
      }
      await em.flush();
      const year = await new YearInsightsService(em).getPastYear(
        undefined,
        'en',
        now,
      );
      expect(year.months).toHaveLength(12);
      expect(year.months[0]).toMatchObject({ label: 'Jul', count: 1 });
      expect(year.months[11]).toMatchObject({ label: 'Jun', count: 1 });
      expect(year).toMatchObject({
        wearCount: 2,
        garmentsWorn: 1,
        boughtCount: 2,
        spent: 40,
      });
      expect(year.mostWorn).toMatchObject([{ name: 'Recent', wearCount: 2 }]);
      expect(year.unworn.map((row) => row.name)).toEqual(['Never', 'Old']);
    });
  });

  describe('morning reminder', () => {
    const send = jest.fn().mockResolvedValue(1);
    let reminder: ReminderService;

    beforeEach(() => {
      send.mockClear();
      reminder = new ReminderService(
        em,
        { isEnabled: () => true, sendWebPushNotification: send } as any,
        { t: (key: string) => key } as any,
      );
    });

    it("sends the local day's outfit once, after the chosen time", async () => {
      const user = await addUser('a@x.y');
      const outfit = await addOutfit(
        [await addGarment({ owner: user as any })],
        'Office',
        user,
      );
      await plan(outfit, '2026-03-02', user);
      await settings.save(
        {
          reminderEnabled: true,
          reminderTime: '07:30',
          reminderTimeZone: 'Australia/Sydney',
        },
        user.id,
      );
      // 7:29 and 7:31 in Sydney on 2 March, which is still 1 March in UTC
      expect(await reminder.sendDue(new Date('2026-03-01T20:29:00Z'))).toBe(0);
      expect(await reminder.sendDue(new Date('2026-03-01T20:31:00Z'))).toBe(1);
      expect(await reminder.sendDue(new Date('2026-03-01T20:32:00Z'))).toBe(0);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ body: 'Office: Shirt' }),
        user.id,
      );
    });

    it('stays quiet when nothing is planned, it is too late, or it is off', async () => {
      await settings.save({ reminderEnabled: true, reminderTime: '07:30' });
      const at = (time: string) =>
        reminder.sendDue(new Date(`2026-03-02T${time}:00Z`));
      expect(await at('08:00')).toBe(0);
      await plan(await addOutfit([await addGarment()]), '2026-03-02');
      expect(await at('12:00')).toBe(0);
      await settings.save({ reminderEnabled: false });
      expect(await at('08:00')).toBe(0);
      await settings.save({ reminderEnabled: true });
      expect(await at('08:00')).toBe(1);
      expect(await orm.em.fork().count(WardrobeSettings)).toBe(1);
    });
  });

  it('understands days and time zones', () => {
    expect(isDateString('2026-02-29')).toBe(false);
    expect(isDateString('2028-02-29')).toBe(true);
    expect(isTimeZone('Australia/Sydney')).toBe(true);
    expect(isTimeZone('Mars/Base')).toBe(false);
    expect(
      localDateTime(new Date('2026-12-31T13:05:00Z'), 'Australia/Sydney'),
    ).toEqual({ date: '2027-01-01', time: '00:05' });
  });
});
