import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { seconds, Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../../auth/conditional-auth.guard';
import { GarmentCategory } from '../garment-category.enum';
import { GarmentColor } from '../garment-color.enum';
import { SHOP_LINK_MESSAGES } from '../shop-link/shop-link.controller';
import { ShopLinkError } from '../shop-link/shop-link.service';
import type { Slot } from '../suggest/garment-look';
import { type CheckRequest, ShopCheckService } from './shop-check.service';

const CATEGORIES = Object.values(GarmentCategory).filter(
  (category) => category !== GarmentCategory.OTHER,
);
const SLOT_CATEGORY: Partial<Record<Slot, GarmentCategory>> = {
  top: GarmentCategory.TOPS,
  bottom: GarmentCategory.BOTTOMS,
  dress: GarmentCategory.DRESSES,
  outerwear: GarmentCategory.OUTERWEAR,
  footwear: GarmentCategory.FOOTWEAR,
};
const MAX_TEXT = 200;
const MAX_LINK = 4000;

/** "Should I buy it?" Nothing on these pages is saved. */
@UseGuards(ConditionalAuthGuard)
@Controller('shop-check')
export class ShopCheckController {
  constructor(private readonly shopCheckService: ShopCheckService) {}

  /** The answer takes a while, so the page asks for it once it's open. */
  @Get()
  @Render('shop-check/index')
  index(@Query() query: Record<string, unknown>) {
    const request = readRequest(query);
    return { ...choices(request), checking: isComplete(request) };
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: seconds(60) } })
  @Render('partials/shop_check_result')
  async check(
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const request = readRequest(body);
    if (!isComplete(request)) return choices(request);
    try {
      const { matches, verdict, ...result } = await this.shopCheckService.check(
        req.user?.userId,
        request,
      );
      const { name, category, color } = result.find;
      return {
        ...choices({ ...request, name, category, color }),
        ...result,
        verdict: verdict && i18n.t(`lang.CHECK_${verdict.toUpperCase()}`),
        needs:
          result.missing &&
          i18n.t(`lang.CHECK_NEEDS_${result.missing.toUpperCase()}`),
        matches: matches.map(({ slot, matching, total }) => ({
          category: SLOT_CATEGORY[slot],
          matching,
          total,
          count: i18n.t('lang.CHECK_COUNT', {
            args: { count: matching, total },
          }),
        })),
        wishLink: wishLink(request, result.find),
      };
    } catch (err) {
      if (!(err instanceof ShopLinkError)) throw err;
      return {
        ...choices(request),
        problem: i18n.t(`lang.${SHOP_LINK_MESSAGES[err.problem]}`),
      };
    }
  }

  /** A shop's photo as shown in a check. */
  @Get('photo/:id')
  async photo(@Param('id') id: string, @Res() res: Response) {
    const photo = await this.shopCheckService.photo(id);
    if (!photo) throw new NotFoundException('Photo not found');
    return res
      .type('image/webp')
      .setHeader('Cache-Control', 'private, max-age=3600')
      .send(photo);
  }
}

const choices = (request: CheckRequest) => ({
  request,
  categories: CATEGORIES,
  colors: Object.values(GarmentColor),
});

const isComplete = ({ garmentId, link, category }: CheckRequest) =>
  !!(garmentId || link || category);

function readRequest(input: Record<string, unknown> = {}): CheckRequest {
  const text = (name: string, length = MAX_TEXT) => {
    const value = input[name];
    if (typeof value !== 'string') return undefined;
    return value.trim().slice(0, length) || undefined;
  };
  const garmentId = Number(text('garment'));
  return {
    garmentId:
      Number.isSafeInteger(garmentId) && garmentId > 0 ? garmentId : undefined,
    link: text('link', MAX_LINK),
    name: text('name'),
    category: CATEGORIES.find((category) => category === text('category')),
    color: Object.values(GarmentColor).find((color) => color === text('color')),
  };
}

/**
 * The add form, set to the wishlist. It reads the shop's page itself, so only
 * what the shop got wrong or left out is passed along.
 */
function wishLink(
  request: CheckRequest,
  found: Pick<CheckRequest, 'name' | 'category' | 'color'>,
): string | undefined {
  if (request.garmentId) return undefined;
  const { link, name, category, color } = request;
  const fields = {
    wishlist: 'true',
    shopLink: link,
    name,
    category: category ?? found.category,
    color: color ?? found.color,
  };
  const known = Object.entries(fields).filter(
    (entry): entry is [string, string] => !!entry[1],
  );
  return `/wardrobe/new?${new URLSearchParams(known)}`;
}
