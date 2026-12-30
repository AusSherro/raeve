import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../../auth/conditional-auth.guard';
import { GarmentService } from '../garment.service';
import { GarmentLookService } from './garment-look.service';
import { DEFAULT_LOCAL_URL, PROVIDER_IDS, PROVIDERS } from './look-provider';
import { SuggestionSettingsService } from './suggestion-settings.service';
import { TasteService } from './taste.service';
import { WeatherService } from './weather.service';

/** Why a town couldn't be saved. */
const PLACE_PROBLEMS = ['missing', 'busy', 'offline'] as const;

@UseGuards(ConditionalAuthGuard)
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settingsService: SuggestionSettingsService,
    private readonly lookService: GarmentLookService,
    private readonly weatherService: WeatherService,
    private readonly garmentService: GarmentService,
    private readonly tasteService: TasteService,
  ) {}

  @Get()
  @Render('settings/index')
  async index(
    @Req() req: Request,
    @Query('place') place?: string,
    @Query('town') town?: string,
  ) {
    const settings = await this.settingsService.get(this.userId(req));
    const { placeName, latitude, longitude } = settings;
    const placeProblem = PLACE_PROBLEMS.find((problem) => problem === place);
    const forecast =
      latitude != null && longitude != null
        ? await this.weatherService.today({ latitude, longitude })
        : null;
    return {
      ...(await this.readingView(req)),
      ratedCount: await this.tasteService.count(this.userId(req)),
      aiEnabled: settings.aiEnabled,
      placeName,
      townName: placeName?.split(',')[0],
      placeProblem,
      // After a failed search, keep what was typed so it can be corrected.
      town: placeProblem && typeof town === 'string' ? town : placeName,
      weather: forecast?.weather,
      weatherProblem: forecast?.problem,
      localUrl: settings.localUrl ?? DEFAULT_LOCAL_URL,
      // Keys stay on the server: the page only learns whether one is saved.
      providers: PROVIDER_IDS.map((id) => ({
        ...PROVIDERS[id],
        selected: id === settings.provider,
        model: this.settingsService.modelFor(settings, id),
        hasKey: Boolean(settings.apiKeys?.[id]),
      })),
    };
  }

  @Post('ai')
  async saveAi(
    @Body() body: Record<string, string | undefined>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const provider = body.provider ?? '';
    const userId = this.userId(req);
    await this.settingsService.saveAi(userId, {
      aiEnabled: body.aiEnabled === 'true',
      provider,
      model: body[`model-${provider}`],
      apiKey: body[`apiKey-${provider}`],
      forgetKey: body[`forgetKey-${provider}`] === 'true',
      localUrl: body.localUrl,
    });
    if (body.aiEnabled !== 'true') this.lookService.stopReading(userId);
    return res.redirect('/settings#ai');
  }

  @Post('place')
  async savePlace(
    @Body() body: { place?: string; latitude?: string; longitude?: string },
    @Req() req: Request,
    @Res() res: Response,
    @I18n() i18n: I18nContext,
  ) {
    const userId = this.userId(req);
    if (body.latitude && body.longitude) {
      await this.settingsService.savePlace(userId, {
        name: i18n.t('lang.WEATHER_MY_LOCATION'),
        latitude: this.degrees(body.latitude, 90),
        longitude: this.degrees(body.longitude, 180),
      });
      return res.redirect('/settings');
    }

    const name = body.place?.trim().slice(0, 200);
    const { placeName } = await this.settingsService.get(userId);
    // Saving an unchanged town must not look up its full display name.
    if (name && name === placeName) return res.redirect('/settings');
    if (!name) {
      await this.settingsService.savePlace(userId, null);
      return res.redirect('/settings');
    }
    try {
      const place = await this.weatherService.findPlace(name, i18n.lang);
      if (!place) return res.redirect(this.placeProblemUrl('missing', name));
      await this.settingsService.savePlace(userId, place);
      return res.redirect('/settings');
    } catch (err) {
      const problem = this.weatherService.explain('Town search', err);
      return res.redirect(this.placeProblemUrl(problem, name));
    }
  }

  @Post('ai/read')
  async readPhotos(@Req() req: Request, @Res() res: Response) {
    const userId = this.userId(req);
    const config = this.settingsService.providerConfig(
      await this.settingsService.get(userId),
    );
    if (config) {
      const garments = await this.garmentService.findAll(userId);
      this.lookService.startReading(
        userId,
        await this.lookService.findUnread(garments),
        config,
      );
    }
    return res.redirect('/settings#ai');
  }

  /** Polled by the settings page while photos are being read. */
  @Get('ai/progress')
  async progress(@Req() req: Request, @Res() res: Response) {
    return res.render('partials/photo_reading', {
      layout: false,
      ...(await this.readingView(req)),
    });
  }

  private placeProblemUrl(
    problem: (typeof PLACE_PROBLEMS)[number],
    town: string,
  ): string {
    const query = new URLSearchParams({ place: problem, town });
    return `/settings?${query}`;
  }

  private async readingView(req: Request) {
    const userId = this.userId(req);
    const settings = await this.settingsService.get(userId);
    if (!this.settingsService.providerConfig(settings)) return { ready: false };
    const garments = (await this.garmentService.findAll(userId)).filter(
      (garment) => garment.photo,
    );
    const unread = (await this.lookService.findUnread(garments)).length;
    const progress = this.lookService.progress(userId);
    const failed = progress?.running ? 0 : (progress?.failed ?? 0);
    return {
      ready: true,
      isLocal: settings.provider === 'local',
      photoCount: garments.length,
      readCount: garments.length - unread,
      unread,
      running: progress?.running ?? false,
      failed,
      textArgs: {
        read: garments.length - unread,
        total: garments.length,
        count: unread,
        service: PROVIDERS[settings.provider].name,
      },
      failedArgs: { count: failed },
      problemKey: progress?.problem
        ? `lang.AI_PROBLEM_${progress.problem.toUpperCase()}`
        : null,
    };
  }

  private degrees(value: string, limit: number): number {
    const degrees = Number(value);
    if (!Number.isFinite(degrees) || Math.abs(degrees) > limit) {
      throw new BadRequestException('Invalid location');
    }
    return degrees;
  }

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }
}
