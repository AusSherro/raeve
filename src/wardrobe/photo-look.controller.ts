import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Logger,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { I18nLang } from 'nestjs-i18n';
import { buffer } from 'node:stream/consumers';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { PIECES } from '../file/cleanup/worn-clothes';
import { FileService, PHOTO_STYLES } from '../file/file-service.abstract';
import { BulkAddService } from './bulk-add.service';
import { isClothing, suitablePieces } from './garment-pieces';
import { GarmentService } from './garment.service';
import { PROVIDERS } from './suggest/look-provider';
import { canPress } from './suggest/photo-press';
import { PhotoPressService } from './suggest/photo-press.service';
import { SuggestionSettingsService } from './suggest/suggestion-settings.service';

const LOOK_PATH = 'wardrobe/:id/photo/:fileId/look';
const FIX_PATH = 'wardrobe/:id/photo/:fileId/fix';
/** A black and white drawing the size of a photo is far smaller than this. */
const LARGEST_MASK = 20 * 1024 * 1024;

/** Chooses which version of a photo is shown, and tidies older photos. */
@UseGuards(ConditionalAuthGuard)
@Controller()
export class PhotoLookController {
  private readonly logger = new Logger(PhotoLookController.name);

  constructor(
    private readonly garmentService: GarmentService,
    private readonly bulkAddService: BulkAddService,
    private readonly fileService: FileService,
    private readonly pressService: PhotoPressService,
    private readonly settingsService: SuggestionSettingsService,
  ) {}

  /** `waited` is set while the panel polls for a photo that is being changed. */
  @Get(LOOK_PATH)
  @Render('partials/photo_look')
  async look(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() req: Request,
    @Query('waited') waited?: string,
  ) {
    return this.view(id, fileId, req, !!waited);
  }

  @Post(LOOK_PATH)
  @Render('partials/photo_look')
  async choose(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Body('style') wanted: string,
    @Req() req: Request,
  ) {
    const { fileName } = await this.photo(id, fileId, req);
    const style = PHOTO_STYLES.find((name) => name === wanted);
    if (!style) throw new BadRequestException('Unknown photo style');
    // Freshening can take a while, so the panel waits for it instead.
    if (style === 'fresh') this.fileService.startTidying(fileName);
    else await this.fileService.setPhotoStyle(fileName, style);
    return this.view(id, fileId, req, true);
  }

  /** Pick which piece of a worn outfit this garment is. */
  @Post(`${LOOK_PATH}/piece`)
  @Render('partials/photo_look')
  async choosePiece(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Body('piece') wanted: string,
    @Req() req: Request,
  ) {
    const { fileName } = await this.photo(id, fileId, req);
    const piece = PIECES.find((name) => name === wanted);
    if (!piece) throw new BadRequestException('Unknown piece');
    this.fileService
      .showPiece(fileName, piece)
      .catch((err) =>
        this.logger.warn(`Could not cut out ${fileName}: ${String(err)}`),
      );
    return this.view(id, fileId, req, true);
  }

  /** Put right whether someone is wearing the clothes. */
  @Post(`${LOOK_PATH}/worn`)
  @Render('partials/photo_look')
  async setWorn(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Body('worn') worn: string,
    @Req() req: Request,
  ) {
    const { fileName } = await this.photo(id, fileId, req);
    this.fileService.tidyAgain(fileName, worn === 'yes');
    return this.view(id, fileId, req, true);
  }

  /** Add the other pieces in the photo as garments of their own. */
  @Post(`${LOOK_PATH}/others`)
  @HttpCode(204)
  async addOthers(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() req: Request,
    @Res() res: Response,
    @I18nLang() lang: string,
  ) {
    const { fileName } = await this.photo(id, fileId, req);
    await this.bulkAddService.addOtherPieces(fileName, lang, req.user?.userId);
    res.setHeader('HX-Redirect', '/bulk-add/review');
    res.end();
  }

  /** Fix a cut-out by painting over it. */
  @Get(FIX_PATH)
  @Render('wardrobe/fix_photo')
  async fix(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() req: Request,
  ) {
    const { fileName } = await this.photo(id, fileId, req);
    return {
      garmentId: id,
      fileName,
      cutout: this.fileService.cutoutFileName(fileName),
    };
  }

