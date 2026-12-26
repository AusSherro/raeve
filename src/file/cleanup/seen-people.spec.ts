import sharp from 'sharp';
import { SeenPeople, type SeenPerson } from './seen-people';

const drawing = (shift = 0) =>
  sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200">
      <rect width="900" height="1200" fill="#d8d0c0"/>
      <circle cx="${450 + shift}" cy="220" r="110" fill="#b07850"/>
      <rect x="${270 + shift}" y="340" width="360" height="420" fill="#204080"/>
      <rect x="${310 + shift}" y="760" width="280" height="400" fill="#303030"/>
    </svg>`),
  );

const seen = { grid: { size: 1 } } as unknown as SeenPerson;

describe('SeenPeople', () => {
  let people: SeenPeople;

  beforeEach(() => {
    people = new SeenPeople();
  });

  it('recognises a photo in another size and format', async () => {
    const small = await drawing().resize(675).jpeg({ quality: 90 }).toBuffer();
    await people.remember(small, seen);
    const stored = await drawing().webp({ quality: 80 }).toBuffer();
    expect((await people.recall(stored))?.grid).toBe(seen.grid);
  });

  it('tells apart photos taken right after each other', async () => {
    await people.remember(await drawing().png().toBuffer(), seen);
    const next = await drawing(12).png().toBuffer();
    expect(await people.recall(next)).toBeUndefined();
  });

  it('waits for photos being read, including ones added meanwhile', async () => {
    const order: string[] = [];
    let finish = (): void => undefined;
    const first = new Promise<void>((resolve) => (finish = resolve));
    people.busyWith(first.then(() => order.push('first')));
    const waiting = people.whenRead().then(() => order.push('cut out'));
    people.busyWith(
      first
        .then(() => new Promise((resolve) => setTimeout(resolve, 20)))
        .then(() => {
          order.push('second');
          throw new Error('Unreadable');
        }),
    );
    finish();
    await waiting;
    expect(order).toEqual(['first', 'second', 'cut out']);
  });
});
