import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { Garment } from '../../dal/entity/garment.entity';
import {
  FileService,
  SHOWN_PHOTO_SIZE,
} from '../../file/file-service.abstract';
import type { GarmentColor } from '../garment-color.enum';
import { suitablePieces } from '../garment-pieces';
import { GarmentService } from '../garment.service';
import { toGarmentColor } from '../photo-colors';
import { describePhoto } from '../photo-details';
import { SeenPhotosService } from '../seen-photos.service';
import {
  findLink,
  type ShopLinkResult,
  ShopLinkService,
} from '../shop-link/shop-link.service';
import { categorySlot, describePiece } from '../suggest/describe-piece';
import type { Piece } from '../suggest/outfit-engine';
import { OutfitSuggestionService } from '../suggest/outfit-suggestion.service';
import { countMatches, outfitsWith, type SlotMatch } from './matches';
import { Recent } from './recent';
import { findSimilar, type Likeness, typeFromName } from './similar';

/** What to check: a shop page, a described garment, or one on the wishlist. */
export interface CheckRequest {
  garmentId?: number;
  link?: string;
  /** These win over what the shop says. */
  name?: string;
  category?: string;
  color?: GarmentColor;
}

/** The garment being considered. */
export interface Find {
  name?: string;
  category?: string;
  color?: GarmentColor;
  brand?: string;
  fabric?: string;
  price?: number;
  currency?: string;
  /** The shop's page. What was pasted may have more around the address. */
  url?: string;
  photo?: { fileName: string } | { src: string };
}

export type Verdict = 'similar' | 'many' | 'some' | 'none' | 'sparse';

/** A garment to draw in an outfit. The find itself has no id. */
export type LookPiece = Pick<Garment, 'name' | 'category'> & {
  id?: number;
  photo?: Find['photo'];
};

export interface CheckResult {
  find: Find;
  /** What Raeve can't do without and couldn't find out. */
  missing?: 'category' | 'color';
  verdict?: Verdict;
  similar: Garment[];
  outfits: LookPiece[][];
  matches: SlotMatch[];
}

interface ShopFind extends ShopLinkResult {
  original?: Buffer;
}

const MINUTE = 60_000;
/** An id that no saved garment has. */
const FIND_ID = 0;
const MOST_OUTFITS = 4;
const MOST_SIMILAR = 6;
/** With fewer garments to combine it with, any count says little. */
const FEW = 3;
/**
 * Someone is waiting. What takes longer carries on in the background and is
 * ready for the next check.
 */
const CUTOUT_WAIT = 30_000;

/** Holds something from a shop up against the clothes someone owns. */
@Injectable()
export class ShopCheckService {
  private readonly pages = new Recent<ShopFind>(20, 30 * MINUTE);
  private readonly photos = new Recent<Buffer>(40, 60 * MINUTE);
  private readonly cutouts = new Recent<Buffer | undefined>(20, 30 * MINUTE);

  constructor(
    private readonly garmentService: GarmentService,
    private readonly suggestionService: OutfitSuggestionService,
    private readonly shopLinkService: ShopLinkService,
    private readonly fileService: FileService,
    private readonly seenPhotos: SeenPhotosService,
  ) {}

  /** Rejects with a ShopLinkError when the shop's page can't be read. */
  async check(
    userId: number | undefined,
    request: CheckRequest,
  ): Promise<CheckResult> {
    const { find, photo } = request.garmentId
      ? await this.savedFind(request.garmentId, userId)
      : await this.shopFind(request);
    const nothing = { find, similar: [], outfits: [], matches: [] };
    if (!find.category || !categorySlot(find.category)) {
      return { ...nothing, missing: 'category' };
    }

    const piece = describePiece(
      { ...find, category: find.category, id: FIND_ID },
      { photoColors: photo?.colors },
      null,
    );
    const { garments, describe, taste } =
      await this.suggestionService.loadWardrobe(userId, {});
    const owned = garments.filter(({ id }) => id !== request.garmentId);
    const pieces = new Map(
      owned.map((garment) => [garment.id, describe(garment, null)]),
    );
    const similar = await this.findSimilar(
      { piece, ...likenessOf(find, photo?.seen) },
      owned.map((garment) => ({ garment, piece: pieces.get(garment.id)! })),
    );
    if (!piece.colors.length) return { ...nothing, similar, missing: 'color' };

    const wardrobe = [...pieces.values()];
    const matches = countMatches(piece, wardrobe);
    const byId = new Map(owned.map((garment) => [garment.id, garment]));
    const outfits = outfitsWith(piece, wardrobe, MOST_OUTFITS, taste).map(
      (outfit) =>
        outfit.map(({ id }): LookPiece =>
          id === FIND_ID
            ? { name: find.name, category: find.category!, photo: find.photo }
            : byId.get(id)!,
        ),
    );
    return {
      find,
      similar,
      outfits,
      matches,
      verdict: judge(similar.length, outfits.length, matches),
    };
  }

