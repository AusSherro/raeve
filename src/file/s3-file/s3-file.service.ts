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
import { Upload } from '@aws-sdk/lib-storage';
import { InjectS3, type S3 } from 'nestjs-s3';
import { lastValueFrom, mergeMap, Observable, tap } from 'rxjs';
import sharp from 'sharp';
import { Readable } from 'stream';
import { File } from '../../dal/entity/file.entity';
import { User } from '../../dal/entity/user.entity';
import { FileService, STORED_PHOTO_SIZE } from '../file-service.abstract';

@Injectable()
export class S3FileService extends FileService {
  protected readonly storageType = 'object';
  private bucketName: string;

  constructor(
    @InjectS3() private readonly s3: S3,
    readonly configService: ConfigService,
    @InjectRepository(File)
    private readonly fileRepository: EntityRepository<File>,
    private readonly em: EntityManager,
  ) {
    super(configService);
    this.bucketName = configService.get('OBJECT_STORAGE_BUCKET_NAME') as string;
  }

  public async storeImageFromFileUpload(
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

  public async delete(url: string): Promise<void> {
    this.logger.debug(this.delete.name);
    const splitUrl = url.split('/');
    const objectName = splitUrl[splitUrl.length - 1];
    await this.s3.deleteObject({
      Bucket: this.bucketName,
      Key: objectName,
    });
    this.logger.debug(`Deleted image by url ${url}`);
  }

  public async deleteById(fileId: number, userId: number): Promise<void> {
    const file = await this.fileRepository.findOneOrFail({
      id: fileId,
      createdBy: userId,
    });
    await this.s3.deleteObject({
      Bucket: this.bucketName,
      Key: file.fileName,
    });
    await this.fileRepository.getEntityManager().removeAndFlush(file);
  }

  async get(fileName: string): Promise<Readable | undefined> {
    this.assertStoredImageName(fileName);
    try {
      const result = await this.s3.getObject({
        Bucket: this.bucketName,
        Key: fileName,
      });
      return result.Body as Readable;
    } catch (error) {
      if (error instanceof Error && error.name === 'NoSuchKey') {
        throw new NotFoundException('File not found');
      }
      throw error;
    }
  }

  async getByShareableId(shareableId: string): Promise<Readable | undefined> {
    const file = await this.fileRepository.findOne({ shareableId });
    if (!file) throw new NotFoundException('File not found');
    return this.get(file.fileName);
  }

  protected async store(fileName: string, stream: Readable): Promise<void> {
    const upload = new Upload({
      client: this.s3,
      params: {
        Bucket: this.bucketName,
        Key: fileName,
        Body: stream,
        ContentType: 'image/webp',
      },
    });
    await upload.done();
  }
}
