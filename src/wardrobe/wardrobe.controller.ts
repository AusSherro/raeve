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
  Query,
  Render,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { AutomaticCopyService } from '../backup/automatic-copy.service';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { GarmentCategory } from './garment-category.enum';
import { GarmentColor } from './garment-color.enum';
import { GarmentStatus, GARMENT_STATUSES } from './garment-status.enum';
import { byWearingOrder, hangKind } from './garment-presentation';
import { garmentCare } from './garment-care';
import { GarmentService } from './garment.service';
import { isDateString } from './local-date';
import { OutfitService } from './outfit.service';
import {
  costCurve,
  LAST_WORN,
  lastWornGroup,
  layOutRail,
  measureWears,
} from './insights-view';
import { YearInsightsService } from './year-insights.service';
import { TAG_CATEGORIES } from './garment-tags';
import type { GarmentTags } from './garment-tags';
import type { SearchGarmentDto } from './dto/search-garment.dto';
import type { CreateGarmentDto } from './dto/create-garment.dto';
import {
  MultipartFields,
  type MultipartField,
  MultipartFiles,
  type MultipartFileStream,
  MultipartInterceptor,
} from '@proventuslabs/nestjs-multipart-form';
import { firstValueFrom, Observable, toArray } from 'rxjs';

/** Up to this many garments hang large, with an empty hanger after them. */
const FEW_GARMENTS = 7;
/** Beyond this many, the wardrobe opens as one rail per category. */
const MOST_ON_ONE_GRID = 11;

const onFloor = (category: string) => Number(hangKind(category) === 'floor');

@UseGuards(ConditionalAuthGuard)
@Controller('wardrobe')
export class WardrobeController {
  constructor(
    @Inject()
    private readonly garmentService: GarmentService,
    private readonly outfitService: OutfitService,
    private readonly yearInsightsService: YearInsightsService,
    private readonly automaticCopyService: AutomaticCopyService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  /**
   * Parse tags from form body.  The form sends hidden inputs named
   * `tags[style]`, `tags[season]`, etc.  NestJS parses these into a
   * nested object `{ style: 'val' | ['v1','v2'], … }`.
   */
  private parseTags(
    raw?: Record<string, string | string[]>,
  ): GarmentTags | undefined {
    if (!raw) return undefined;
    const tags: GarmentTags = {};
    let hasAny = false;
    for (const cat of TAG_CATEGORIES) {
      const v = raw[cat];
      if (!v) continue;
      const arr = (Array.isArray(v) ? v : [v]).filter(Boolean);
      if (arr.length) {
        tags[cat] = arr;
        hasAny = true;
      }
    }
    return hasAny ? tags : undefined;
  }

  private createDtoFromMultipart(fields: MultipartField[]): CreateGarmentDto {
    const { values, rawTags } = this.collectMultipartFields(fields);

    if (!values.category) {
      throw new BadRequestException('Category is required');
    }

    const purchasePrice = this.optionalPrice(values.purchasePrice);
    return {
      name: values.name || undefined,
      category: values.category,
      brand: values.brand || undefined,
      color: (values.color as GarmentColor) || undefined,
      size: values.size || undefined,
      fabric: values.fabric || undefined,
      notes: values.notes || undefined,
      purchasePrice,
      purchasedAt: this.optionalDate(values.purchasedAt),
      status: (values.status as GarmentStatus) || undefined,
      wishlist: values.wishlist === 'true',
      shared: values.shared === 'true',
      tags: this.parseTags(rawTags),
    };
  }

  private collectMultipartFields(fields: MultipartField[]): {
    values: Record<string, string>;
    rawTags: Record<string, string[]>;
  } {
    const values: Record<string, string> = {};
    const rawTags: Record<string, string[]> = {};

    for (const field of fields) {
      const tagMatch = /^tags\[([^\]]+)\]$/.exec(field.name);
      if (tagMatch) {
        const category = tagMatch[1];
        rawTags[category] ??= [];
        rawTags[category].push(field.value);
      } else {
        values[field.name] = field.value;
      }
    }
    return { values, rawTags };
  }

