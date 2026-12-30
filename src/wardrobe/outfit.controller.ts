import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { OutfitService } from './outfit.service';
import { GarmentService } from './garment.service';
import { CalendarService } from './calendar.service';
import { EventService } from './event.service';
import { OutfitSuggestionService } from './suggest/outfit-suggestion.service';
import { dateString, todayAsUtcDate } from './local-date';
import { buildShuffleView, DRESS_LEVELS } from './suggest/shuffle-view';

/** Only link back into the app: "returnTo" may hold a javascript: or other URL. */
function localPath(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value)
    ? value
    : fallback;
}

@UseGuards(ConditionalAuthGuard)
@Controller('outfits')
export class OutfitController {
  constructor(
    @Inject()
    private readonly outfitService: OutfitService,
    @Inject()
    private readonly garmentService: GarmentService,
    @Inject()
    private readonly calendarService: CalendarService,
    @Inject()
    private readonly suggestionService: OutfitSuggestionService,
    private readonly eventService: EventService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get()
  @Render('outfits/index')
  async index(@Req() req: Request) {
    const outfits = await this.outfitService.findAll(this.userId(req));
    return { outfits };
  }

  @Get('new')
  @Render('outfits/form')
  async newForm(@Req() req: Request, @I18n() i18n: I18nContext) {
    const garments = await this.garmentService.findAll(this.userId(req));
    // Carried over from a suggestion, to change by hand
    const wanted = this.idList(req.query['pieces']);
    const event = await this.findEvent(req);
    return {
      outfit: null,
      event,
      scheduleDate: (req.query['scheduleDate'] as string) || null,
      returnTo: event
        ? `/events/${event.id}`
        : localPath(req.query['returnTo'], '/outfits'),
      trays: this.outfitService.buildTrays(garments, i18n),
      picked: garments.filter(({ id }) => wanted.includes(id)),
    };
  }

  @Post()
  async create(
    @Body()
    body: {
      name?: string;
      notes?: string;
      scheduleDate?: string;
      category?: string | string[];
      garmentId?: string | string[];
      returnTo?: string;
      returnToWeek?: string;
      eventId?: string;
    },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const slots = this.outfitService.parseSlotsFromBody(
      body.category,
      body.garmentId,
    );

    // A new outfit needs something in it; the form says so before sending.
    if (!slots.some((slot) => slot.garmentId)) {
      throw new BadRequestException('Pick at least one garment');
    }
    const eventId = Number(body.eventId) || undefined;
    if (eventId) await this.eventService.findOne(eventId, this.userId(req));
    const outfit = await this.outfitService.create(
      { name: body.name, notes: body.notes, slots },
      this.userId(req),
    );
    if (body.scheduleDate) {
      await this.calendarService.create(
        { date: new Date(body.scheduleDate), outfitId: outfit.id },
        this.userId(req),
      );
    }
    if (eventId) {
      await this.eventService.addOutfits(
        eventId,
        [outfit.id],
        this.userId(req),
      );
      return res.redirect(303, `/events/${eventId}`);
    }
    if (body.returnTo === '/calendar') {
      const week = body.returnToWeek ?? body.scheduleDate;
      return res.redirect(week ? `/calendar?week=${week}` : '/calendar');
    }
    return res.redirect(`/outfits/${outfit.id}`);
  }

  @Get('shuffle')
  @Render('outfits/shuffle')
  async shuffle(@Req() req: Request, @I18n() i18n: I18nContext) {
    const { query } = req;
    const dress = DRESS_LEVELS.find((level) => level === query.dress);
    const keep = this.idList(query.keep);
    const event = await this.findEvent(req);
    const suggestion = await this.suggestionService.suggest(this.userId(req), {
      dress,
      keep,
      avoid: this.idList(query.avoid),
      // A day that is over can only be dressed for as if it were today.
      date:
        event && event.date > dateString(todayAsUtcDate())
          ? event.date
          : undefined,
    });
    return buildShuffleView(suggestion, { dress, keep, event }, i18n);
  }

  /** The event an outfit is being made for, from "?event=3". */
  private async findEvent(req: Request) {
    const id = Number(req.query['event']);
    if (!Number.isInteger(id) || id <= 0) return undefined;
    const { name, date } = await this.eventService.findOne(
      id,
      this.userId(req),
    );
    return { id, name, date };
  }

  /** Parse "3,17" from a query string. */
  private idList(value: unknown): number[] {
    return typeof value === 'string'
      ? value.split(',').map(Number).filter(Number.isInteger).slice(0, 50)
      : [];
  }

  @Get(':id')
  @Render('outfits/show')
  async show(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    const userId = this.userId(req);
    const outfit = await this.outfitService.findOne(id, userId);
    const garmentIds = outfit.garments.getItems().map((g) => g.id);
    const wear = await this.garmentService.wearToday(garmentIds, userId);
    return {
      outfit,
      wornToday:
        garmentIds.length > 0 &&
        garmentIds.every((garmentId) => wear.garmentIds.has(garmentId)),
      canUndoWear: wear.outfitIds.has(id),
    };
  }

  @Get(':id/edit')
  @Render('outfits/form')
  async editForm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const [outfit, owned] = await Promise.all([
      this.outfitService.findOne(id, this.userId(req)),
      this.garmentService.findAll(this.userId(req)),
    ]);
    // Keep pieces since moved to the wishlist, or saving would drop them.
    const ownedIds = new Set(owned.map((g) => g.id));
    const garments = [
      ...owned,
      ...outfit.garments.getItems().filter((g) => !ownedIds.has(g.id)),
    ];
    const returnTo = localPath(req.query['returnTo'], `/outfits/${id}`);
    const returnToWeek = (req.query['returnToWeek'] as string) || null;
    return {
      outfit,
      returnTo,
      returnToWeek,
      trays: this.outfitService.buildTrays(garments, i18n),
      picked: this.outfitService.pickedPieces(outfit),
    };
  }

  @Post(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      name?: string;
      notes?: string;
      scheduleDate?: string;
      category?: string | string[];
      garmentId?: string | string[];
      returnTo?: string;
      returnToWeek?: string;
    },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const slots = this.outfitService.parseSlotsFromBody(
      body.category,
      body.garmentId,
    );

    await this.outfitService.update(
      id,
      { name: body.name, notes: body.notes, slots },
      this.userId(req),
    );
    if (body.scheduleDate) {
      await this.calendarService.create(
        { date: new Date(body.scheduleDate), outfitId: id },
        this.userId(req),
      );
    }
    if (body.returnTo === '/calendar') {
      const week = body.returnToWeek ?? body.scheduleDate;
      return res.redirect(week ? `/calendar?week=${week}` : '/calendar');
    }
    return res.redirect(`/outfits/${id}`);
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.outfitService.remove(id, this.userId(req));
    res.setHeader('HX-Redirect', '/outfits');
    return res.send();
  }

  @Post(':id/wear')
  async logWear(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.outfitService.logWear(id, this.userId(req));
    return res.redirect(`/outfits/${id}`);
  }

  @Post(':id/wear/undo')
  async undoWear(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.outfitService.undoWear(id, this.userId(req));
    return res.redirect(303, `/outfits/${id}`);
  }
}
