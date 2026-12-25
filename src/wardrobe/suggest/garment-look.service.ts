import { EntityManager } from '@mikro-orm/core';
import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import type { Garment } from '../../dal/entity/garment.entity';
import { GarmentLook } from '../../dal/entity/garment-look.entity';
import { FileService } from '../../file/file-service.abstract';
import { readPhotoColors } from '../photo-colors';
import type { GarmentLookData } from './garment-look';
import {
  type ProviderConfig,
  ProviderError,
  type ProviderProblem,
  readLook,
} from './look-provider';

export interface ReadingProgress {
  running: boolean;
  total: number;
  done: number;
  failed: number;
  /** Why reading stopped early. */
  problem?: ProviderProblem;
}

const CLOUD_WORKERS = 3;
/** Give up when the first few photos all fail, rather than paying for more. */
const MAX_FIRST_FAILURES = 3;
const PHOTO_SIZE = 768;
/** The cut-out may appear later, so guesses from a full photo expire. */
const GUESS_MS = 10 * 60_000;
const COLOR_WORKERS = 4;

@Injectable()
export class GarmentLookService {
  private readonly logger = new Logger(GarmentLookService.name);
  private readonly readings = new Map<number | undefined, ReadingProgress>();
  private readonly colorCache = new Map<
    string,
    { colors: string[]; until: number }
  >();

  constructor(
    private readonly em: EntityManager,
    private readonly fileService: FileService,
  ) {}

  /** Saved descriptions that still match each garment's cover photo. */
  async findLooks(garments: Garment[]): Promise<Map<number, GarmentLookData>> {
    if (!garments.length) return new Map();
    const photoById = new Map(garments.map((g) => [g.id, g.photo?.fileName]));
    const rows = await this.em.find(GarmentLook, {
      garment: { $in: [...photoById.keys()] },
    });
    return new Map(
      rows
        .filter((row) => photoById.get(row.garment.id) === row.photoFileName)
        .map((row) => [row.garment.id, row.look]),
    );
  }

  async findUnread(garments: Garment[]): Promise<Garment[]> {
    const looks = await this.findLooks(garments);
    return garments.filter((g) => g.photo && !looks.has(g.id));
  }

  /** Colours read on this machine, for garments no AI service has described. */
  async findPhotoColors(garments: Garment[]): Promise<Map<number, string[]>> {
    const result = new Map<number, string[]>();
    await runWorkers(garments, COLOR_WORKERS, async (garment) => {
      const fileName = garment.photo?.fileName;
      if (fileName) result.set(garment.id, await this.photoColors(fileName));
    });
    return result;
  }

  private async photoColors(fileName: string): Promise<string[]> {
    const cached = this.colorCache.get(fileName);
    if (cached && cached.until > Date.now()) return cached.colors;
    let colors: string[] = [];
    let cutout = false;
    try {
      const image = await this.fileService.getBufferPreferNobg(fileName);
      if (image) {
        const read = await readPhotoColors(image);
        colors = read.colors.map(({ hex }) => hex);
        cutout = read.cutout;
      }
    } catch (err) {
      this.logger.warn(`No colours from ${fileName}: ${String(err)}`);
    }
    this.colorCache.set(fileName, {
      colors,
      until: cutout ? Infinity : Date.now() + GUESS_MS,
    });
    return colors;
  }

  progress(userId?: number): ReadingProgress | undefined {
    return this.readings.get(userId);
  }

  /**
   * Send unread photos to the chosen service, in the background. Does nothing
   * while a reading is already running for this person.
   */
  startReading(
    userId: number | undefined,
    garments: Garment[],
    config: ProviderConfig,
  ): void {
    if (this.readings.get(userId)?.running || !garments.length) return;
    const progress: ReadingProgress = {
      running: true,
      total: garments.length,
      done: 0,
      failed: 0,
    };
    this.readings.set(userId, progress);
    const jobs = garments.map((garment) => ({
      garmentId: garment.id,
      fileName: garment.photo!.fileName,
    }));
    const workers = config.provider === 'local' ? 1 : CLOUD_WORKERS;
    void runWorkers(jobs, workers, async (job) => {
      if (progress.running) await this.readOne(job, config, progress);
    }).finally(() => (progress.running = false));
  }

  /** Stop after the photos already on their way. */
  stopReading(userId?: number): void {
    const progress = this.readings.get(userId);
    if (progress) progress.running = false;
  }

  private async readOne(
    job: { garmentId: number; fileName: string },
    config: ProviderConfig,
    progress: ReadingProgress,
  ): Promise<void> {
    try {
      const image = await this.fileService.getBufferPreferNobg(job.fileName);
      if (!image) throw new Error('The photo is missing');
      // A fresh JPEG also drops the location and camera details in the file.
      const jpeg = await sharp(image)
        .autoOrient()
        .resize(PHOTO_SIZE, PHOTO_SIZE, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 85 })
        .toBuffer();
      const look = await readLook(config, jpeg);
      await this.em.fork().upsert(
        GarmentLook,
        {
          garment: job.garmentId,
          photoFileName: job.fileName,
          look,
        },
        { onConflictFields: ['garment'] },
      );
      progress.done++;
    } catch (err) {
      this.logger.warn(`Garment ${job.garmentId} not read: ${String(err)}`);
      progress.failed++;
      const problem = err instanceof ProviderError ? err.problem : 'reply';
      const hopeless = !progress.done && progress.failed >= MAX_FIRST_FAILURES;
      if (problem !== 'reply' || hopeless) {
        progress.problem ??= problem;
        progress.running = false;
      }
    }
  }
}

async function runWorkers<T>(
  items: T[],
  workers: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        await run(item);
      }
    }),
  );
}
