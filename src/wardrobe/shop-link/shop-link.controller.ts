import {
  Body,
  Controller,
  HttpCode,
  Logger,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { seconds, Throttle } from '@nestjs/throttler';
import { type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../../auth/conditional-auth.guard';
import {
  ShopLinkError,
  type ShopLinkProblem,
  ShopLinkService,
} from './shop-link.service';

export const SHOP_LINK_MESSAGES: Record<ShopLinkProblem, string> = {
  invalid: 'SHOP_LINK_INVALID',
  private: 'SHOP_LINK_PRIVATE',
  unreachable: 'SHOP_LINK_UNREACHABLE',
  slow: 'SHOP_LINK_SLOW',
  tooLarge: 'SHOP_LINK_TOO_LARGE',
  blocked: 'SHOP_LINK_BLOCKED',
  notFound: 'SHOP_LINK_NOT_FOUND',
  emptyPage: 'SHOP_LINK_EMPTY_PAGE',
  noProduct: 'SHOP_LINK_NO_PRODUCT',
  noPhoto: 'SHOP_LINK_NO_PHOTO',
};

const LIMIT = { default: { limit: 30, ttl: seconds(60) } };
/** One link can have eight photos. */
const PHOTO_LIMIT = { default: { limit: 120, ttl: seconds(60) } };

@UseGuards(ConditionalAuthGuard)
@Controller('shop-link')
export class ShopLinkController {
  private readonly logger = new Logger(ShopLinkController.name);

  constructor(private readonly shopLinkService: ShopLinkService) {}

  /** Details of the garment a shop page sells. Nothing is saved. */
  @Post()
  @Throttle(LIMIT)
  @HttpCode(200)
  async read(
    @Body() body: { link?: unknown },
    @Res() res: Response,
    @I18n() i18n: I18nContext,
  ) {
    return this.answer(res, i18n, async () => {
      const product = await this.shopLinkService.read(asText(body?.link));
      const { shop, currency } = product;
      const message = [
        i18n.t('lang.SHOP_LINK_DONE', { args: { shop } }),
        ...(currency
          ? [i18n.t('lang.SHOP_LINK_CURRENCY', { args: { currency } })]
          : []),
      ].join(' ');
      return res.json({ ...product, message });
    });
  }

  /** A shop's photo, which the browser itself isn't allowed to read. */
  @Post('photo')
  @Throttle(PHOTO_LIMIT)
  @HttpCode(200)
  async photo(
    @Body() body: { link?: unknown },
    @Res() res: Response,
    @I18n() i18n: I18nContext,
  ) {
    return this.answer(res, i18n, async () =>
      res
        .type('image/webp')
        .send(await this.shopLinkService.readPhoto(asText(body?.link))),
    );
  }

  private async answer(
    res: Response,
    i18n: I18nContext,
    work: () => Promise<Response>,
  ): Promise<Response> {
    try {
      return await work();
    } catch (err) {
      if (!(err instanceof ShopLinkError)) throw err;
      this.logger.debug(err.message);
      return res.status(422).json({
        problem: err.problem,
        message: i18n.t(`lang.${SHOP_LINK_MESSAGES[err.problem]}`),
      });
    }
  }
}

const asText = (value: unknown) => (typeof value === 'string' ? value : '');
