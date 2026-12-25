import {
  Body,
  Controller,
  Get,
  Post,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { GarmentCategory } from './garment-category.enum';
import { GarmentService } from './garment.service';
import { MAX_WEARS_BEFORE_WASH, parseLaundryRules } from './laundry';
import { LaundryService } from './laundry.service';

@UseGuards(ConditionalAuthGuard)
@Controller('laundry')
export class LaundryController {
  constructor(
    private readonly laundryService: LaundryService,
    private readonly garmentService: GarmentService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get()
  @Render('laundry/index')
  async index(@Req() req: Request, @I18n() i18n: I18nContext) {
    const userId = this.userId(req);
    const [garments, rules, filters] = await Promise.all([
      this.laundryService.findInLaundry(userId),
      this.laundryService.getRules(userId),
      this.garmentService.findAvailableFilters(userId),
    ]);
    const categories = [
      ...new Set([
        ...(Object.values(GarmentCategory) as string[]),
        ...filters.categories.map((c) => c.trim().toLowerCase()),
        ...Object.keys(rules),
      ]),
    ];
    return {
      garments,
      maxWears: MAX_WEARS_BEFORE_WASH,
      rules: categories.map((value) => ({
        value,
        label: this.garmentService.resolveCategoryLabel(value, i18n),
        wears: rules[value],
      })),
    };
  }

  @Post('rules')
  async saveRules(
    @Body() body: { category?: string | string[]; wears?: string | string[] },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const categories = [body.category ?? []].flat();
    const wears = [body.wears ?? []].flat();
    const rules = parseLaundryRules(
      Object.fromEntries(categories.map((c, i) => [String(c), wears[i]])),
    );
    await this.laundryService.saveRules(rules, this.userId(req));
    return res.redirect(303, '/laundry');
  }

  @Post('clean')
  async markAllClean(@Req() req: Request, @Res() res: Response) {
    await this.laundryService.markAllClean(this.userId(req));
    return res.redirect(303, '/laundry');
  }
}
