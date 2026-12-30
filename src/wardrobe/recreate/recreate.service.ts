import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { Garment } from '../../dal/entity/garment.entity';
import type { GarmentPiece } from '../../file/cleanup/worn-clothes';
import {
  FileService,
  STORED_PHOTO_SIZE,
} from '../../file/file-service.abstract';
import { canBe, pieceCategory } from '../garment-pieces';
import type { GarmentColor } from '../garment-color.enum';
import { GarmentStatus } from '../garment-status.enum';
import { toGarmentColor } from '../photo-colors';
import { describePhoto } from '../photo-details';
import { PhotoDetailsService } from '../photo-details.service';
import { SeenPhotosService } from '../seen-photos.service';
import { Recent } from '../shop-check/recent';
import { typeFromName } from '../shop-check/similar';
import { categorySlot } from '../suggest/describe-piece';
import {
  askAboutPhoto,
  type ProviderConfig,
  ProviderError,
  type ProviderProblem,
} from '../suggest/look-provider';
import type { Piece } from '../suggest/outfit-engine';
import { OutfitSuggestionService } from '../suggest/outfit-suggestion.service';
import { SuggestionSettingsService } from '../suggest/suggestion-settings.service';
import { type Features, PLAIN, sameColor } from './closest';
import {
  type MatchedLook,
  matchLook,
  type OwnedPiece,
  type Picks,
  type WornPiece,
} from './match-look';
import { splitCutout } from './split-cutout';
import {
  type OutfitItem,
  outfitQuestion,
  SLOT_CATEGORIES,
} from './outfit-question';

/** An outfit someone wants to recreate. Only kept in memory, for a while. */
interface Look {
  userId?: number;
  lang: string;
  photo: Buffer;
  /** Read on this computer. */
  seen: Promise<WornPiece[]>;
  /** Read by an AI service, once someone has asked for that. */
  asked?: Promise<{ pieces: WornPiece[] } | { problem: ProviderProblem }>;
}

export interface RecreatedLook extends MatchedLook {
  /** Whether an AI service has looked at the photo. */
  asked: boolean;
  problem?: ProviderProblem;
}

const HOUR = 60 * 60_000;
/** Then the page asks again, so that no request takes minutes. */
const LONGEST_WAIT = 20_000;
/** Enough to tell a cardigan from a jacket. */
const ASK_SIZE = 1280;
const MAX_PIXELS = 100_000_000;
/** Specks at the edge of a photo aren't what it is about. */
const SMALLEST_PIECE = 24;

/** Puts together a look from a photo with clothes someone owns. */
@Injectable()
export class RecreateService {
  private readonly logger = new Logger(RecreateService.name);
  private readonly looks = new Recent<Look>(20, 12 * HOUR);

  constructor(
    private readonly fileService: FileService,
    private readonly detailsService: PhotoDetailsService,
    private readonly seenPhotos: SeenPhotosService,
    private readonly suggestionService: OutfitSuggestionService,
    private readonly settingsService: SuggestionSettingsService,
  ) {}

