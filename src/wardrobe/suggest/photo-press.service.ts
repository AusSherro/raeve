import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { FileService } from '../../file/file-service.abstract';
import {
  type ProviderConfig,
  ProviderError,
  type ProviderProblem,
} from './look-provider';
import { pressPhoto } from './photo-press';

const PHOTO_SIZE = 1080;

/** Has photos pressed by an AI service, one press per photo at a time. */
@Injectable()
export class PhotoPressService {
  private readonly logger = new Logger(PhotoPressService.name);
  private readonly pressing = new Set<string>();
  private readonly problems = new Map<string, ProviderProblem>();

  constructor(private readonly fileService: FileService) {}

  isPressing(fileName: string): boolean {
    return this.pressing.has(fileName);
  }

  /** Why the last try failed, until the next one. */
  problem(fileName: string): ProviderProblem | undefined {
    return this.problems.get(fileName);
  }

  /** Send a photo off in the background. The result is shown when it arrives. */
  start(fileName: string, config: ProviderConfig): void {
    if (this.pressing.has(fileName)) return;
    this.pressing.add(fileName);
    this.problems.delete(fileName);
    this.press(fileName, config)
      .catch((err) => {
        this.logger.warn(`Could not press ${fileName}: ${String(err)}`);
        this.problems.set(
          fileName,
          err instanceof ProviderError ? err.problem : 'reply',
        );
      })
      .finally(() => this.pressing.delete(fileName));
  }

  private async press(fileName: string, config: ProviderConfig): Promise<void> {
    // Older clean-ups left whoever wore the clothes in the photo.
    if (!(await this.fileService.wasTidied(fileName))) {
      await this.fileService.tidy(fileName).catch(() => undefined);
    }
    const photo = await this.fileService.getPhotoToPress(fileName);
    if (!photo) throw new Error('The photo is missing');
    // A fresh JPEG also drops the location and camera details in the file.
    const jpeg = await sharp(photo)
      .autoOrient()
      .resize(PHOTO_SIZE, PHOTO_SIZE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 92 })
      .toBuffer();
    await this.fileService.storePressedPhoto(
      fileName,
      await pressPhoto(config, jpeg),
    );
  }
}
