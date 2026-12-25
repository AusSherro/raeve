import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { isTimeZone } from './local-date';
import { SettingsService } from './settings.service';

@UseGuards(ConditionalAuthGuard)
@Controller('reminder')
export class ReminderController {
  constructor(private readonly settingsService: SettingsService) {}

  @Post()
  async save(
    @Body() body: { enabled?: string; time?: string; timeZone?: string },
    @Req() req: Request,
    @Res() res: Response,
    @I18n() i18n: I18nContext,
  ) {
    const time = body.time ?? '';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new BadRequestException('Invalid time');
    }
    if (!isTimeZone(body.timeZone)) {
      throw new BadRequestException('Invalid time zone');
    }
    await this.settingsService.save(
      {
        reminderEnabled: body.enabled === 'true',
        reminderTime: time,
        reminderTimeZone: body.timeZone,
        reminderLocale: i18n.lang,
      },
      req.user?.userId,
    );
    return res.redirect(303, '/calendar');
  }
}
