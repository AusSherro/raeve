import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Garment } from '../dal/entity/garment.entity';
import type { Outfit } from '../dal/entity/outfit.entity';
import { FileService } from '../file/file-service.abstract';
import { categorySlot } from '../wardrobe/suggest/describe-piece';
import type { Slot } from '../wardrobe/suggest/garment-look';
import { composeCover, composeLook, type LookStyle } from './compose-look';
import type { LookGarment } from './pieces';

export interface LookOptions {
  style: LookStyle;
  title?: string;
  captions?: boolean;
  /** Which page of a book it is. */
  turn?: number;
}

/** Finished pictures kept in memory, at well under 1 MB each. */
const MAX_KEPT = 40;
/** The most garments on one page before they get too small to see. */
const MAX_PIECES = 12;
const MAX_COVER_PIECES = 6;
/** The order pieces are listed in. */
const LISTED: Slot[] = [
  'dress',
  'top',
  'bottom',
  'outerwear',
  'footwear',
  'bag',
  'accessory',
  'other',
];
/** What to show of an outfit on the cover, best first. */
const COVER_SLOTS: Slot[] = ['dress', 'top', 'outerwear', 'bottom'];

const slotOf = (garment: Garment): Slot =>
  categorySlot(garment.category) ?? 'other';

/**
 * Draws look book pages from the garments' cut-outs. Everything happens on
 * this computer, and the pictures hold no location or other hidden details.
 */
@Injectable()
export class LookBookService {
  private readonly kept = new Map<string, Buffer>();
  /** Pages waiting to be drawn, and small previews that let them go first. */
  private readonly waiting: Record<'pages' | 'previews', (() => void)[]> = {
    pages: [],
    previews: [],
  };
  private drawing = false;

  constructor(private readonly fileService: FileService) {}

  /** One outfit as a page. Returns a JPEG. */
  async drawOutfit(
    outfit: Outfit,
    options: LookOptions,
    preview = false,
  ): Promise<Buffer> {
    const garments = outfit.garments
      .getItems()
      .sort((a, b) => LISTED.indexOf(slotOf(a)) - LISTED.indexOf(slotOf(b)))
      .slice(0, MAX_PIECES);
    const compose = (pieces: LookGarment[]) => composeLook(pieces, options);
    return this.draw(garments, options, compose, preview);
  }

  /** One garment on a page of its own, for sharing. Returns a JPEG. */
  async drawGarment(garment: Garment): Promise<Buffer> {
    const title = garment.name || garment.category;
    // The title says the name, so only the brand is left to add.
    const page = { style: 'sunlight', title, captions: true } as const;
    return this.draw([garment], page, ([piece]) =>
      composeLook(
        [{ ...piece, name: garment.photo ? undefined : title }],
        page,
      ),
    );
  }

  /** A photo that belongs to nothing in particular. Returns a JPEG. */
  async drawPhoto(fileName: string): Promise<Buffer> {
    const photo = await this.fileService.getBufferPreferNobg(fileName);
    return composeLook([{ slot: 'other', photo }], { style: 'sunlight' });
  }

  /** The front page for several outfits. Returns a JPEG. */
  async drawCover(
    outfits: Outfit[],
    options: LookOptions & { subtitle?: string },
    preview = false,
  ): Promise<Buffer> {
    const compose = (pieces: LookGarment[]) => composeCover(pieces, options);
    return this.draw(this.pickForCover(outfits), options, compose, preview);
  }

  /** One piece per outfit, without showing the same one twice. */
  private pickForCover(outfits: Outfit[]): Garment[] {
    const picked = new Map<number, Garment>();
    const rank = (garment: Garment) => COVER_SLOTS.indexOf(slotOf(garment));
    for (const outfit of outfits) {
      if (picked.size === MAX_COVER_PIECES) break;
      const [best] = outfit.garments
        .getItems()
        .filter((g) => g.photo && !picked.has(g.id) && rank(g) >= 0)
        .sort((a, b) => rank(a) - rank(b));
      if (best) picked.set(best.id, best);
    }
    return [...picked.values()];
  }

  /** Draw a page, unless the same one was drawn before from the same photos. */
  private async draw(
    garments: Garment[],
    page: object,
    compose: (pieces: LookGarment[]) => Promise<Buffer>,
    preview = false,
  ): Promise<Buffer> {
    const pieces = await Promise.all(garments.map((g) => this.load(g)));
    const hash = createHash('sha1').update(JSON.stringify(page));
    for (const { slot, name, brand, photo } of pieces) {
      hash.update(JSON.stringify([slot, name, brand, photo?.length]));
      if (photo) hash.update(photo);
    }
    const key = hash.digest('hex');
    await this.takeTurn(preview);
    try {
      const drawn = this.kept.get(key) ?? (await compose(pieces));
      this.kept.delete(key);
      this.kept.set(key, drawn);
      if (this.kept.size > MAX_KEPT) {
        const [oldest] = this.kept.keys();
        this.kept.delete(oldest);
      }
      return drawn;
    } finally {
      this.endTurn();
    }
  }

  /**
   * One at a time, so a long look book can't use up the memory. The previews
   * of the other styles wait until the page someone came to see is done.
   */
  private takeTurn(preview: boolean): Promise<void> | void {
    if (this.drawing) {
      return new Promise((start) => {
        this.waiting[preview ? 'previews' : 'pages'].push(start);
      });
    }
    this.drawing = true;
  }

  private endTurn(): void {
    const next = this.waiting.pages.shift() ?? this.waiting.previews.shift();
    if (next) next();
    else this.drawing = false;
  }

  private async load(garment: Garment): Promise<LookGarment> {
    const fileName = garment.photo?.fileName;
    return {
      slot: slotOf(garment),
      // Names of bulk uploads are only guesses until someone checks them.
      name: garment.needsDetails ? undefined : garment.name,
      brand: garment.brand,
      photo: fileName && (await this.fileService.getBufferPreferNobg(fileName)),
      original: fileName
        ? () => this.fileService.getUncutPhoto(fileName)
        : undefined,
    } as LookGarment;
  }
}
