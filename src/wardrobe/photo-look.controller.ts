import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { FileService, PHOTO_STYLES } from '../file/file-service.abstract';
import { GarmentService } from './garment.service';
import { PROVIDERS } from './suggest/look-provider';
import { canPress } from './suggest/photo-press';
import { PhotoPressService } from './suggest/photo-press.service';
import { SuggestionSettingsService } from './suggest/suggestion-settings.service';

const LOOK_PATH = 'wardrobe/:id/photo/:fileId/look';

/** Chooses which version of a photo is shown, and tidies older photos. */
@UseGuards(ConditionalAuthGuard)
@Controller()
export class PhotoLookController {
  constructor(
    private readonly garmentService: GarmentService,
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
    for (const name of await this.olderPhotos(req)) {
      this.fileService.startTidying(name);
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

  private async olderPhotos(req: Request): Promise<string[]> {
    const garments = await this.garmentService.findOwnedWithPhotos(
      req.user?.userId,
    );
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
      hasPressed,
      aiOn: !!config,
      canPress: !!config && canPress(config.provider),
      serviceArgs: { service: config ? PROVIDERS[config.provider].name : '' },
      problemKey: problem ? `lang.AI_PROBLEM_${problem.toUpperCase()}` : null,
    };
  }
}
