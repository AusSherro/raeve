import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import sharp from 'sharp';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import type { Collection } from '../dal/entity/collection.entity';
import type { Outfit } from '../dal/entity/outfit.entity';
import { LOOK_STYLES } from '../look-book/compose-look';
import {
  LookBookService,
  type LookOptions,
} from '../look-book/look-book.service';
import { picturePdf } from '../look-book/picture-pdf';
import { PAGE } from '../look-book/scenery';
import { CollectionService } from './collection.service';
import { OutfitService } from './outfit.service';

interface LookQuery {
  style?: string;
  title?: string;
  captions?: string;
  /** Which page of a look book it is. */
  turn?: string;
  /** Small version, for choosing a style. */
  small?: string;
  /** Save it instead of showing it. */
  save?: string;
}

const MAX_TITLE_LENGTH = 80;
/** Browsers refuse to share more files than this at once. */
const MAX_SHARED_FILES = 10;

/** Look book pages: outfits as pictures to save or send to someone. */
@UseGuards(ConditionalAuthGuard)
@Controller('look-book')
export class LookBookController {
  constructor(
    private readonly outfitService: OutfitService,
    private readonly collectionService: CollectionService,
    private readonly lookBookService: LookBookService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get('outfits/:id')
  @Render('look-book/show')
  async outfitPage(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: LookQuery,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const outfit = await this.outfitService.findOne(id, this.userId(req));
    const options = this.readOptions(query, outfit.name);
    const picture = `/look-book/outfits/${id}/look.jpg`;
    const name = outfit.name || i18n.t('lang.UNTITLED_OUTFIT');
    const pages = outfit.garments.length
      ? [{ name, src: `${picture}?${this.toQuery(options)}` }]
      : [];
    return {
      heading: name,
      backHref: `/outfits/${id}`,
      ...this.viewOptions(options, picture, i18n),
      titleEditable: true,
      pages,
      shareFiles: pages.map((page) => page.src).join(' '),
    };
  }

  @Get('outfits/:id/look.jpg')
  async outfitPicture(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: LookQuery,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const outfit = await this.outfitService.findOne(id, this.userId(req));
    if (!outfit.garments.length) throw new NotFoundException('Empty outfit');
    const picture = await this.lookBookService.drawOutfit(
      outfit,
      this.readOptions(query, outfit.name),
      query.small != null,
    );
    return this.sendPicture(res, picture, query, outfit.name);
  }

  @Get('collections/:id')
  @Render('look-book/show')
  async collectionPage(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: LookQuery,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const collection = await this.collectionService.findOne(
      id,
      this.userId(req),
    );
    const options = this.readOptions(query);
    const search = this.toQuery(options);
    const cover = `/look-book/collections/${id}/cover.jpg`;
    const pdf = `/look-book/collections/${id}/look-book.pdf?${search}`;
    const outfits = this.pagesOf(collection);
    const pages = outfits.length
      ? [
          { name: i18n.t('lang.LOOK_COVER'), src: `${cover}?${search}` },
          ...outfits.map((outfit, turn) => ({
            name: outfit.name || i18n.t('lang.UNTITLED_OUTFIT'),
            src: `/look-book/outfits/${outfit.id}/look.jpg?${search}&turn=${turn}`,
          })),
        ]
      : [];
    return {
      heading: collection.name,
      backHref: `/collections/${id}`,
      ...this.viewOptions(options, cover, i18n),
      pages,
      pdf: pages.length ? pdf : undefined,
      shareFiles:
        pages.length > MAX_SHARED_FILES
          ? pdf
          : pages.map((page) => page.src).join(' '),
    };
  }

  @Get('collections/:id/cover.jpg')
  async cover(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: LookQuery,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const collection = await this.collectionService.findOne(
      id,
      this.userId(req),
    );
    const picture = await this.drawCover(
      collection,
      this.readOptions(query),
      query.small != null,
    );
    return this.sendPicture(res, picture, query, collection.name);
  }

  @Get('collections/:id/look-book.pdf')
  async pdf(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: LookQuery,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const collection = await this.collectionService.findOne(
      id,
      this.userId(req),
    );
    const options = this.readOptions(query);
    const pictures = [await this.drawCover(collection, options)];
    for (const [turn, outfit] of this.pagesOf(collection).entries()) {
      pictures.push(
        await this.lookBookService.drawOutfit(outfit, {
          ...options,
          title: outfit.name,
          turn,
        }),
      );
    }
    res.setHeader('Cache-Control', 'private, no-cache');
    res.attachment(`${this.fileName(collection.name)}.pdf`);
    return res.send(picturePdf(pictures, PAGE));
  }

  private pagesOf(collection: Collection): Outfit[] {
    return collection.outfits
      .getItems()
      .filter((outfit) => outfit.garments.length > 0);
  }

  private drawCover(
    collection: Collection,
    { style }: LookOptions,
    preview = false,
  ) {
    const page = {
      style,
      title: collection.name,
      subtitle: collection.description,
    };
    return this.lookBookService.drawCover(
      this.pagesOf(collection),
      page,
      preview,
    );
  }

  /** The form always sends a style, so without one these are the defaults. */
  private readOptions(query: LookQuery, defaultTitle?: string): LookOptions {
    const title =
      typeof query.title === 'string' ? query.title : (defaultTitle ?? '');
    return {
      style: LOOK_STYLES.find((style) => style === query.style) ?? 'sunlight',
      title: title.trim().slice(0, MAX_TITLE_LENGTH),
      captions: query.style == null || query.captions === '1',
      turn: Math.abs(parseInt(query.turn ?? '', 10)) || 0,
    };
  }

  /** Titles of a collection's pages come from the outfits, so none is sent. */
  private toQuery({ style, title, captions }: LookOptions): string {
    return new URLSearchParams({
      style,
      captions: captions ? '1' : '0',
      ...(title ? { title } : {}),
    }).toString();
  }

  private viewOptions(
    options: LookOptions,
    preview: string,
    i18n: I18nContext,
  ) {
    return {
      ...options,
      styles: LOOK_STYLES.map((style) => ({
        value: style,
        label: i18n.t(`lang.LOOK_STYLE_${style.toUpperCase()}`),
        checked: style === options.style,
        preview: `${preview}?${this.toQuery({ ...options, style })}&small=1`,
      })),
    };
  }

  private async sendPicture(
    res: Response,
    picture: Buffer,
    query: LookQuery,
    name?: string,
  ) {
    // Checked again each time, because the clothes may have changed.
    res.setHeader('Cache-Control', 'private, no-cache');
    if (query.save) res.attachment(`${this.fileName(name)}.jpg`);
    res.type('jpeg');
    return res.send(
      query.small
        ? await sharp(picture).resize(320).jpeg({ quality: 80 }).toBuffer()
        : picture,
    );
  }

  private fileName(name?: string): string {
    // Characters that Windows doesn't allow in file names
    return name?.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim() || 'Look book';
  }
}
