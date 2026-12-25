import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { buffer } from 'node:stream/consumers';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import * as yauzl from 'yauzl';
import * as yazl from 'yazl';
import { FileService } from '../file/file-service.abstract';
import { GarmentService, type ImportResult } from './garment.service';
import {
  backupPhotoNames,
  parseWardrobeBackup,
  type WardrobeBackup,
} from './wardrobe-backup';

const DATA_ENTRY = 'wardrobe.json';
const PHOTO_FOLDER = 'photos/';
const MAX_DATA_BYTES = 200 * 1024 * 1024;
const MAX_PHOTO_BYTES = 100 * 1024 * 1024;
const PHOTO_FORMATS = new Set(['webp', 'png', 'jpeg', 'gif', 'heif']);

export interface RestoreResult extends ImportResult {
  photos: number;
  /** Photos the backup mentions that were not in it, or were damaged. */
  missingPhotos: number;
}

/**
 * Whole-wardrobe backups: one zip with the exported data (`wardrobe.json`) and
 * every photo (`photos/<name>`), including background-removed versions.
 */
@Injectable()
export class WardrobeArchiveService {
  private readonly logger = new Logger(WardrobeArchiveService.name);

  constructor(
    private readonly garmentService: GarmentService,
    private readonly fileService: FileService,
  ) {}

  /** Stream a backup. Photos are read one at a time as the zip is consumed. */
  async create(userId?: number): Promise<Readable> {
    const data = await this.garmentService.exportData(userId);
    const zip = new yazl.ZipFile();
    const output = zip.outputStream as Readable;
    zip.addBuffer(Buffer.from(JSON.stringify(data, null, 2)), DATA_ENTRY);
    // Break the download off on failure: a zip that quietly lacks photos is
    // worse than one that doesn't open.
    zip.on('error', (err: Error) => output.destroy(err));
    this.addPhotos(zip, output, data).then(
      () => zip.end(),
      (err: Error) => output.destroy(err),
    );
    return output;
  }

  private async addPhotos(
    zip: yazl.ZipFile,
    output: Readable,
    data: WardrobeBackup,
  ): Promise<void> {
    let current: Readable | undefined;
    // A cancelled download stops reading, so let go of the open photo.
    output.once('close', () => current?.destroy());

    const names = new Set(data.garments.flatMap(backupPhotoNames));
    for (const name of this.withCutOuts(names)) {
      current = await this.readPhoto(name);
      if (output.destroyed) {
        current?.destroy();
        return;
      }
      if (!current) {
        if (names.has(name)) this.logger.warn(`Photo ${name} is missing`);
        continue;
      }
      zip.addReadStream(current, PHOTO_FOLDER + name, { compress: false });
      await finished(current);
    }
  }

  private withCutOuts(names: Iterable<string>): string[] {
    return [...names].flatMap((name) => [
      name,
      this.fileService.nobgFileName(name),
    ]);
  }

  private async readPhoto(name: string): Promise<Readable | undefined> {
    try {
      return await this.fileService.get(name);
    } catch (err) {
      if (err instanceof NotFoundException) return undefined;
      throw err;
    }
  }

  /**
   * Restore a backup zip into the person's wardrobe. Photos are stored under
   * new names, so an existing file is never replaced, and they are removed
   * again if the data can't be imported.
   */
  async restore(zipPath: string, userId?: number): Promise<RestoreResult> {
    const zip = await this.open(zipPath);
    try {
      const entries = await this.readEntries(zip);
      const data = await this.readData(zip, entries);
      return await this.restoreEntries(zip, entries, data, userId);
    } finally {
      zip.close();
    }
  }

  private async open(zipPath: string): Promise<yauzl.ZipFile> {
    try {
      return await yauzl.openPromise(zipPath, {
        autoClose: false,
        lazyEntries: true,
      });
    } catch {
      throw new BadRequestException(
        'This file is not a complete zip file. Try downloading or copying it again.',
      );
    }
  }

