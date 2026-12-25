import { EntityRepository, FilterQuery } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';
import type { Observable } from 'rxjs';
import { Garment } from '../dal/entity/garment.entity';
import { FileService } from '../file/file-service.abstract';
import { GarmentCategory } from './garment-category.enum';
import { GarmentColor } from './garment-color.enum';
import { pieceCategory } from './garment-pieces';
import { GarmentService } from './garment.service';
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

@Injectable()
export class BulkAddService {
  private readonly logger = new Logger(BulkAddService.name);

  constructor(
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    private readonly garmentService: GarmentService,
    private readonly fileService: FileService,
  ) {}

  /** Save one uploaded photo as a garment that still needs its details. */
  async addFromPhoto(
    category$: Promise<string | undefined>,
    files$: Observable<MultipartFileStream>,
    userId?: number,
  ): Promise<Garment> {
    const { garment } = await this.garmentService.createFromMultipartWithDedup(
      category$.then((category) => ({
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
    void this.improveColor(garment.id, fileName, garment.color);
    return garment;
  }

  /**
   * Someone in the photo wears more than one garment: add the ones it doesn't
   * show yet as garments of their own, waiting for their details.
   */
  async addOtherPieces(fileName: string, userId?: number): Promise<number> {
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
        .then(() => this.improveColor(garment.id, newName))
        .catch((err) =>
          this.logger.warn(`Could not cut out ${newName}: ${String(err)}`),
        );
    }
    return others.length;
  }

  /**
   * The background can hide the garment's colour, so look again once the photo
   * is cut out, unless someone has filled in the details by then.
   */
  private async improveColor(
    id: number,
    fileName: string,
    guess?: GarmentColor,
  ): Promise<void> {
    try {
      await this.fileService.tidy(fileName);
      const color = await this.suggestColor(fileName);
      if (!color || color === guess) return;
      await this.garmentRepository
        .getEntityManager()
        .fork()
        .nativeUpdate(
          Garment,
          { id, needsDetails: true, color: guess ?? null },
          { color },
        );
    } catch (err) {
      this.logger.debug(
        `Kept the first colour for ${fileName}: ${String(err)}`,
      );
    }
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
