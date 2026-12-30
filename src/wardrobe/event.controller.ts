import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import type { Garment } from '../dal/entity/garment.entity';
import { DRESS_FOR, EVENT_KINDS } from './event-kind';
import { kindLabel, toLook } from './event-view';
import { EventService, type PlannedEventInput } from './event.service';
import { GarmentService } from './garment.service';
import { dateString, isDateString, todayAsUtcDate } from './local-date';
import { SuggestionSettingsService } from './suggest/suggestion-settings.service';
import { WeatherService } from './suggest/weather.service';

@UseGuards(ConditionalAuthGuard)
@Controller('events')
export class EventController {
  constructor(
    private readonly eventService: EventService,
    private readonly garmentService: GarmentService,
    private readonly settingsService: SuggestionSettingsService,
    private readonly weatherService: WeatherService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get('new')
  @Render('events/form')
  newForm(@Query('date') date: unknown, @I18n() i18n: I18nContext) {
    return {
      event: null,
      date: isDateString(date) ? date : undefined,
      kinds: this.kinds('wedding', i18n),
    };
  }

  @Post()
  async create(
    @Body() body: PlannedEventInput,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const event = await this.eventService.create(body, this.userId(req));
    return res.redirect(303, `/events/${event.id}`);
  }

  @Get(':id')
  @Render('events/show')
  async show(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const userId = this.userId(req);
    const { plan, history, lastTime } = await this.eventService.compare(
      id,
      userId,
    );
    const { event, options, chosen } = plan;
    const today = dateString(todayAsUtcDate());
    const names = (garments: Garment[]) =>
      garments
        .map(
          ({ name, category }) =>
            name || this.garmentService.resolveCategoryLabel(category, i18n),
        )
        .join(', ');
    return {
      event,
      kind: kindLabel(event.kind, i18n),
      isPast: event.date < today,
      hasCome: event.date <= today,
      weather: await this.forecast(event.date, userId),
      dress: DRESS_FOR[event.kind],
      options: options.map(({ outfit, entry, worn }) => {
        const { lastWorn, repeat, notReady, notOwned } = history.get(
          outfit.id,
        )!;
        return {
          ...toLook(outfit),
          entryId: entry?.id,
          isWorn: worn,
          chosen: chosen.includes(outfit),
          lastWorn,
          repeat: repeat && {
            event: repeat.event.name,
            garments: names(repeat.garments),
          },
          notReady: notReady.length && { garments: names(notReady) },
          notOwned: notOwned.length && { garments: names(notOwned) },
        };
      }),
      lastTime: lastTime.slice(0, 6).map((earlier) => ({
        id: earlier.event.id,
        name: earlier.event.name,
        date: earlier.event.date,
        looks: earlier.chosen.map(toLook),
      })),
    };
  }

  /** Saved outfits to add as options, for the page's sheet. */
  @Get(':id/outfits')
  async choices(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return res.render('partials/event_picker', {
      layout: false,
      eventId: id,
      outfits: await this.eventService.findChoices(id, this.userId(req)),
    });
  }

  @Get(':id/edit')
  @Render('events/form')
  async editForm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const event = await this.eventService.findOne(id, this.userId(req));
    return { event, date: event.date, kinds: this.kinds(event.kind, i18n) };
  }

  @Post(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: PlannedEventInput,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.eventService.update(id, body, this.userId(req));
    return res.redirect(303, `/events/${id}`);
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.eventService.remove(id, this.userId(req));
    res.setHeader('HX-Redirect', '/calendar');
    return res.send();
  }

  @Post(':id/outfits')
  async addOutfits(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { outfitIds?: string | string[] },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ids = [body.outfitIds ?? []].flat().map(Number);
    await this.eventService.addOutfits(
      id,
      ids.filter(Number.isInteger),
      this.userId(req),
    );
    return res.redirect(303, `/events/${id}`);
  }

  @Post(':id/outfits/:outfitId/remove')
  async removeOutfit(
    @Param('id', ParseIntPipe) id: number,
    @Param('outfitId', ParseIntPipe) outfitId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.eventService.removeOutfit(id, outfitId, this.userId(req));
    return res.redirect(303, `/events/${id}`);
  }

  @Post(':id/outfits/:outfitId/pick')
  async pick(
    @Param('id', ParseIntPipe) id: number,
    @Param('outfitId', ParseIntPipe) outfitId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.eventService.pick(id, outfitId, this.userId(req));
    return res.redirect(303, `/events/${id}`);
  }

  @Post(':id/outfits/:outfitId/unpick')
  async unpick(
    @Param('id', ParseIntPipe) id: number,
    @Param('outfitId', ParseIntPipe) outfitId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.eventService.unpick(id, outfitId, this.userId(req));
    return res.redirect(303, `/events/${id}`);
  }

  /** The day's weather at home, once it is near enough to know. */
  private async forecast(date: string, userId?: number) {
    const { latitude, longitude, placeName } =
      await this.settingsService.get(userId);
    if (latitude == null || longitude == null) return undefined;
    if (date < dateString(todayAsUtcDate())) return undefined;
    const { days } = await this.weatherService.daily({ latitude, longitude });
    const weather = days.get(date);
    return weather && { ...weather, place: placeName?.split(',')[0] };
  }

  private kinds(chosen: string, i18n: I18nContext) {
    return EVENT_KINDS.map((kind) => ({
      value: kind,
      label: kindLabel(kind, i18n),
      checked: kind === chosen,
    }));
  }
}
