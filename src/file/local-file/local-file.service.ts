import { EntityManager, EntityRepository } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as path from 'path';
import { lastValueFrom, mergeMap, Observable, tap } from 'rxjs';
import sharp from 'sharp';
import { File } from '../../dal/entity/file.entity';
import { User } from '../../dal/entity/user.entity';
import { FileService, STORED_PHOTO_SIZE } from '../file-service.abstract';

@Injectable()
export class LocalFileService extends FileService {
  protected readonly storageType = 'local';
  private directory: string;

  constructor(
    readonly configService: ConfigService,
    @InjectRepository(File)
    private readonly fileRepository: EntityRepository<File>,
    private readonly em: EntityManager,
  ) {
    super(configService);
    this.logger.debug('constructor');
    this.directory = configService.getOrThrow('DATA_PATH');
    this.setupDir();
  }

  async storeImageFromFileUpload(
    upload$: Observable<MultipartFileStream>,
    userId?: number,
    fileName?: string,
  ): Promise<File> {
    const storedFileName = fileName ?? randomUUID() + '.webp';
    const transformer = sharp()
      .autoOrient()
      .webp({ quality: 100 })
      .resize(STORED_PHOTO_SIZE, STORED_PHOTO_SIZE, {
        fit: sharp.fit.inside,
        withoutEnlargement: true,
      });

    try {
      // https://rxjs.dev/api/index/function/lastValueFrom
      await lastValueFrom(
        upload$.pipe(
          // https://rxjs.dev/api/operators/tap
          tap((fileStream: MultipartFileStream) => {
            if (!fileStream.mimetype?.startsWith('image/')) {
              throw new HttpException('Wrong filetype', HttpStatus.BAD_REQUEST);
            }
          }),
          // https://rxjs.dev/api/operators/mergeMap
          mergeMap((fileStream: MultipartFileStream) =>
            this.storeTransformed(fileStream, transformer, storedFileName),
          ),
        ),
      );
    } catch (error) {
      throw this.toUploadError(error);
    }

    // repository.create => save pattern used to so that the @BeforeInsert decorated method
    // will fire generating a uuid for the shareableId
    const file = this.fileRepository.create({
      fileName: storedFileName,
      createdOn: new Date().toISOString(),
      createdBy:
        userId == null
          ? undefined
          : this.em.getReference(User, userId, { wrapped: true }),
    });
    await this.em.persistAndFlush(file);
    return file;
  }

  /** Absolute path of a stored image; refuses any other file in DATA_PATH. */
  private imagePath(fileName: string): string {
    this.assertStoredImageName(fileName);
    return path.join(this.directory, fileName);
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async get(fileName: string): Promise<Readable | undefined> {
    const filePath = this.imagePath(fileName);
    if (!fs.existsSync(filePath)) throw new NotFoundException('File not found');
    return fs.createReadStream(filePath);
  }

  async versionOf(fileName: string): Promise<string | undefined> {
    const stats = await fs.promises
      .stat(this.imagePath(fileName))
      .catch(() => undefined);
    return stats && `${stats.mtimeMs}-${stats.size}`;
  }

  async getByShareableId(shareableId: string): Promise<Readable | undefined> {
    const file = await this.fileRepository.findOne({ shareableId });
    if (!file) throw new NotFoundException('File not found');
    return this.get(file.fileName);
  }

  async delete(fileName: string): Promise<void> {
    return fs.promises
      .rm(this.imagePath(fileName), { force: true })
      .catch((err) => this.logger.warn(err));
  }

  public async deleteById(fileId: number, userId: number): Promise<void> {
    const file = await this.fileRepository.findOneOrFail({
      id: fileId,
      createdBy: userId,
    });
    await fs.promises
      .rm(this.imagePath(file.fileName), { force: true })
      .catch((err) => this.logger.warn(err));
    await this.fileRepository.getEntityManager().removeAndFlush(file);
  }

  protected async store(fileName: string, stream: Readable): Promise<void> {
    const filePath = this.imagePath(fileName);
    // Write beside the target and rename, so a failed or half-finished write is
    // never served as the finished image.
    const tempPath = `${filePath}.${randomUUID()}.tmp`;
    try {
      await pipeline(stream, fs.createWriteStream(tempPath));
      await fs.promises.rename(tempPath, filePath);
    } catch (error) {
      await fs.promises.rm(tempPath, { force: true });
      throw error;
    }
  }

  setupDir() {
    if (!fs.existsSync(this.directory)) {
      this.logger.debug('creating uploads directory');
      fs.mkdirSync(this.directory, { recursive: true });
    }
    this.logger.debug('uploads directory exists');
  }
}
