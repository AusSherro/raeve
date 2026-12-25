import type { GarmentPiece } from '../file/cleanup/worn-clothes';
import { EntityRepository, FilterQuery } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';
import type { Observable } from 'rxjs';
import { Garment } from '../dal/entity/garment.entity';
import { FileService } from '../file/file-service.abstract';
import { GarmentCategory } from './garment-category.enum';
import { GarmentColor } from './garment-color.enum';
import { canBe, pieceCategory } from './garment-pieces';
import { GarmentService } from './garment.service';
import {
  PhotoDetailsService,
  type SuggestedDetails,
} from './photo-details.service';
import { readPhotoColors } from './photo-colors';

/** How many garments one review page shows. */
export const REVIEW_PAGE_SIZE = 50;

/** One row submitted from the review list. */
export interface ReviewRow {
  id: number;
  name?: string;
  category?: string;
  color?: string;
  remove?: boolean;
}

/** What a new garment starts with, before its photo has been looked at. */
interface FirstGuess {
  /** Left out when the person chose the category. */
  category?: string;
  color?: GarmentColor;
  /** The photo is already cut down to this piece. */
  piece?: GarmentPiece;
}

@Injectable()
export class BulkAddService {
  private readonly logger = new Logger(BulkAddService.name);
  /** Garments whose photo is still being looked at. */
  private readonly reading = new Set<number>();

  constructor(
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    private readonly garmentService: GarmentService,
    private readonly fileService: FileService,
    private readonly photoDetailsService: PhotoDetailsService,
  ) {}

  /** Save one uploaded photo as a garment that still needs its details. */
  async addFromPhoto(
    category$: Promise<string | undefined>,
    files$: Observable<MultipartFileStream>,
    lang: string,
    userId?: number,
  ): Promise<Garment> {
    const chosen = category$.then((category) => category?.trim());
    const { garment } = await this.garmentService.createFromMultipartWithDedup(
      chosen.then((category) => ({
        dto: { category: category || GarmentCategory.OTHER },
        // Drafts have no name yet, so the duplicate check has nothing to go on.
        confirmDuplicate: true,
      })),
      files$,
      userId,
    );
    if (!garment?.photo) {
      if (garment) await this.garmentService.remove(garment.id, userId);
      throw new BadRequestException('A photo is required');
    }
    const { fileName } = garment.photo;
    garment.color = await this.suggestColor(fileName);
    garment.needsDetails = true;
    await this.garmentRepository.getEntityManager().flush();
    void this.improveDetails(garment.id, fileName, lang, {
      category: (await chosen) ? undefined : garment.category,
      color: garment.color,
    });
    return garment;
  }

  /**
   * Someone in the photo wears more than one garment: add the ones it doesn't
   * show yet as garments of their own, waiting for their details.
   */
  async addOtherPieces(
    fileName: string,
    lang: string,
    userId?: number,
  ): Promise<number> {
    const shown = await this.fileService.getPiece(fileName);
    const pieces = await this.fileService.wornPieces(fileName);
    if (!shown || shown === 'all') return 0;
    const others = pieces.filter((piece) => piece !== shown);
    for (const piece of others) {
      const garment = await this.garmentService.createFromWornPhoto(
        fileName,
        pieceCategory(piece),
        userId,
      );
      garment.needsDetails = true;
      await this.garmentRepository.getEntityManager().flush();
      const newName = garment.photo!.fileName;
      this.fileService
        .showPiece(newName, piece)
        .then(() =>
          this.improveDetails(garment.id, newName, lang, {
            category: garment.category,
            piece,
          }),
        )
        .catch((err) =>
          this.logger.warn(`Could not cut out ${newName}: ${String(err)}`),
        );
    }
    return others.length;
  }

  /** Whether better suggestions for a garment may still arrive. */
  isReading(id: number): boolean {
    return this.reading.has(id);
  }

  /**
   * Suggest a name, category and colour from the photo. Each only replaces the
   * first guess, so whatever someone has filled in by then stays.
   */
  private async improveDetails(
    id: number,
    fileName: string,
    lang: string,
    guess: FirstGuess,
  ): Promise<void> {
    this.reading.add(id);
    try {
      const seen = await this.lookAt(fileName, lang, guess);
      const update = this.updateUnreviewed(id);
      if (seen && guess.category) {
        const { category } = seen;
        await update({ category: guess.category }, { category });
      }
      if (seen?.name) await update({ name: null }, { name: seen.name });

      let color = seen?.color;
      if (!color) {
        // The background can hide the colour until the photo is cut out.
        await this.cutOut(fileName);
        color = await this.suggestColor(fileName);
      }
      if (color) {
        await update(
          // Not $in, which never matches a colour that isn't set.
          { $or: [{ color: null }, { color: guess.color ?? null }] },
          { color },
        );
      }
    } catch (err) {
      this.logger.warn(`No details from ${fileName}: ${String(err)}`);
    } finally {
      this.reading.delete(id);
    }
  }