  private optionalPrice(value?: string): number | undefined {
    if (!value) return undefined;
    const price = Number.parseFloat(value);
    return Number.isNaN(price) ? undefined : price;
  }

  private optionalDate(value?: string): string | undefined {
    return isDateString(value) ? value : undefined;
  }

  @Get()
  @Render('wardrobe/index')
  async index(
    @Req() req: Request,
    @Query() query: SearchGarmentDto,
    @I18n() i18n: I18nContext,
  ) {
    const [garments, filters, otherCount] = await Promise.all([
      this.garmentService.findAll(this.userId(req), query),
      this.garmentService.findAvailableFilters(this.userId(req)),
      this.garmentService.countOtherList(this.userId(req), query),
    ]);
    const availableCategories = byWearingOrder(filters.categories).map(
      (value) => ({
        value,
        label: this.garmentService.resolveCategoryLabel(value, i18n),
      }),
    );
    const filtered = this.isFiltered(query);
    const plain = !filtered && (query.sort ?? 'newest') === 'newest';
    return {
      garments,
      // A handful hangs larger; a full wardrobe gets one rail per category.
      hasClothes: filtered || garments.length > 0,
      few: garments.length <= FEW_GARMENTS,
      rails:
        plain && garments.length > MOST_ON_ONE_GRID
          ? availableCategories
              .map((category) => ({
                ...category,
                garments: garments.filter((g) => g.category === category.value),
              }))
              .filter((rail) => rail.garments.length)
              // Shoes stand at the bottom of a wardrobe.
              .sort((a, b) => onFloor(a.value) - onFloor(b.value))
          : undefined,
      otherCount,
      availableCategories,
      colors: Object.values(GarmentColor),
      statuses: GARMENT_STATUSES,
      tagCategories: TAG_CATEGORIES,
      availableSizes: filters.sizes,
      availableTags: filters.tags,
      search: query,
      returnTo: req.originalUrl,
      roundHref: `/wardrobe/round${new URL(req.originalUrl, 'http://raeve').search}`,
      activeFilters: this.activeFilters(query, i18n),
      filtered,
    };
  }

  /** The same clothes as the list it was opened from, on a round rail. */
  @Get('round')
  @Render('wardrobe/round')
  async round(@Req() req: Request, @Query() query: SearchGarmentDto) {
    const { search } = new URL(req.originalUrl, 'http://raeve');
    return {
      garments: await this.garmentService.findAll(this.userId(req), query),
      canStyle: !this.garmentService.isWishlist(query),
      backHref: `/wardrobe${search}`,
      tube: Array.from({ length: 36 }, (_, i) => i),
    };
  }

  /** True when an empty result means "nothing matches", not "nothing here". */
  private isFiltered(query: SearchGarmentDto): boolean {
    const { keyword, category, color, size, tag, status, sort } = query;
    return (
      [keyword, category, color, size, tag, status].some(Boolean) ||
      sort === 'never_worn'
    );
  }

  /**
   * Active filters, each with a link that removes it and keeps the rest.
   * The category isn't one of them: the row of categories already shows it.
   */
  private activeFilters(query: SearchGarmentDto, i18n: I18nContext) {
    const keys = ['color', 'size', 'tag', 'status'] as const;
    return keys.flatMap((key) => {
      const value = query[key];
      if (typeof value !== 'string' || !value) return [];
      const rest = Object.entries(query).filter(
        (entry): entry is [string, string] =>
          entry[0] !== key && typeof entry[1] === 'string' && entry[1] !== '',
      );
      let label: string = value;
      if (key === 'color') {
        label = i18n.t(`lang.COLOR_${value.toUpperCase()}`);
      } else if (key === 'status') {
        label = i18n.t(`lang.STATUS_${value.toUpperCase()}`);
      }
      return [{ label, href: `/wardrobe?${new URLSearchParams(rest)}` }];
    });
  }

  @Get('tags')
  @Render('wardrobe/tags')
  async tagsPage(@Req() req: Request) {
    const tagSuggestions = await this.garmentService.getTagSuggestions(
      this.userId(req),
    );
    return {
      tagSuggestions,
      tagCategories: TAG_CATEGORIES,
    };
  }

