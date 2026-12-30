import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { seconds, Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { I18n, I18nContext, I18nLang } from 'nestjs-i18n';
import { buffer } from 'node:stream/consumers';
import { ConditionalAuthGuard } from '../../auth/conditional-auth.guard';
import { PROVIDERS } from '../suggest/look-provider';
import { buildRecreateView, readPicks } from './recreate-view';
import { RecreateService } from './recreate.service';

/** The page makes photos smaller first, but may not manage to. */
const LARGEST_PHOTO = 30 * 1024 * 1024;

/** Puts together a look from a photo. Only what is saved as outfit is kept. */
@UseGuards(ConditionalAuthGuard)
@Controller('recreate')
export class RecreateController {
  constructor(private readonly recreateService: RecreateService) {}

  @Get()
  @Render('recreate/index')
  index() {
    return {};
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: seconds(60) } })
  async start(
    @Req() req: Request,
    @I18nLang() lang: string,
  ): Promise<{ path: string }> {
    const size = Number(req.headers['content-length']);
    if (!req.is('image/*') || !(size > 0 && size <= LARGEST_PHOTO)) {
      req.resume();
      throw new BadRequestException('A photo is required');
    }
    const photo = await buffer(req);
    const id = await this.recreateService.start(req.user?.userId, photo, lang);
    return { path: `/recreate/${id}` };
  }

  /** The answer takes a while, so the page asks for it once it's open. */
  @Get(':id')
  async show(
    @Param('id') id: string,
    @Query('pick') pick: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const known = await this.recreateService.exists(id, req.user?.userId);
    if (!known) return res.render('recreate/index', { forgotten: true });
    return res.render('recreate/show', {
      id,
      query: pick ? `?pick=${encodeURIComponent(pick)}` : '',
    });
  }

  @Get(':id/result')
  @Render('partials/recreate_result')
  async result(
    @Param('id') id: string,
    @Query('pick') pick: string | undefined,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    return this.view(id, pick, req, i18n);
  }

  @Post(':id/ask')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: seconds(60) } })
  @Render('partials/recreate_result')
  async ask(
    @Param('id') id: string,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    await this.recreateService.ask(id, req.user?.userId);
    return this.view(id, undefined, req, i18n);
  }

  @Get(':id/photo')
  async photo(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const photo = await this.recreateService.photo(id, req.user?.userId);
    return send(res, photo);
  }

  @Get(':id/piece/:index')
  async piece(
    @Param('id') id: string,
    @Param('index', ParseIntPipe) index: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { recreateService } = this;
    return send(
      res,
      await recreateService.pieceImage(id, index, req.user?.userId),
    );
  }

  private async view(
    id: string,
    pick: string | undefined,
    req: Request,
    i18n: I18nContext,
  ) {
    const userId = req.user?.userId;
    const picks = readPicks(pick);
    if (!(await this.recreateService.exists(id, userId))) {
      return { forgotten: true };
    }
    const [look, ai] = await Promise.all([
      this.recreateService.result(id, userId, picks),
      this.recreateService.aiConfig(userId),
    ]);
    if (!look) {
      return { waiting: true, id, query: pick ? `?pick=${pick}` : '' };
    }
    return {
      ...buildRecreateView(id, look, picks, i18n),
      ai: ai && {
        local: ai.provider === 'local',
        args: { service: PROVIDERS[ai.provider].name },
      },
    };
  }
}

function send(res: Response, image?: Buffer) {
  if (!image) throw new NotFoundException('Photo not found');
  return res
    .type('image/webp')
    .setHeader('Cache-Control', 'private, max-age=3600')
    .send(image);
}