  private async lookAt(
    fileName: string,
    lang: string,
    { category, piece }: FirstGuess,
  ): Promise<SuggestedDetails | null> {
    // Whoever chose a category decides which of several worn pieces is meant,
    // which shows once the photo is cut out. Otherwise there is no need to wait.
    if (!category) await this.cutOut(fileName);
    const cutDown =
      !!piece || (!category && !!(await this.fileService.getPiece(fileName)));
    const photo = cutDown
      ? await this.fileService.getPhotoToPress(fileName)
      : await this.fileService.getOriginal(fileName);
    if (!photo) return null;
    const seen = await this.photoDetailsService.suggest(photo, lang, cutDown);
    // Shorts on their own can look like shoes. Then the name is wrong too.
    return seen && piece && !canBe(piece, seen.category)
      ? { category: pieceCategory(piece), color: seen.color }
      : seen;
  }

  private async cutOut(fileName: string): Promise<void> {
    await this.fileService
      .tidy(fileName)
      .catch((err) => this.logger.debug(`Not cut out: ${String(err)}`));
  }

  /** Change a garment only where it still is as described. */
  private updateUnreviewed(id: number) {
    const em = this.garmentRepository.getEntityManager().fork();
    return (still: FilterQuery<Garment>, change: Partial<Garment>) =>
      em.nativeUpdate(
        Garment,
        { ...(still as object), id, needsDetails: true },
        change,
      );
  }

  /** Main colour of a stored photo, or undefined when it can't be read. */
  private async suggestColor(
    fileName: string,
  ): Promise<GarmentColor | undefined> {
    try {
      const image = await this.fileService.getBufferPreferNobg(fileName);
      return image ? (await readPhotoColors(image)).main : undefined;
    } catch (err) {
      this.logger.warn(`Could not read colours from ${fileName}`, err);
      return undefined;
    }
  }

  countUnreviewed(userId?: number): Promise<number> {
    return this.garmentRepository.count(this.unreviewed(userId));
  }

  /** The next garments to review, oldest first so upload order is kept. */
  findUnreviewed(userId?: number): Promise<Garment[]> {
    return this.garmentRepository.find(this.unreviewed(userId), {
      populate: ['photo'],
      orderBy: { id: 'ASC' },
      limit: REVIEW_PAGE_SIZE,
    });
  }

  /** Unreviewed garments out of the given ones. */
  findUnreviewedByIds(ids: number[], userId?: number): Promise<Garment[]> {
    return this.garmentRepository.find({
      ...(this.unreviewed(userId) as object),
      id: { $in: ids },
    });
  }

  /**
   * Apply the review list.  Rows with a category are finished; rows without
   * one keep whatever was typed and stay on the list.
   */
  async saveReview(rows: ReviewRow[], userId?: number): Promise<void> {
    const garments = await this.garmentRepository.find(
      {
        ...(this.unreviewed(userId) as object),
        id: { $in: rows.map((row) => row.id) },
      },
      { populate: ['photo'] },
    );
    const byId = new Map(garments.map((garment) => [garment.id, garment]));

    for (const row of rows) {
      const garment = byId.get(row.id);
      if (garment && !row.remove) this.applyRow(garment, row);
    }
    await this.garmentRepository.getEntityManager().flush();
    for (const garment of garments) {
      if (garment.photo && !garment.needsDetails) {
        this.garmentService.showSuitablePiece(garment, [garment.photo]);
      }
    }

    for (const row of rows) {
      if (row.remove && byId.has(row.id)) {
        await this.garmentService.remove(row.id, userId);
      }
    }
  }

  private applyRow(garment: Garment, row: ReviewRow): void {
    garment.name = row.name?.trim() || undefined;
    garment.color = Object.values(GarmentColor).find(
      (color) => color === (row.color as GarmentColor),
    );
    const category = row.category?.trim();
    if (category) {
      garment.category = category;
      garment.needsDetails = false;
    }
  }

  private unreviewed(userId?: number): FilterQuery<Garment> {
    return {
      owner: userId != null ? { id: userId } : null,
      needsDetails: true,
    };
  }
}
