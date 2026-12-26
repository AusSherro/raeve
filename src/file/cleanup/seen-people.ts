import sharp from 'sharp';
import type { Grid, PersonLabels } from './worn-clothes';

/** What looking at a photo of someone gave, to save doing it twice. */
export interface SeenPerson {
  person: PersonLabels;
  grid: Grid;
}

interface Entry extends SeenPerson {
  look: Look;
}

/** A tiny version of a photo, to recognise it by. */
interface Look {
  aspect: number;
  light: Buffer;
}

const LOOK_SIZE = 48;
/**
 * Out of 255. On 115 photos, a smaller copy differed by 19 at most, and one
 * taken 0.6% further to the side by at least 33.
 */
const LARGEST_DIFFERENCE = 24;
const AVERAGE_DIFFERENCE = 2;
/** Each takes about 3 MB. */
const KEPT = 12;
const KEPT_MS = 10 * 60_000;
const LONGEST_WAIT_MS = 20_000;

/**
 * A new photo is looked at twice: read for its details, then cut out. Doing
 * both at once makes each much slower, and both need to know where the person
 * and the clothes are. So cutting out waits for reading, and starts from what
 * it found.
 *
 * The form sends a smaller copy to be read, before the photo itself is saved.
 * That is why photos are recognised by how they look.
 */
export class SeenPeople {
  private entries: Entry[] = [];
  private readonly reading = new Set<Promise<unknown>>();

  /** Have others wait until this work is done. */
  busyWith(work: Promise<unknown>): void {
    const done = work
      .catch(() => undefined)
      .finally(() => this.reading.delete(done));
    this.reading.add(done);
  }

  /** Until no photo is being read, or that takes unusually long. */
  async whenRead(): Promise<void> {
    if (!this.reading.size) return;
    let timer: NodeJS.Timeout | undefined;
    const enough = new Promise<'enough'>((resolve) => {
      timer = setTimeout(() => resolve('enough'), LONGEST_WAIT_MS);
      timer.unref();
    });
    // More may have been added meanwhile.
    while (this.reading.size) {
      const all = Promise.all(this.reading);
      if ((await Promise.race([all, enough])) === 'enough') break;
    }
    clearTimeout(timer);
  }

  async remember(photo: Uint8Array, seen: SeenPerson): Promise<void> {
    const entry = { ...seen, look: await lookOf(photo) };
    this.entries = [entry, ...this.entries].slice(0, KEPT);
    setTimeout(() => {
      this.entries = this.entries.filter((other) => other !== entry);
    }, KEPT_MS).unref();
  }

  async recall(photo: Uint8Array): Promise<SeenPerson | undefined> {
    if (!this.entries.length) return undefined;
    const look = await lookOf(photo);
    const entry = this.entries.find((other) => isSame(look, other.look));
    return entry && { person: entry.person, grid: entry.grid };
  }
}

async function lookOf(photo: Uint8Array): Promise<Look> {
  const { data, info } = await sharp(photo)
    .autoOrient()
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const light = await sharp(data, { raw: { width, height, channels } })
    .greyscale()
    .resize(LOOK_SIZE, LOOK_SIZE, { fit: 'fill' })
    .raw()
    .toBuffer();
  return { aspect: width / height, light };
}

function isSame(a: Look, b: Look): boolean {
  if (Math.abs(a.aspect / b.aspect - 1) > 0.01) return false;
  let total = 0;
  for (let i = 0; i < a.light.length; i++) {
    const difference = Math.abs(a.light[i] - b.light[i]);
    if (difference > LARGEST_DIFFERENCE) return false;
    total += difference;
  }
  return total / a.light.length <= AVERAGE_DIFFERENCE;
}

/** Shared by everything that looks at photos. */
export const seenPeople = new SeenPeople();