  @Post(FIX_PATH)
  @HttpCode(204)
  async saveFix(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() req: Request,
  ): Promise<void> {
    // Read first: waiting for the database could lose part of the upload.
    const size = Number(req.headers['content-length']);
    if (!req.is('image/png') || !(size > 0 && size <= LARGEST_MASK)) {
      req.resume();
      throw new BadRequestException('A PNG mask is required');
    }
    const mask = await buffer(req);
    const { fileName } = await this.photo(id, fileId, req);
    await this.fileService.applyDrawnMask(fileName, mask);
  }

  @Post(`${LOOK_PATH}/press`)
  @Render('partials/photo_look')
  async press(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() req: Request,
  ) {
    const { fileName } = await this.photo(id, fileId, req);
    const config = this.settingsService.providerConfig(
      await this.settingsService.get(req.user?.userId),
    );
    if (config && canPress(config.provider)) {
      this.pressService.start(fileName, config);
    }
    return this.view(id, fileId, req, false);
  }

  @Post('settings/photos/tidy')
  async tidyOlder(@Req() req: Request, @Res() res: Response) {
    const older = await this.olderPhotos(req);
    for (const name of older) this.fileService.startTidying(name);
    // Shoes, bags and hats may only be found now.
    for (const garment of await this.ownGarments(req)) {
      if (!suitablePieces(garment.category).some((piece) => !isClothing(piece)))
        continue;
      const photos = this.garmentService
        .buildGallery(garment)
        .filter(({ fileName }) => older.includes(fileName));
      this.garmentService.showSuitablePiece(garment, photos);
    }
    return res.redirect('/settings#photos');
  }

  @Get('settings/photos/older')
  @Render('partials/photo_tidy_older')
  async older(@Req() req: Request) {
    const names = await this.olderPhotos(req);
    return {
      layout: false,
      available: this.fileService.cutsOutPhotos,
      count: names.length,
      running: names.some((name) => this.fileService.isTidying(name)),
      textArgs: { count: names.length },
    };
  }

  private ownGarments(req: Request) {
    return this.garmentService.findOwnedWithPhotos(req.user?.userId);
  }

  private async olderPhotos(req: Request): Promise<string[]> {
    const garments = await this.ownGarments(req);
    const names = garments.flatMap((garment) =>
      this.garmentService.buildGallery(garment).map((file) => file.fileName),
    );
    const older: string[] = [];
    for (const name of names) {
      if (!(await this.fileService.wasTidied(name))) older.push(name);
    }
    return older;
  }

  private photo(id: number, fileId: number, req: Request) {
    return this.garmentService.findPhoto(id, fileId, req.user?.userId);
  }

  private async view(
    id: number,
    fileId: number,
    req: Request,
    waited: boolean,
  ) {
    const { fileName } = await this.photo(id, fileId, req);
    const settings = await this.settingsService.get(req.user?.userId);
    const config = this.settingsService.providerConfig(settings);
    const pressing = this.pressService.isPressing(fileName);
    const tidying = this.fileService.isTidying(fileName);
    const current = await this.fileService.getPhotoStyle(fileName);
    const hasPressed = await this.fileService.hasPressedPhoto(fileName);
    const problem = this.pressService.problem(fileName);
    const worn = await this.fileService.wornPieces(fileName);
    const piece = await this.fileService.getPiece(fileName);
    const cutout = await this.fileService.cutoutState(fileName);
    return {
      layout: false,
      path: `/wardrobe/${id}/photo/${fileId}/look`,
      fileName,
      pressing,
      tidying,
      busy: pressing || tidying,
      changed: waited && !pressing && !tidying,
      styles: PHOTO_STYLES.filter(
        (style) => style !== 'pressed' || hasPressed,
      ).map((id) => ({
        id,
        labelKey: `lang.PHOTO_STYLE_${id.toUpperCase()}`,
        active: id === current,
      })),
      fixPath: `/wardrobe/${id}/photo/${fileId}/fix`,
      cutsOut: this.fileService.cutsOutPhotos,
      worn: worn.length > 0,
      pieces: (worn.length > 1 ? [...worn, 'all'] : worn).map((name) => ({
        id: name,
        labelKey: `lang.PIECE_${name.toUpperCase()}`,
        active: name === piece,
      })),
      hasOthers: worn.length > 1 && !!piece && piece !== 'all',
      sendsWholePhoto: cutout !== 'clean',
      hasPressed,
      aiOn: !!config,
      canPress: !!config && canPress(config.provider),
      serviceArgs: { service: config ? PROVIDERS[config.provider].name : '' },
      problemKey: problem ? `lang.AI_PROBLEM_${problem.toUpperCase()}` : null,
    };
  }
}