  @Post('tags')
  async saveTags(
    @Body() body: { tags?: Record<string, string | string[]> },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const tags = this.parseTags(body.tags) ?? {};
    await this.garmentService.saveTagConfig(this.userId(req), tags);
    return res.redirect('/wardrobe/tags');
  }

  @Get('stats')
  @Render('wardrobe/stats')
  async stats(@Req() req: Request, @I18n() i18n: I18nContext) {
    const [stats, year] = await Promise.all([
      this.garmentService.getStatistics(this.userId(req)),
      this.yearInsightsService.getPastYear(this.userId(req), i18n.lang),
    ]);
    const rail = layOutRail(year.garments, [
      { key: (garment) => garment.category },
      { key: (garment) => garment.color },
      {
        key: (garment) => lastWornGroup(garment.lastWornAt),
        order: LAST_WORN,
      },
    ]);
    const [byCategory, byColor, byLastWorn] = rail.groups;
    return {
      ...stats,
      year,
      tapes: measureWears(stats.mostWorn, year.garments),
      waiting: [
        ...year.garments.filter((garment) => !garment.lastWornAt),
        ...year.unworn.filter((garment) => garment.lastWornAt),
      ],
      rail: {
        ...rail,
        byCategory: byCategory.map((group) => ({
          ...group,
          label: this.garmentService.resolveCategoryLabel(group.key, i18n),
        })),
        byColor,
        byLastWorn,
      },
      costPerWearItems: stats.costPerWearItems.slice(0, 4).map((item) => ({
        ...item,
        curve: costCurve(item.purchasePrice, item.wearCount),
      })),
    };
  }

