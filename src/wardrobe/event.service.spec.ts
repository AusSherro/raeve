import { BetterSqliteDriver } from '@mikro-orm/better-sqlite';
import { MikroORM, type EntityManager } from '@mikro-orm/core';
import { Collection } from '../dal/entity/collection.entity';
import { File } from '../dal/entity/file.entity';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { PlannedEvent } from '../dal/entity/planned-event.entity';
import { User } from '../dal/entity/user.entity';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { CalendarService } from './calendar.service';
import { EventService } from './event.service';
import { GarmentStatus } from './garment-status.enum';
import { addDays, dateString, todayAsUtcDate } from './local-date';

describe('EventService', () => {
  let orm: MikroORM;
  let em: EntityManager;
  let events: EventService;
  const inDays = (days: number) => addDays(dateString(todayAsUtcDate()), days);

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
        PasswordReset,
        PlannedEvent,
        User,
        UserDevice,
        WearLog,
      ],
      allowGlobalContext: true,
    });
    await orm.schema.createSchema();
    em = orm.em;
    const repo = (entity: any): any => em.getRepository(entity);
    const calendar = new CalendarService(
      repo(OutfitCalendar),
      repo(Outfit),
      repo(User),
    );
    events = new EventService(em, calendar);
  });

  afterEach(() => orm.close(true));

  async function addOutfit(
    pieces: Partial<Garment>[] | Garment[],
    owner?: User,
  ): Promise<Outfit> {
    const outfit = em.create(Outfit, { name: 'Look', owner });
    outfit.garments.set(
      pieces.map((piece) =>
        piece instanceof Garment ? piece : em.create(Garment, piece as Garment),
      ),
    );
    await em.persistAndFlush(outfit);
    return outfit;
  }

  async function addEvent(days: number, outfits: Outfit[], kind = 'wedding') {
    const event = await events.create({
      name: `Event ${days}`,
      date: inDays(days),
      kind,
    });
    await events.addOutfits(
      event.id,
      outfits.map(({ id }) => id),
    );
    return event;
  }

  /** The calendar as the database has it: "days from now: outfit id". */
  async function calendar(): Promise<[string, number, boolean][]> {
    const entries = await orm.em
      .fork()
      .find(OutfitCalendar, {}, { orderBy: { date: 'ASC' } });
    return entries.map((entry) => [
      dateString(entry.date),
      entry.outfit.id,
      !!entry.wornAt,
    ]);
  }

  it('keeps the calendar to the one option that is picked', async () => {
    const dress = await addOutfit([{ category: 'dresses' }]);
    const suit = await addOutfit([{ category: 'tops' }]);
    const event = await addEvent(10, [dress, suit]);

    await events.pick(event.id, dress.id);
    await events.pick(event.id, suit.id);
    await events.pick(event.id, suit.id);
    expect(await calendar()).toEqual([[inDays(10), suit.id, false]]);
    expect((await events.findAll())[0].chosen).toEqual([suit]);

    await events.unpick(event.id, suit.id);
    expect(await calendar()).toEqual([]);
  });

  it('leaves other plans for the same day alone', async () => {
    const [everyday, dress] = [await addOutfit([]), await addOutfit([])];
    const event = await addEvent(3, [dress]);
    await em.persistAndFlush(
      em.create(OutfitCalendar, {
        date: new Date(inDays(3)),
        outfit: everyday,
      }),
    );
    await events.pick(event.id, dress.id);
    await events.remove(event.id);
    expect(await calendar()).toEqual([[inDays(3), everyday.id, false]]);
  });

  it('moves the picked outfit when the event moves', async () => {
    const dress = await addOutfit([{ category: 'dresses' }]);
    const event = await addEvent(10, [dress]);
    await events.pick(event.id, dress.id);
    await events.update(event.id, { name: 'Moved', date: inDays(12) });
    expect(await calendar()).toEqual([[inDays(12), dress.id, false]]);
  });

  it('records what was worn for a day that is over, and keeps it', async () => {
    const dress = await addOutfit([{ category: 'dresses' }]);
    const event = await addEvent(-10, [dress]);
    await events.pick(event.id, dress.id);
    expect(await calendar()).toEqual([[inDays(-10), dress.id, true]]);
    await events.remove(event.id);
    expect(await calendar()).toHaveLength(1);
  });

  it('shows what was worn to the last event of the same kind', async () => {
    const dress = em.create(Garment, {
      name: 'Green dress',
      category: 'dresses',
    } as Garment);
    const shoes = em.create(Garment, { category: 'footwear' } as Garment);
    const before = await addOutfit([dress, shoes]);
    const again = await addOutfit([dress, { category: 'bags' }]);
    const fresh = await addOutfit([
      shoes,
      { category: 'dresses', status: GarmentStatus.LAUNDRY },
      { category: 'outerwear', wishlist: true },
    ]);
    const lastWedding = await addEvent(-90, [before]);
    const party = await addEvent(-5, [fresh], 'party');
    await events.pick(lastWedding.id, before.id);
    await events.pick(party.id, fresh.id);
    const next = await addEvent(30, [again, fresh]);

    const { lastTime, history } = await events.compare(next.id);
    expect(lastTime.map(({ event }) => event)).toEqual([lastWedding]);

    expect(history.get(again.id)).toMatchObject({
      lastWorn: undefined,
      repeat: { event: lastWedding, garments: [dress] },
      notReady: [],
      notOwned: [],
    });
    const other = history.get(fresh.id)!;
    // The shoes went to that wedding too, but nobody minds shoes.
    expect(other.repeat).toBeUndefined();
    expect(other.lastWorn).toBe(inDays(-5));
    expect(other.notReady).toHaveLength(1);
    expect(other.notOwned).toHaveLength(1);
  });

  it('only offers sold clothes for events that are over', async () => {
    const sold = { category: 'dresses', goneAt: new Date() };
    const before = await addOutfit([sold]);
    const kept = await addOutfit([{ category: 'dresses' }]);
    const saved = await addOutfit([sold, { category: 'footwear' }]);
    const next = await addEvent(30, [saved]);
    const past = await addEvent(-30, []);

    expect(await events.findChoices(next.id)).toEqual([kept]);
    expect(await events.findChoices(past.id)).toEqual(
      expect.arrayContaining([before, kept, saved]),
    );
    const { history } = await events.compare(next.id);
    expect(history.get(saved.id)!.notReady).toHaveLength(1);
  });

  it('counts "Wore it today" on the day as worn', async () => {
    const dress = await addOutfit([{ category: 'dresses' }]);
    await addEvent(0, [dress]);
    await em.persistAndFlush(
      em.create(WearLog, {
        date: new Date(),
        garment: dress.garments.getItems()[0],
        outfit: dress,
      }),
    );
    const [plan] = await events.findAll();
    expect(plan.options[0]).toMatchObject({ worn: true, entry: undefined });
    expect(plan.chosen).toEqual([dress]);
  });

  it("stays out of other people's events and outfits", async () => {
    const user = (email: string) =>
      em.create(User, { email, password: 'x' } as never);
    const [me, other] = [user('me@example.com'), user('other@example.com')];
    await em.persistAndFlush([me, other]);
    const theirs = await addOutfit([], other);
    const event = await events.create(
      { name: 'Mine', date: inDays(1), kind: 'nonsense' },
      me.id,
    );
    expect(event.kind).toBe('other');

    await events.addOutfits(event.id, [theirs.id], me.id);
    expect(event.outfits).toHaveLength(0);
    expect(await events.findAll(other.id)).toEqual([]);
    await expect(events.findOne(event.id, other.id)).rejects.toThrow();
    await expect(events.remove(event.id)).rejects.toThrow();
    await expect(events.pick(event.id, theirs.id, me.id)).rejects.toThrow();
  });

  it('needs a name and a real day', async () => {
    await expect(events.create({ date: inDays(1) })).rejects.toThrow();
    await expect(
      events.create({ name: 'Wedding', date: '2027-02-30' }),
    ).rejects.toThrow();
  });
});
