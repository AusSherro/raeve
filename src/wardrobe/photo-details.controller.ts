import {
  BadRequestException,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { I18nLang } from 'nestjs-i18n';
import { buffer } from 'node:stream/consumers';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import {
  PhotoDetailsService,
  type SuggestedDetails,
} from './photo-details.service';

/** The page makes photos smaller first, but may not manage to. */
const LARGEST_PHOTO = 30 * 1024 * 1024;

@UseGuards(ConditionalAuthGuard)
@Controller('photo-details')
export class PhotoDetailsController {
  constructor(private readonly photoDetailsService: PhotoDetailsService) {}

  /** Suggest details for a photo that isn't saved yet. It isn't kept. */
  @Post()
  @HttpCode(200)
  async suggest(
    @Req() req: Request,
    @I18nLang() lang: string,
  ): Promise<Partial<SuggestedDetails>> {
    const size = Number(req.headers['content-length']);
    if (!req.is('image/*') || !(size > 0 && size <= LARGEST_PHOTO)) {
      req.resume();
      throw new BadRequestException('A photo is required');
    }
    const photo = await buffer(req);
    return (await this.photoDetailsService.suggest(photo, lang)) ?? {};
  }
}