  /** Start looking at a photo. Returns the id to ask about it with. */
  async start(
    userId: number | undefined,
    upload: Uint8Array,
    lang: string,
  ): Promise<string> {
    let photo: Buffer;
    try {
      photo = await sharp(upload, { limitInputPixels: MAX_PIXELS })
        .autoOrient()
        .resize(STORED_PHOTO_SIZE, STORED_PHOTO_SIZE, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .flatten({ background: '#ffffff' })
        .webp({ quality: 92 })
        .toBuffer();
    } catch {
      throw new BadRequestException('The image could not be read');
    }
    const id = randomUUID();
    const seen = this.readPieces(photo, id, lang).catch((err) => {
      this.logger.warn(`Could not read an outfit: ${String(err)}`);
      return [];
    });
    await this.looks.get(id, () =>
      Promise.resolve({ userId, lang, photo, seen }),
    );
    return id;
  }

  async photo(id: string, userId?: number): Promise<Buffer | undefined> {
    return (await this.find(id, userId))?.photo;
  }

  /** A piece cut out of the photo. */
  async pieceImage(
    id: string,
    index: number,
    userId?: number,
  ): Promise<Buffer | undefined> {
    const look = await this.find(id, userId);
    return look && (await this.pieces(look)).pieces[index]?.image;
  }

  async exists(id: string, userId?: number): Promise<boolean> {
    return !!(await this.find(id, userId));
  }

  /** The AI service that could look at photos, if one is switched on. */
  async aiConfig(userId?: number): Promise<ProviderConfig | null> {
    return this.settingsService.providerConfig(
      await this.settingsService.get(userId),
    );
  }

  /** Send the photo to the AI service that is switched on. */
  async ask(id: string, userId?: number): Promise<void> {
    const look = await this.find(id, userId);
    const config = await this.aiConfig(userId);
    if (!look || !config) return;
    look.asked = this.askAi(look, config).then(
      (pieces) => ({ pieces }),
      (err) => {
        this.logger.warn(`Could not ask about an outfit: ${String(err)}`);
        return {
          problem: err instanceof ProviderError ? err.problem : 'reply',
        };
      },
    );
  }

  /** Undefined while the photo is still being read. */
  async result(
    id: string,
    userId: number | undefined,
    picks: Picks,
  ): Promise<RecreatedLook | undefined> {
    const look = await this.find(id, userId);
    if (!look) return undefined;
    const read = await this.seenPhotos.within(LONGEST_WAIT, this.pieces(look));
    if (!read) return undefined;
    const { pieces, problem } = read;
    const { owned, taste } = await this.loadOwned(userId, pieces);
    return {
      ...matchLook(pieces, owned, picks, taste),
      asked: !!look.asked && !problem,
      problem,
    };
  }

  private async find(id: string, userId?: number): Promise<Look | undefined> {
    const look = await this.looks.peek(id);
    return look && look.userId === userId ? look : undefined;
  }

  private async pieces({ seen, asked }: Look): Promise<{
    pieces: WornPiece[];
    problem?: ProviderProblem;
  }> {
    const answer = await asked;
    if (answer && 'pieces' in answer) return answer;
    return { pieces: await seen, problem: answer?.problem };
  }

  /** What someone in the photo is wearing, found out on this computer. */
  private async readPieces(
    photo: Buffer,
    id: string,
    lang: string,
  ): Promise<WornPiece[]> {
    const cut = await this.cutOut(photo);
    const pieces = await Promise.all(
      cut.map(async ({ piece, image }, index) => {
        const { width, height } = await sharp(image).metadata();
        if (Math.min(width, height) < SMALLEST_PIECE) return [];
        const { colors, seen } = await this.seenPhotos.look(
          image,
          `${id} ${index}`,
        );
        const worn = this.describe(
          isSkirt(cut, index) ? 'lower' : piece,
          colors,
          seen,
          lang,
        );
        return worn ? [{ ...worn, image }] : [];
      }),
    );
    return tidy(pieces.flat());
  }

  private async cutOut(
    photo: Buffer,
  ): Promise<{ piece?: GarmentPiece; image: Buffer }[]> {
    const cut = (await this.fileService.cutOutAll(photo)) ?? [];
    const [only] = cut;
    if (!only || only.piece) return cut;
    // Nobody is wearing them, so they may be laid out next to each other.
    return (await splitCutout(only.image)).map((image) => ({ image }));
  }

  private describe(
    piece: GarmentPiece | undefined,
    colors: string[],
    seen: number[] | undefined,
    lang: string,
  ): WornPiece | undefined {
    const found = seen ? describePhoto(seen) : null;
    // What the outline says about a piece beats what it looks like.
    const details =
      found && (!piece || canBe(piece, found.category)) ? found : null;
    const category =
      details?.category ?? (piece ? pieceCategory(piece) : undefined);
    const slot = category && categorySlot(category);
    if (!slot) return undefined;
    const color =
      found?.color ?? (colors.length ? toGarmentColor(colors[0]) : undefined);
    return {
      slot,
      category,
      type: details?.type,
      color,
      colors: leadWith(color, colors),
      pattern: found ? (found.pattern ?? PLAIN) : undefined,
      seen,
      name: this.detailsService.nameFor(
        { type: details?.type, color, pattern: found?.pattern },
        lang,
      ),
    };
  }

  private async askAi(
    { photo, lang, seen }: Look,
    config: ProviderConfig,
  ): Promise<WornPiece[]> {
    // A fresh JPEG also drops the location and camera details in the file.
    const jpeg = await sharp(photo)
      .resize(ASK_SIZE, ASK_SIZE, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer();
    const items = await askAboutPhoto(config, jpeg, outfitQuestion(lang));
    return addPhotos(items, await seen);
  }

  /** The clothes that could stand in for something in the photo. */
  private async loadOwned(userId: number | undefined, look: WornPiece[]) {
    const { garments, describe, taste } =
      await this.suggestionService.loadWardrobe(userId, {});
    const slots = new Set(look.map(({ slot }) => slot));
    const owned = await Promise.all(
      garments
        // Lent clothes can't be worn. Whatever is packed or being washed can.
        .filter(({ status }) => status !== GarmentStatus.LENT)
        .map(async (garment): Promise<OwnedPiece> => {
          const piece = describe(garment, null);
          const seen = slots.has(piece.slot)
            ? await this.seenPhotos.readGarment(garment)
            : undefined;
          return { garment, piece, features: featuresOf(garment, piece, seen) };
        }),
    );
    return { owned, taste };
  }
}

function featuresOf(
  { name }: Garment,
  { colors }: Piece,
  seen?: number[],
): Features {
  const details = seen ? describePhoto(seen) : null;
  return {
    type: typeFromName(name) ?? details?.type,
    colors,
    pattern: details ? (details.pattern ?? PLAIN) : undefined,
    seen,
  };
}

const WEAR_ORDER = [
  'outerwear',
  'top',
  'dress',
  'bottom',
  'footwear',
  'bag',
  'accessory',
];
const byWearOrder = (a: WornPiece, b: WornPiece) =>
  WEAR_ORDER.indexOf(a.slot) - WEAR_ORDER.indexOf(b.slot);

/**
 * The clothes model takes some skirts for dresses. Below a larger top, with
 * nothing else there, it can't be one.
 */
function isSkirt(cut: { piece?: GarmentPiece }[], index: number): boolean {
  const names = cut.map(({ piece }) => piece);
  const top = names.indexOf('upper');
  return (
    names[index] === 'full' &&
    top >= 0 &&
    top < index &&
    !names.includes('lower')
  );
}

/**
 * Something else in the cut-out, such as a scarf, can cover more of it than the
 * garment. The model isn't fooled by that.
 */
function leadWith(color: GarmentColor | undefined, colors: string[]) {
  const main = colors.find((hex) => toGarmentColor(hex) === color);
  return main ? [main, ...colors.filter((hex) => hex !== main)] : colors;
}

/** At this likeness, a top over a dress is taken for a part of it. */
const SAME_CLOTH = 0.6;

/**
 * One piece per slot. The first is the largest: the clothes model sometimes
 * splits a dress into two, or calls the lining of a coat a second top.
 */
export function tidy(pieces: WornPiece[]): WornPiece[] {
  const dress = pieces.find(({ slot }) => slot === 'dress');
  const isPartOfDress = ({ slot, colors }: WornPiece) =>
    slot === 'top' &&
    !!dress?.colors.length &&
    !!colors.length &&
    sameColor(dress.colors[0], colors[0]) >= SAME_CLOTH;
  return pieces
    .filter(
      (piece, index) =>
        pieces.findIndex(({ slot }) => slot === piece.slot) === index &&
        !isPartOfDress(piece),
    )
    .sort(byWearOrder);
}

/** What an AI service saw, with the matching cut-outs made here. */
export function addPhotos(items: OutfitItem[], cut: WornPiece[]): WornPiece[] {
  const left = [...cut];
  const take = (slot: string) => {
    const index = left.findIndex((piece) => piece.slot === slot);
    return index < 0 ? undefined : left.splice(index, 1)[0];
  };
  const pieces = items.map((item): WornPiece => {
    const photo = take(item.slot);
    return {
      slot: item.slot,
      category: SLOT_CATEGORIES[item.slot]!,
      type: item.type === 'other' ? photo?.type : item.type,
      colors: item.colors.length ? item.colors : (photo?.colors ?? []),
      color: item.colors.length ? toGarmentColor(item.colors[0]) : photo?.color,
      pattern: item.pattern,
      name: item.name || photo?.name,
      image: photo?.image,
      seen: photo?.seen,
    };
  });
  // The cut-out of a top under a jacket mostly shows the jacket.
  const layers = pieces.filter(
    ({ slot }) => slot === 'top' || slot === 'outerwear',
  );
  const spare = left.find(({ slot }) => slot === 'top' || slot === 'outerwear');
  const outer = layers.find(({ slot }) => slot === 'outerwear') ?? layers[0];
  if (spare && outer && !layers.some(({ image }) => image)) {
    outer.image = spare.image;
    outer.seen = spare.seen;
  } else if (layers.length === 2 && layers.some(({ image }) => image)) {
    const other = layers.find((layer) => layer !== outer)!;
    if (!outer.image) {
      [outer.image, outer.seen] = [other.image, other.seen];
      other.image = other.seen = undefined;
    }
  }
  return pieces.sort(byWearOrder);
}