  @Get('export')
  async exportData(@Req() req: Request, @Res() res: Response) {
    const data = await this.garmentService.exportData(this.userId(req));
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="raeve-export-${new Date().toISOString().slice(0, 10)}.json"`,
    );
    return res.json(data);
  }

  @Get('data')
  @Render('wardrobe/data')
  async dataPage() {
    return { latestCopy: await this.automaticCopyService.latestDailyCopy() };
  }

  @Post('import')
  async importData(
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = await this.garmentService.importData(body, this.userId(req));
    return res.json(result);
  }

  @Get('new')
  @Render('wardrobe/form')
  async newForm(
    @Req() req: Request,
    @I18n() i18n: I18nContext,
    @Query() query: Record<string, unknown> = {},
  ) {
    const text = (value: unknown) =>
      typeof value === 'string' && value ? value : undefined;
    const shopLink = text(query.shopLink);
    return {
      ...(await this.newFormViewModel(req, i18n)),
      garment: null,
      isOwner: true,
      values: {
        wishlist: query.wishlist === 'true',
        shopLink,
        name: text(query.name),
        category: text(query.category),
        color: text(query.color),
      },
      readShopLink: !!shopLink,
    };
  }

  /** Shared view-model (categories, colours, statuses, tags) for the garment form. */
  private async newFormViewModel(
    req: Request,
    i18n: I18nContext,
    currentTags?: GarmentTags,
  ) {
    const [filters, tagSuggestions] = await Promise.all([
      this.garmentService.findAvailableFilters(this.userId(req)),
      this.garmentService.getTagSuggestions(this.userId(req), currentTags),
    ]);
    const enumValues = Object.values(GarmentCategory) as string[];
    const customCategories = filters.categories.filter(
      (c) => !enumValues.includes(c),
    );
    const categories = [...enumValues, ...customCategories].map((value) => ({
      value,
      label: this.garmentService.resolveCategoryLabel(value, i18n),
    }));
    return {
      categories,
      colors: Object.values(GarmentColor),
      statuses: GARMENT_STATUSES,
      tagSuggestions,
      tagCategories: TAG_CATEGORIES,
    };
  }

  @Post()
  @UseInterceptors(MultipartInterceptor())
  async create(
    @MultipartFields() fields$: Observable<MultipartField>,
    @MultipartFiles() files$: Observable<MultipartFileStream>,
    @Req() req: Request,
    @Res() res: Response,
    @I18n() i18n: I18nContext,
  ) {
    const parsedPromise = firstValueFrom(fields$.pipe(toArray())).then(
      (fields) => ({
        dto: this.createDtoFromMultipart(fields),
        confirmDuplicate: this.multipartFlag(fields, 'confirmDuplicate'),
        shopLink: fields.find(({ name }) => name === 'shopLink')?.value,
      }),
    );
    const result = await this.garmentService.createFromMultipartWithDedup(
      parsedPromise,
      files$,
      this.userId(req),
    );

    if (result.duplicate) {
      return res.render('wardrobe/form', {
        ...(await this.newFormViewModel(req, i18n, result.dto.tags)),
        garment: null,
        isOwner: true,
        values: { ...result.dto, shopLink: (await parsedPromise).shopLink },
        duplicateName: result.duplicate.name ?? result.duplicate.category,
      });
    }
    return res.redirect(`/wardrobe/${result.garment!.id}`);
  }

  /**
   * Asked by the add form before it sends anything, because a page that comes
   * back with a warning has lost the chosen photos.
   */
  @Post('duplicate')
  @HttpCode(200)
  async checkDuplicate(@Body() body: CreateGarmentDto, @Req() req: Request) {
    const text = (value: unknown) =>
      typeof value === 'string' ? value : undefined;
    const duplicate = await this.garmentService.findDuplicate(
      {
        name: text(body.name),
        category: text(body.category) ?? '',
        brand: text(body.brand),
        color: text(body.color) as GarmentColor,
        size: text(body.size),
      },
      this.userId(req),
    );
    return { name: duplicate ? (duplicate.name ?? duplicate.category) : null };
  }

  private multipartFlag(fields: MultipartField[], name: string): boolean {
    return fields.some(
      (field) => field.name === name && field.value === 'true',
    );
  }

  @Post('bulk')
  @HttpCode(200)
  async bulk(
    @Body()
    body: {
      ids?: string | string[];
      action?: string;
      value?: string;
      tagCategory?: string;
      tagValue?: string;
      returnTo?: string;
    },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ids = this.normalizeIds(body.ids);
    await this.garmentService.bulkAction(
      ids,
      body.action ?? '',
      this.userId(req),
      {
        value: body.value,
        tagCategory: body.tagCategory,
        tagValue: body.tagValue,
      },
    );
    res.setHeader('HX-Redirect', this.safeReturnTo(body.returnTo));
    return res.send();
  }

  private normalizeIds(raw?: string | string[]): number[] {
    if (raw == null) return [];
    const arr = Array.isArray(raw) ? raw : [raw];
    return arr
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isInteger(value));
  }

  /** Only allow redirects back into the wardrobe or its pile to avoid open-redirects. */
  private safeReturnTo(returnTo?: string): string {
    return returnTo && /^\/(wardrobe|pile)(?![\w-])/.test(returnTo)
      ? returnTo
      : '/wardrobe';
  }

  @Get(':id')
  @Render('wardrobe/show')
  async show(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const garment = await this.garmentService.findOne(id, this.userId(req));
    const { count: wearCount, lastWornAt } =
      await this.garmentService.getWearInfo(id);
    const today = await this.garmentService.wearToday([id], this.userId(req));
    const costPerWear =
      garment.purchasePrice && wearCount > 0
        ? garment.purchasePrice / wearCount
        : null;
    const outfits = await this.outfitService.findUsing(id, this.userId(req));
    const gallery = this.garmentService.buildGallery(garment).map((file) => ({
      id: file.id,
      fileName: file.fileName,
      isCover: file.id === garment.photo?.id,
    }));
    return {
      garment,
      isOwner: garment.owner?.id === this.userId(req),
      ownerId: garment.owner?.id,
      gallery,
      careTips: garmentCare(garment),
      wearCount,
      tape: wearTape(wearCount),
      outfits,
      // Nothing new is built around clothes on their way out
      showOutfits: !garment.wishlist && (outfits.length > 0 || !garment.pile),
      canStyle:
        !garment.wishlist &&
        !garment.pile &&
        !garment.goneAt &&
        garment.status === GarmentStatus.AVAILABLE,
      lastWornAt,
      wornToday: today.garmentIds.has(id),
      costPerWear,
      categoryLabel: this.garmentService.resolveCategoryLabel(
        garment.category,
        i18n,
      ),
    };
  }

  @Get(':id/edit')
  @Render('wardrobe/form')
  async editForm(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const garment = await this.garmentService.findOne(id, this.userId(req));
    const viewModel = await this.newFormViewModel(req, i18n, garment.tags);
    return {
      ...viewModel,
      garment,
      isOwner: garment.owner?.id === this.userId(req),
      values: garment,
    };
  }

  @Post(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      name?: string;
      category?: string;
      brand?: string;
      color?: GarmentColor;
      size?: string;
      fabric?: string;
      notes?: string;
      purchasePrice?: string;
      purchasedAt?: string;
      status?: GarmentStatus;
      wishlist?: string;
      shared?: string | string[];
      tags?: Record<string, string | string[]>;
    },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.garmentService.update(
      id,
      {
        name: body.name || undefined,
        category: body.category,
        brand: body.brand || undefined,
        color: body.color || undefined,
        size: body.size || undefined,
        fabric: body.fabric || undefined,
        notes: body.notes || undefined,
        purchasePrice: this.optionalPrice(body.purchasePrice),
        ...(body.purchasedAt === undefined
          ? {}
          : { purchasedAt: this.optionalDate(body.purchasedAt) }),
        status: body.status || undefined,
        wishlist: body.wishlist === 'true',
        // The form sends a hidden "false" before the checkbox, so a form
        // without the field leaves sharing as it was
        shared:
          body.shared === undefined
            ? undefined
            : [body.shared].flat().includes('true'),
        tags: this.parseTags(body.tags),
      },
      this.userId(req),
    );
    return res.redirect(`/wardrobe/${id}`);
  }

  @Post(':id/photo')
  @UseInterceptors(MultipartInterceptor())
  async uploadPhoto(
    @Param('id', ParseIntPipe) id: number,
    @MultipartFiles() files$: Observable<MultipartFileStream>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.garmentService.addPhotos(id, files$, this.userId(req));
    res.setHeader('HX-Redirect', `/wardrobe/${id}`);
    return res.send();
  }

  @Post(':id/photo/:fileId/cover')
  async setCoverPhoto(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.garmentService.setCoverPhoto(id, fileId, this.userId(req));
    res.setHeader('HX-Redirect', `/wardrobe/${id}`);
    return res.send();
  }

  @Delete(':id/photo/:fileId')
  @HttpCode(200)
  async removePhoto(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.garmentService.deletePhoto(id, fileId, this.userId(req));
    res.setHeader('HX-Redirect', `/wardrobe/${id}`);
    return res.send();
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.garmentService.remove(id, this.userId(req));
    res.setHeader('HX-Redirect', '/wardrobe');
    return res.send();
  }

  @Post(':id/bought')
  async markBought(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { purchasePrice?: string; purchasedAt?: string },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.garmentService.markBought(
      id,
      {
        price: body.purchasePrice ? Number(body.purchasePrice) : undefined,
        date: body.purchasedAt,
      },
      this.userId(req),
    );
    return res.redirect(303, `/wardrobe/${id}`);
  }

  @Post(':id/wear')
  async logWear(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
    @Body('from') from?: string,
  ) {
    await this.garmentService.logWear(id, this.userId(req));
    return res.redirect(
      from === 'insights' ? '/wardrobe/stats' : `/wardrobe/${id}`,
    );
  }

  @Post(':id/wear/undo')
  async undoWear(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.garmentService.undoWear(id, this.userId(req));
    return res.redirect(303, `/wardrobe/${id}`);
  }
}

const TAPE_MARKS = 10;

/** A tape measure with ten numbered marks, always a little longer than needed. */
function wearTape(count: number) {
  const step = Math.floor(count / TAPE_MARKS) + 1;
  return {
    length: step * TAPE_MARKS,
    marks: Array.from({ length: TAPE_MARKS }, (_, i) => (i + 1) * step),
  };
}