  /** A photo from an earlier check, until it's forgotten. */
  photo(id: string): Promise<Buffer> | undefined {
    return this.photos.peek(id);
  }

  private async savedFind(id: number, userId?: number) {
    const garment = await this.garmentService.findOne(id, userId);
    const { name, category, color, brand, fabric, purchasePrice } = garment;
    const photo = garment.photo && {
      fileName: garment.photo.fileName,
    };
    const find: Find = {
      name,
      category,
      color,
      brand,
      fabric,
      price: purchasePrice,
      photo,
    };
    const image =
      photo && (await this.fileService.getBufferPreferNobg(photo.fileName));
    return {
      find,
      photo: image && (await this.seenPhotos.look(image, photo.fileName)),
    };
  }

  private async shopFind({ link, name, category, color }: CheckRequest) {
    const page = link
      ? await this.pages.get(link, () => this.readPage(link))
      : undefined;
    const find: Find = {
      name: name ?? page?.name,
      category: category ?? page?.category,
      color: color ?? page?.color,
      brand: page?.brand,
      fabric: page?.fabric,
      price: page?.price,
      currency: page?.currency,
      url: link && findLink(link).href,
    };
    const original = page?.original;
    if (!link || !original) return { find };

    // Which piece to cut out depends on what is for sale.
    find.category ??= describe(
      await this.seenPhotos.read(`${link} original`, original, false),
    )?.category;
    const wanted = suitablePieces(find.category);
    const key = `${link} ${wanted.join()}`;
    const cutout = await this.seenPhotos.within(
      CUTOUT_WAIT,
      this.cutouts.get(key, () => this.fileService.cutOut(original, wanted)),
    );
    const id = cutout ? `${key} cut` : `${link} original`;
    const photo = await this.seenPhotos.look(cutout ?? original, id);
    find.color ??=
      describe(photo.seen)?.color ??
      (photo.cutout && photo.colors.length
        ? toGarmentColor(photo.colors[0])
        : undefined);
    find.photo = { src: await this.publish(cutout ?? original) };
    return { find, photo };
  }

  private async readPage(link: string): Promise<ShopFind> {
    const page = await this.shopLinkService.read(link);
    for (const image of page.images) {
      const original = await this.shopLinkService
        .readPhoto(image)
        .catch(() => undefined);
      if (original) return { ...page, original };
    }
    return page;
  }

  private async publish(image: Buffer): Promise<string> {
    const id = randomUUID();
    await this.photos.get(id, () =>
      sharp(image)
        .resize(SHOWN_PHOTO_SIZE, SHOWN_PHOTO_SIZE, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 88 })
        .toBuffer(),
    );
    return `/shop-check/photo/${id}`;
  }

  private async findSimilar(
    find: Likeness,
    owned: { garment: Garment; piece: Piece }[],
  ): Promise<Garment[]> {
    const rivals = owned.filter(({ piece }) => piece.slot === find.piece.slot);
    const known = await Promise.all(
      rivals.map(async ({ garment, piece }) => ({
        garment,
        piece,
        ...likenessOf(
          garment,
          find.seen && (await this.seenPhotos.readGarment(garment)),
        ),
      })),
    );
    return findSimilar(find, known)
      .slice(0, MOST_SIMILAR)
      .map(({ garment }) => garment);
  }
}

const describe = (seen?: number[]) => (seen ? describePhoto(seen) : null);

function likenessOf(
  { name, color }: { name?: string; color?: GarmentColor },
  seen?: number[],
): Omit<Likeness, 'piece'> {
  const details = describe(seen);
  const type = typeFromName(name) ?? details?.type;
  return { type, color, pattern: details?.pattern, seen };
}

function judge(similar: number, outfits: number, [main]: SlotMatch[]): Verdict {
  if (similar) return 'similar';
  if (outfits >= FEW) return 'many';
  if (!main || main.total < FEW) return 'sparse';
  return outfits ? 'some' : 'none';
}
