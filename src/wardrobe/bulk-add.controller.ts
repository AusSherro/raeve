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
  UseInterceptors,
} from '@nestjs/common';
import {
  MultipartFields,
  type MultipartField,
  MultipartFiles,
  type MultipartFileStream,
  MultipartInterceptor,
} from '@proventuslabs/nestjs-multipart-form';
import { type Request, type Response } from 'express';
import { I18n, I18nContext, I18nLang } from 'nestjs-i18n';
import { firstValueFrom, Observable, toArray } from 'rxjs';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import {
  BulkAddService,
  REVIEW_PAGE_SIZE,
  type ReviewRow,
} from './bulk-add.service';
import type { Garment } from '../dal/entity/garment.entity';
import { GarmentCategory } from './garment-category.enum';
import { GarmentColor } from './garment-color.enum';
import { GarmentService } from './garment.service';

type ReviewBody = {
  items?: Record<string, Record<string, string | undefined>>;
};

@UseGuards(ConditionalAuthGuard)
@Controller('bulk-add')
export class BulkAddController {
  constructor(
    private readonly bulkAddService: BulkAddService,
    private readonly garmentService: GarmentService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get()
  @Render('bulk-add/index')
  async index(@Req() req: Request, @I18n() i18n: I18nContext) {
    const [categories, remaining] = await Promise.all([
      this.categories(req, i18n),
      this.bulkAddService.countUnreviewed(this.userId(req)),
    ]);
    return { categories, remaining };
  }

  /** Called once per photo, so one bad photo never costs the rest of a batch. */
  @Post('photo')
  @UseInterceptors(MultipartInterceptor())
  async addPhoto(
    @MultipartFields() fields$: Observable<MultipartField>,
    @MultipartFiles() files$: Observable<MultipartFileStream>,
    @Req() req: Request,
    @I18nLang() lang: string,
  ) {
    const category$ = firstValueFrom(fields$.pipe(toArray())).then(
      (fields) => fields.find((field) => field.name === 'category')?.value,
    );
    const garment = await this.bulkAddService.addFromPhoto(
      category$,
      files$,
      lang,
      this.userId(req),
    );
    return { id: garment.id, color: garment.color ?? null };
  }

  @Get('review')
  @Render('bulk-add/review')
  async review(@Req() req: Request, @I18n() i18n: I18nContext) {
    const userId = this.userId(req);
    const [garments, remaining, categories] = await Promise.all([
      this.bulkAddService.findUnreviewed(userId),
      this.bulkAddService.countUnreviewed(userId),
      this.categories(req, i18n),
    ]);
    return {
      rows: garments.map((garment) => ({
        id: garment.id,
        name: garment.name,
        // The first guess gives way to a better one, so it isn't shown.
        color: this.bulkAddService.isReading(garment.id)
          ? undefined
          : garment.color,
        photo: garment.photo?.fileName,
        // "other" is the placeholder a photo is saved with, not a choice.
        category: this.chosenCategory(garment),
        reading: this.bulkAddService.isReading(garment.id),
      })),
      remaining,
      categories,
      colors: Object.values(GarmentColor),
    };
  }

  /**
   * Suggestions that have arrived since the review page was opened. `ids` is
   * a comma separated list; garments still being looked at are left out.
   */
  @Get('suggestions')
  async suggestions(@Query('ids') ids: string, @Req() req: Request) {
    const wanted = String(ids ?? '')
      .split(',')
      .filter((id) => /^\d{1,9}$/.test(id))
      .slice(0, REVIEW_PAGE_SIZE)
      .map(Number);
    const ready = wanted.filter((id) => !this.bulkAddService.isReading(id));
    const garments = await this.bulkAddService.findUnreviewedByIds(
      ready,
      this.userId(req),
    );
    return {
      ready,
      details: garments.map((garment) => ({
        id: garment.id,
        name: garment.name ?? '',
        category: this.chosenCategory(garment),
        color: garment.color ?? '',
      })),
    };
  }

  /** "other" is the placeholder a photo is saved with, not a choice. */
  private chosenCategory({ category }: Garment): string {
    return category === (GarmentCategory.OTHER as string) ? '' : category;
  }

  @Post('review')
  async saveReview(
    @Body() body: ReviewBody,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const userId = this.userId(req);
    await this.bulkAddService.saveReview(this.parseRows(body), userId);
    const remaining = await this.bulkAddService.countUnreviewed(userId);
    return res.redirect(remaining ? '/bulk-add/review' : '/wardrobe');
  }

  /**
   * Rows arrive as `items[g12][name]`.  The `g` prefix keeps the body parser
   * from reading garment ids as array positions and losing them.
   */
  private parseRows(body: ReviewBody): ReviewRow[] {
    return Object.entries(body.items ?? {})
      .filter(([key]) => /^g\d+$/.test(key))
      .map(([key, row]) => ({
        id: Number(key.slice(1)),
        name: row.name,
        category: row.category,
        color: row.color,
        remove: row.remove === 'true',
      }));
  }

  private async categories(req: Request, i18n: I18nContext) {
    const { categories } = await this.garmentService.findAvailableFilters(
      this.userId(req),
    );
    return [...new Set([...Object.values(GarmentCategory), ...categories])].map(
      (value) => ({
        value,
        label: this.garmentService.resolveCategoryLabel(value, i18n),
      }),
    );
  }
}
