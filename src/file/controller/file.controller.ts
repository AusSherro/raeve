import { EntityRepository } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import {
  Controller,
  Get,
  Header,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  Render,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  MultipartFiles,
  MultipartFileStream,
  MultipartInterceptor,
} from '@proventuslabs/nestjs-multipart-form';
import { type Response } from 'express';
import { extname } from 'path';
import { Observable } from 'rxjs';
import type { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { AuthGuard } from '../../auth/auth.guard';
import { Payload } from '../../auth/dto/payload.dto';
import { User } from '../../auth/user.decorator';
import { User as UserEntity } from '../../dal/entity/user.entity';
import { FileService } from '../file-service.abstract';

/** These change when another version of a photo is chosen. */
const CHANGEABLE_IMAGE = 'public, max-age=300, stale-while-revalidate=86400';

@Controller('file')
export class FileController {
  private logger = new Logger(FileController.name);

  constructor(
    @Inject()
    private readonly fileService: FileService,
    @InjectRepository(UserEntity)
    private readonly userRepository: EntityRepository<UserEntity>,
  ) {}

  /** Stream an image to the client, handling failures on either side. */
  private async sendImage(
    readable: Readable | undefined,
    response: Response,
  ): Promise<void> {
    if (!readable) throw new NotFoundException('File not found');
    try {
      await pipeline(readable, response);
    } catch (err) {
      // The browser navigating away mid-download is not a server error.
      if ((err as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE')
        return;
      this.logger.error(err);
    }
  }

  /**
   * Label an image with its version. True when the browser already has that
   * one, and has been told so. To be called before the image is opened: if it
   * is replaced in between, the label is too old, and it is only fetched again.
   */
  private async alreadyHas(
    storedName: string,
    response: Response,
  ): Promise<boolean> {
    const version = await this.fileService.versionOf(storedName);
    if (!version) return false;
    response.setHeader('ETag', `"${version}"`);
    response.setHeader('Cache-Control', CHANGEABLE_IMAGE);
    if (!response.req.fresh) return false;
    response.status(304).end();
    return true;
  }

  @UseGuards(AuthGuard)
  @Get('files')
  @Render('files')
  async getFiles(@User() payload: Payload) {
    const user = await this.userRepository.findOne(
      { id: payload.userId },
      { populate: ['fileUploads'] },
    );
    return {
      files: user?.fileUploads,
    };
  }

  @UseGuards(AuthGuard)
  @Post('upload')
  @UseInterceptors(MultipartInterceptor())
  @Render('files')
  async uploadFile(
    @User() payload: Payload,
    @MultipartFiles('file') file$: Observable<MultipartFileStream>,
  ) {
    await this.fileService.storeImageFromFileUpload(file$, payload.userId);
    const user = await this.userRepository.findOne(
      { id: payload.userId },
      { populate: ['fileUploads'] },
    );
    return {
      files: user?.fileUploads,
    };
  }

  /** Which of the named photos are still being cleaned up. */
  @Get('tidying')
  @Header('Cache-Control', 'no-store')
  tidying(@Query('names') names?: string): string[] {
    return String(names ?? '')
      .split(',')
      .filter((name) => this.fileService.isTidying(name));
  }

  @Get(':fileName')
  @Header('Cache-Control', 'public, max-age=31536000, immutable') // public for CDN, max-age= 1 year for immutable content
  async getFile(
    @Param('fileName') fileName: string,
    @Res() response: Response,
  ) {
    const readable = await this.fileService.get(fileName);
    response.type(extname(fileName));
    await this.sendImage(readable, response);
  }

  @Get('watermark/:shareableId')
  @Header('Cache-Control', 'public, max-age=86400') // public for CDN, max-age= 24hrs in seconds
  @Header('content-type', 'image/jpeg')
  async watermark(
    @Param('shareableId') shareableId: string,
    @Res() response: Response,
  ) {
    const fileStream = await this.fileService.getByShareableId(shareableId);
    const readable = await this.fileService.watermarkImage(fileStream);
    await this.sendImage(readable, response);
  }

  @Get('nobg/:fileName')
  @Header('content-type', 'image/webp')
  async nobg(
    @Param('fileName') fileName: string,
    @Query('mode') mode: 'lazy' | 'eager' = 'lazy',
    @Res() response: Response,
  ) {
    const storedName = this.fileService.nobgFileName(fileName);
    if (await this.alreadyHas(storedName, response)) return;
    const stream = await this.fileService.getOrCreateNobgVariant(
      fileName,
      mode,
    );
    if (!stream) {
      return response
        .setHeader('Cache-Control', 'no-store')
        .redirect(302, `/file/${fileName}`);
    }
    response.setHeader('Cache-Control', CHANGEABLE_IMAGE);
    await this.sendImage(stream, response);
  }

  @Get('thumb/:fileName')
  @Header('content-type', 'image/webp')
  async thumb(@Param('fileName') fileName: string, @Res() response: Response) {
    const storedName = this.fileService.thumbFileName(fileName);
    if (await this.alreadyHas(storedName, response)) return;
    const stream = await this.fileService.getOrCreateThumbnail(fileName);
    if (!stream) {
      return response
        .setHeader('Cache-Control', 'no-store')
        .redirect(302, `/file/nobg/${fileName}`);
    }
    response.setHeader('Cache-Control', CHANGEABLE_IMAGE);
    await this.sendImage(stream, response);
  }
}
