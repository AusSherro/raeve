import {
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
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { EventService } from './event.service';
import { dateString, isDateString, todayAsUtcDate } from './local-date';
import type { DressLevel } from './suggest/outfit-engine';
import { DRESS_LEVELS } from './suggest/shuffle-view';
import { buildWeekPlanView } from './suggest/week-plan-view';
import { PLAN_DAYS, WeekPlanService } from './suggest/week-plan.service';

const MAX_PIECES = 50;

@UseGuards(ConditionalAuthGuard)
@Controller('calendar/plan')
export class WeekPlanController {
  constructor(
    private readonly weekPlanService: WeekPlanService,
    private readonly eventService: EventService,
  ) {}

  @Get()
  @Render('calendar/plan')
  async show(
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const today = dateString(todayAsUtcDate());
    // There is no point in planning days that are over.
    const from =
      isDateString(query.from) && query.from > today ? query.from : today;
    const choices = {
      outfits: garmentsByDay(query.day),
      seen: garmentsByDay(query.seen),
      dress: dressByDay(query.dress),
      swap: isDateString(query.swap) ? query.swap : undefined,
    };
    const [plan, events] = await Promise.all([
      this.weekPlanService.plan(req.user?.userId, from, choices),
      this.eventService.findAll(req.user?.userId),
    ]);
    return buildWeekPlanView(
      plan,
      {
        from,
        today,
        choices,
        events: events.map(({ event }) => event),
        // Without outfits this is a first visit, not a form with no ticks.
        ticked: choices.outfits.size ? texts(query.save) : undefined,
        missed: query.missed === '1',
      },
      i18n,
    );
  }

  @Post()
  async save(
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const today = dateString(todayAsUtcDate());
    const ticked = texts(body.save);
    const outfits = new Map(
      [...garmentsByDay(body.day)]
        .filter(([date]) => ticked.includes(date) && date >= today)
        .slice(0, PLAN_DAYS),
    );
    const { saved, missed } = await this.weekPlanService.save(
      req.user?.userId,
      outfits,
    );
    const from = isDateString(body.from) ? body.from : today;
    if (missed) return res.redirect(`/calendar/plan?from=${from}&missed=1`);
    return res.redirect(
      saved.length
        ? `/calendar?week=${saved[0]}&plannedTo=${saved[saved.length - 1]}`
        : `/calendar?week=${from}`,
    );
  }
}

/** A field that repeats arrives as a string or a list of them. */
function texts(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).filter(
    (item): item is string => typeof item === 'string',
  );
}

/** Read fields written as "2026-12-28:value". */
function byDay(value: unknown): [string, string][] {
  return texts(value)
    .map((text): [string, string] => [text.slice(0, 10), text.slice(11)])
    .filter(([date]) => isDateString(date));
}

function garmentsByDay(value: unknown): Map<string, number[]> {
  return new Map(
    byDay(value).map(([date, ids]) => [
      date,
      ids
        .split(',')
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0)
        .slice(0, MAX_PIECES),
    ]),
  );
}

function dressByDay(value: unknown): Map<string, DressLevel> {
  return new Map(
    byDay(value).flatMap(([date, text]) => {
      const level = DRESS_LEVELS.find((one) => one === text);
      return level ? [[date, level] as const] : [];
    }),
  );
}
