import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../../auth/conditional-auth.guard';
import type { Garment } from '../../dal/entity/garment.entity';
import { FileService } from '../../file/file-service.abstract';
import { GarmentService } from '../garment.service';
import { timeAgo } from '../time-ago';
import { applyEdits, type Listing, readEdits, writeListing } from './listing';
import { listingPhoto } from './listing-photo';
import { type Condition, CONDITIONS, isCondition, isPileKind } from './pile';
import { PileService } from './pile.service';

/** More at once would be a chore rather than a nudge. */
const MAX_SUGGESTIONS = 8;
const MAX_LISTING_LENGTH = 10_000;

interface ListingBody {
  price?: string;
  condition?: string;
  title?: string;
  text?: string;
  /** Forget the person's wording and write it again. */
  rewrite?: string;
}

/** Clothes to sell or donate, and the listings to sell them with. */
@UseGuards(ConditionalAuthGuard)
@Controller('pile')
export class PileController {
  constructor(
    private readonly pileService: PileService,
    private readonly garmentService: GarmentService,
    private readonly fileService: FileService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get()
  @Render('pile/index')
  async index(@Req() req: Request, @I18n() i18n: I18nContext) {
    const { unworn, earned, ...pile } = await this.pileService.overview(
      this.userId(req),
    );
    return {
      ...pile,
      earned: earned && { total: formatPrice(earned, i18n.lang) },
      unworn: unworn
        .slice(0, MAX_SUGGESTIONS)
        .map(({ garment, lastWornAt, arrivedAt }) => ({
          garment,
          lastWornAt,
          added: { ago: timeAgo(arrivedAt, i18n.lang) },
        })),
      isEmpty:
        !pile.sell.length &&
        !pile.donate.length &&
        !pile.gone.length &&
        !unworn.length,
    };
  }

  @Get(':id')
  @Render('pile/listing')
  async listing(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const garment = await this.pileService.findOne(id, this.userId(req));
    const photos = this.garmentService.buildGallery(garment).map((file) => ({
      clean: `/pile/${id}/photos/${file.id}`,
      taken: `/pile/${id}/photos/${file.id}?as=taken`,
    }));
    return {
      garment,
      listing: this.currentListing(garment, i18n),
      edited: !!garment.listing,
      paid: garment.purchasePrice && {
        price: formatPrice(garment.purchasePrice, i18n.lang),
      },
      photos,
      shareFiles: photos.map(({ clean }) => clean).join(' '),
      conditions: CONDITIONS.map((value) => ({
        value,
        label: this.conditionLabel(value, i18n),
        checked: garment.condition === value,
      })),
    };
  }

  /** Saved while it is being filled in, so the page only needs the new text. */
  @Post(':id/listing')
  async saveListing(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ListingBody,
    @Req() req: Request,
    @Res() res: Response,
    @I18n() i18n: I18nContext,
  ) {
    const garment = await this.pileService.findOne(id, this.userId(req));
    const before = this.write(garment, garment.condition, i18n);
    const condition = isCondition(body.condition) ? body.condition : undefined;
    const price = this.price(body.price) ?? undefined;
    const after = this.write(garment, condition, i18n);
    const edits =
      body.rewrite === 'true'
        ? undefined
        : readEdits(
            { title: this.text(body.title), text: this.text(body.text) },
            before,
            after,
          );
    await this.pileService.saveListing(garment, { price, condition, edits });
    return res.json({ ...applyEdits(after, edits), edited: !!edits });
  }

  @Get(':id/photos/:fileId')
  async photo(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Query('as') as: string | undefined,
    @Query('save') save: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const garment = await this.pileService.findOne(id, this.userId(req));
    const file = this.garmentService
      .buildGallery(garment)
      .find((photo) => photo.id === fileId);
    const photo =
      file &&
      (as === 'taken'
        ? await this.fileService.getOriginal(file.fileName)
        : await this.fileService.getPhotoToSell(file.fileName));
    if (!photo) throw new NotFoundException('Photo not found');
    const picture = await listingPhoto(photo);
    // Checked again each time, because the photo may have been cleaned up since
    res.setHeader('Cache-Control', 'private, no-cache');
    if (save) res.attachment(`${this.fileName(garment)}.jpg`);
    return res.type('jpeg').send(picture);
  }

  @Post(':id')
  async add(
    @Param('id', ParseIntPipe) id: number,
    @Body('kind') kind: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!isPileKind(kind)) throw new BadRequestException('Invalid pile');
    await this.pileService.add(id, kind, this.userId(req));
    return res.redirect(303, kind === 'sell' ? `/pile/${id}` : '/pile');
  }

  @Post(':id/back')
  async takeBack(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.pileService.takeBack(id, this.userId(req));
    return res.redirect(303, `/wardrobe/${id}`);
  }

  @Post(':id/keep')
  async keep(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.pileService.keep(id, this.userId(req));
    return res.redirect(303, '/pile');
  }

  @Post(':id/gone')
  async gone(
    @Param('id', ParseIntPipe) id: number,
    @Body('price') price: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.pileService.markGone(id, this.userId(req), this.price(price));
    return res.redirect(303, '/pile');
  }

  /** Undefined when it wasn't asked for, null when it was left empty. */
  private price(value: unknown): number | null | undefined {
    if (typeof value !== 'string') return undefined;
    if (!value.trim()) return null;
    const price = Number(value);
    if (!Number.isFinite(price) || price < 0) {
      throw new BadRequestException('Invalid price');
    }
    return price;
  }

  private text(value: unknown): string | undefined {
    return typeof value === 'string'
      ? value.slice(0, MAX_LISTING_LENGTH)
      : undefined;
  }

  private currentListing(garment: Garment, i18n: I18nContext): Listing {
    return applyEdits(
      this.write(garment, garment.condition, i18n),
      garment.listing,
    );
  }

  private conditionLabel(condition: string, i18n: I18nContext): string {
    return i18n.t(`lang.PILE_CONDITION_${condition.toUpperCase()}`);
  }

  private write(
    garment: Garment,
    condition: Condition | null | undefined,
    i18n: I18nContext,
  ): Listing {
    const { name, category, brand, size, color, fabric } = garment;
    return writeListing(
      {
        name,
        category: this.garmentService.resolveCategoryLabel(category, i18n),
        brand,
        size,
        // These two say nothing to a buyer
        color:
          color && !['other', 'pattern'].includes(color)
            ? i18n.t(`lang.COLOR_${color.toUpperCase()}`)
            : undefined,
        fabric,
        condition: condition ? this.conditionLabel(condition, i18n) : undefined,
        styles: garment.tags?.style,
      },
      {
        forSale: (title) => i18n.t('lang.PILE_FOR_SALE', { args: { title } }),
        inSize: (text) => i18n.t('lang.PILE_IN_SIZE', { args: { size: text } }),
        size: i18n.t('lang.SIZE'),
        color: i18n.t('lang.COLOR'),
        fabric: i18n.t('lang.FABRIC'),
        condition: i18n.t('lang.PILE_CONDITION'),
      },
    );
  }

  private fileName({ name, category }: Garment): string {
    // Characters that Windows doesn't allow in file names
    return (
      (name ?? category).replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim() || 'photo'
    );
  }
}

function formatPrice(price: number, lang: string): string {
  return price.toLocaleString(lang, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
