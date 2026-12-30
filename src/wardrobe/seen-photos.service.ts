import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import type { Garment } from '../dal/entity/garment.entity';
import { FileService } from '../file/file-service.abstract';
import { PhotoReader } from '../file/reading/photo-reader';
import { readPhotoColors } from './photo-colors';
import { Recent } from './shop-check/recent';
import { toLength1 } from './shop-check/similar';

export interface SeenPhoto {
  colors: string[];
  cutout: boolean;
  /** What the photo reading model saw, scaled to length 1. */
  seen?: number[];
}

/**
 * Someone is waiting. What takes longer, such as the one-time download of the
 * model, carries on in the background and is ready for the next time.
 */
const READING_WAIT = 20_000;

/** Remembers what the photo reading model saw, to compare garments with. */
@Injectable()
export class SeenPhotosService {
  private readonly logger = new Logger(SeenPhotosService.name);
  private readonly readings = new Recent<number[]>(3000, Infinity);

  constructor(
    private readonly fileService: FileService,
    private readonly photoReader: PhotoReader,
  ) {}

  /** Everything a photo tells. `id` names it, so it's read only once. */
  async look(image: Buffer, id: string): Promise<SeenPhoto> {
    const { colors, cutout } = await readPhotoColors(image).catch(() => ({
      colors: [],
      cutout: false,
    }));
    return {
      colors: colors.map(({ hex }) => hex),
      cutout,
      seen: await this.read(id, image, cutout),
    };
  }

  /** `piece` says that the photo shows one garment and nothing else. */
  read(id: string, image: Buffer, piece: boolean) {
    if (!this.photoReader.enabled) return Promise.resolve(undefined);
    // A cut-out may have been made since the last time.
    const key = `${id} ${piece ? 'piece' : 'photo'}`;
    return this.within(
      READING_WAIT,
      this.readings.get(key, async () =>
        toLength1(await this.photoReader.read(image, piece)),
      ),
    );
  }

  async readGarment({ photo }: Garment): Promise<number[] | undefined> {
    if (!photo) return undefined;
    const image = await this.fileService.getBufferPreferNobg(photo.fileName);
    if (!image) return undefined;
    const isPiece = await sharp(image)
      .stats()
      .then(({ isOpaque }) => !isOpaque)
      .catch(() => false);
    return this.read(photo.fileName, image, isPiece);
  }

  /** Undefined if it fails or takes too long; it isn't stopped. */
  async within<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), ms);
    });
    try {
      return await Promise.race([work, tooLate]);
    } catch (err) {
      this.logger.warn(`Carrying on without a photo: ${String(err)}`);
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