  private async readEntries(
    zip: yauzl.ZipFile,
  ): Promise<Map<string, yauzl.Entry>> {
    const entries = new Map<string, yauzl.Entry>();
    try {
      for await (const entry of zip.eachEntry()) {
        entries.set(entry.fileName, entry);
      }
    } catch {
      throw new BadRequestException('This zip file is damaged');
    }
    return entries;
  }

  private async readData(
    zip: yauzl.ZipFile,
    entries: Map<string, yauzl.Entry>,
  ): Promise<WardrobeBackup> {
    const entry = entries.get(DATA_ENTRY);
    if (!entry) {
      throw new BadRequestException('This zip file is not a Raeve backup');
    }
    const content = await this.readEntry(zip, entry, MAX_DATA_BYTES);
    let json: unknown;
    try {
      json = JSON.parse(content?.toString('utf8') ?? '');
    } catch {
      throw new BadRequestException('The wardrobe data in this zip is damaged');
    }
    return parseWardrobeBackup(json);
  }

  /** An entry's content, or undefined when it is too large or damaged. */
  private async readEntry(
    zip: yauzl.ZipFile,
    entry: yauzl.Entry,
    maxBytes: number,
  ): Promise<Buffer | undefined> {
    // yauzl stops reading if there turns out to be more than uncompressedSize.
    if (entry.uncompressedSize > maxBytes) return undefined;
    try {
      const content = await buffer(await zip.openReadStreamPromise(entry));
      return crc32(content) === entry.crc32 ? content : undefined;
    } catch (err) {
      this.logger.warn(`Could not read ${entry.fileName} from backup`, err);
      return undefined;
    }
  }

  private async restoreEntries(
    zip: yauzl.ZipFile,
    entries: Map<string, yauzl.Entry>,
    data: WardrobeBackup,
    userId?: number,
  ): Promise<RestoreResult> {
    const present = await this.garmentService.findBackedUpGarments(
      data,
      userId,
    );
    const wanted = new Set(
      data.garments
        .filter((_garment, index) => !present.has(index))
        .flatMap(backupPhotoNames),
    );

    const restored = new Map<string, string>();
    const stored: string[] = [];
    try {
      for (const name of wanted) {
        const photo = await this.readImage(zip, entries, name);
        if (!photo) continue;
        const newName = `${randomUUID()}.webp`;
        stored.push(newName);
        await this.fileService.storeUnchanged(newName, photo);
        restored.set(name, newName);

        const cutOut = await this.readImage(
          zip,
          entries,
          this.fileService.nobgFileName(name),
        );
        if (cutOut) {
          const cutOutName = this.fileService.nobgFileName(newName);
          stored.push(cutOutName);
          await this.fileService.storeUnchanged(cutOutName, cutOut);
        }
      }
      const result = await this.garmentService.importData(
        data,
        userId,
        restored,
      );
      return {
        ...result,
        photos: restored.size,
        missingPhotos: wanted.size - restored.size,
      };
    } catch (err) {
      for (const name of stored) {
        await this.fileService
          .delete(name)
          .catch((deleteErr) => this.logger.warn(deleteErr));
      }
      throw err;
    }
  }

  /** A photo from the zip as webp, the only format the app stores. */
  private async readImage(
    zip: yauzl.ZipFile,
    entries: Map<string, yauzl.Entry>,
    name: string,
  ): Promise<Buffer | undefined> {
    const entry = entries.get(PHOTO_FOLDER + name);
    if (!entry) return undefined;
    const content = await this.readEntry(zip, entry, MAX_PHOTO_BYTES);
    if (!content) return undefined;
    try {
      const { format } = await sharp(content).metadata();
      if (!PHOTO_FORMATS.has(format)) return undefined;
      if (format === 'webp') return content;
      return await sharp(content).webp({ quality: 100 }).toBuffer();
    } catch {
      return undefined;
    }
  }
}
