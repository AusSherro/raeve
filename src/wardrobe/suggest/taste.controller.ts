import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ConditionalAuthGuard } from '../../auth/conditional-auth.guard';
import { OutfitSuggestionService } from './outfit-suggestion.service';
import { ratingView } from './rating-view';
import { TasteService } from './taste.service';

const MAX_PIECES = 50;
/** What each button sends. "none" takes a rating back. */
const LIKED: Record<string, boolean | undefined> = {
  up: true,
  down: false,
  none: undefined,
};

@UseGuards(ConditionalAuthGuard)
@Controller('taste')
export class TasteController {
  constructor(
    private readonly suggestionService: OutfitSuggestionService,
    private readonly tasteService: TasteService,
  ) {}

  @Post('rate')
  async rate(
    @Body() body: { garments?: string; rating?: string; place?: string },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { garments, rating, place } = body;
    const ids =
      typeof garments === 'string' ? garments.split(',').map(Number) : [];
    if (
      !ids.length ||
      ids.length > MAX_PIECES ||
      !ids.every((id) => Number.isInteger(id) && id > 0) ||
      typeof rating !== 'string' ||
      !Object.hasOwn(LIKED, rating) ||
      typeof place !== 'string' ||
      !/^[\w-]{1,20}$/.test(place)
    ) {
      throw new BadRequestException('Invalid rating');
    }
    const liked = LIKED[rating];
    await this.suggestionService.rate(req.user?.userId, ids, liked);
    return res.render('partials/outfit_rating', {
      layout: false,
      ...ratingView(ids, liked, place),
    });
  }

  @Post('forget')
  async forget(@Req() req: Request, @Res() res: Response) {
    await this.tasteService.forget(req.user?.userId);
    return res.redirect('/settings#taste');
  }
}
