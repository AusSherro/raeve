import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Get,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { NotificationService } from '../notification/notification.service';
import { CalendarService } from './calendar.service';
import { addEventsToCalendar, toEventCard } from './event-view';
import { EventService } from './event.service';
import { dateString, isDateString, todayAsUtcDate } from './local-date';
import { SettingsService } from './settings.service';

@UseGuards(ConditionalAuthGuard)
@Controller('calendar')
export class CalendarController {
  constructor(
    @Inject()
    private readonly calendarService: CalendarService,
    private readonly eventService: EventService,
    private readonly settingsService: SettingsService,
    private readonly notificationService: NotificationService,
    private readonly configService: ConfigService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get()
  @Render('calendar/index')
  async index(
    @Query('week') weekParam: string | undefined,
    @Query('calMonth') calMonthParam: string | undefined,
    @Query('plannedTo') plannedTo: string | undefined,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const [viewModel, settings, plans] = await Promise.all([
      this.calendarService.buildIndexViewModel(
        weekParam,
        calMonthParam,
        this.userId(req),
        i18n,
      ),
      this.settingsService.find(this.userId(req)),
      this.eventService.findAll(this.userId(req)),
    ]);
    const today = dateString(todayAsUtcDate());
    const events = plans.map(toEventCard);
    return {
      ...viewModel,
      ...addEventsToCalendar(viewModel.days, viewModel.calendarWeeks, events),
      comingUp: events.filter(({ date }) => date >= today),
      pastEvents: events.filter(({ date }) => date < today).reverse(),
      // Shown once, after saving a planned week
      plannedTo: isDateString(plannedTo) ? plannedTo : undefined,
      reminder: {
        available:
          this.notificationService.isEnabled() &&
          this.configService.get<boolean>('PWA_ENABLED'),
        enabled: settings?.reminderEnabled ?? false,
        time: settings?.reminderTime ?? '07:30',
      },
    };
  }

  /** Saved outfits to put on one day, for the calendar's picker. */
  @Get('pick')
  async pick(
    @Query('date') date: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!isDateString(date)) throw new BadRequestException('Invalid date');
    return res.render('partials/day_picker', {
      layout: false,
      date,
      outfits: await this.calendarService.findOutfitsForUser(this.userId(req)),
    });
  }

  @Post()
  async create(
    @Body()
    body: { date: string; outfitId: string; notes?: string; week?: string },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.calendarService.create(
      {
        date: new Date(body.date),
        outfitId: Number(body.outfitId),
        notes: body.notes,
      },
      this.userId(req),
    );
    // The outfit's own page stays put; the calendar's sheet shows the new entry
    if (req.headers['hx-request'] && !req.headers['hx-boosted']) {
      return res.status(204).send();
    }
    return res.redirect(`/calendar?week=${body.week ?? body.date}`);
  }

  @Post(':id/delete')
  @HttpCode(200)
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { week?: string },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.calendarService.remove(id, this.userId(req));
    res.setHeader('HX-Redirect', `/calendar?week=${body.week ?? ''}`);
    return res.send();
  }

  /** Answers with the week the outfit was moved to. */
  @Post(':id/move')
  async move(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { date?: string },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!isDateString(body.date)) {
      throw new BadRequestException('Invalid date');
    }
    await this.calendarService.move(id, new Date(body.date), this.userId(req));
    return res.redirect(303, `/calendar?week=${body.date}`);
  }

  @Post(':id/worn')
  async toggleWorn(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { week?: string },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const entry = await this.calendarService.toggleWorn(id, this.userId(req));
    const week = body.week ?? '';

    if (req.headers['hx-request']) {
      return res.render('partials/calendar_worn_button', {
        layout: false,
        entryId: id,
        week,
        isWorn: !!entry.wornAt,
      });
    }

    // Non-HTMX fallback: full redirect
    return res.redirect(303, `/calendar?week=${week}`);
  }
}
