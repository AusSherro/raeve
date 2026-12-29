import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
import type { PackingItem } from '../dal/entity/packing-item.entity';
import type { PackingList } from '../dal/entity/packing-list.entity';
import { GarmentCategory } from './garment-category.enum';
import { GarmentStatus } from './garment-status.enum';
import { GarmentService } from './garment.service';
import { type PackingListInput, PackingService } from './packing.service';

type Ids = string | string[] | undefined;

@UseGuards(ConditionalAuthGuard)
@Controller('packing')
export class PackingController {
  constructor(
    private readonly packingService: PackingService,
    private readonly garmentService: GarmentService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get()
  @Render('packing/index')
  async index(@Req() req: Request) {
    const lists = await this.packingService.findAll(this.userId(req));
    return {
      lists: lists.map((list) => ({
        id: list.id,
        name: list.name,
        startDate: list.startDate,
        endDate: list.endDate,
        ...this.progress(list),
        photos: photosOf(list.items.getItems()),
      })),
    };
  }

  @Get('new')
  @Render('packing/form')
  newForm() {
    return { list: null };
  }

  @Post()
  async create(
    @Body() body: PackingListInput,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const list = await this.packingService.create(body, this.userId(req));
    return res.redirect(303, `/packing/${list.id}`);
  }

  @Get(':id')
  @Render('packing/show')
  async show(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @I18n() i18n: I18nContext,
  ) {
    const userId = this.userId(req);
    const list = await this.packingService.findOne(id, userId);
    const choices = await this.packingService.findChoices(list, userId);
    return {
      ...this.checklist(list, i18n),
      ...choices,
      garmentGroups: this.groupByCategory(
        choices.garments,
        (garment) => garment.category,
        i18n,
      ),
    };
  }

  @Get(':id/edit')
  @Render('packing/form')
  async editForm(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return { list: await this.packingService.findOne(id, this.userId(req)) };
  }

  @Post(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: PackingListInput,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.packingService.update(id, body, this.userId(req));
    return res.redirect(303, `/packing/${id}`);
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.packingService.remove(id, this.userId(req));
    res.setHeader('HX-Redirect', '/packing');
    return res.send();
  }

  @Post(':id/items')
  async addItems(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      garmentIds?: Ids;
      outfitIds?: Ids;
      collectionIds?: Ids;
      label?: string;
    },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.packingService.addItems(
      id,
      {
        garmentIds: this.toIds(body.garmentIds),
        outfitIds: this.toIds(body.outfitIds),
        collectionIds: this.toIds(body.collectionIds),
        label: body.label,
      },
      this.userId(req),
    );
    return res.redirect(303, `/packing/${id}`);
  }

  @Post(':id/items/:itemId/packed')
  async setPacked(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() body: { packed?: string },
    @Req() req: Request,
    @Res() res: Response,
    @I18n() i18n: I18nContext,
  ) {
    const list = await this.packingService.setPacked(
      id,
      itemId,
      body.packed === 'true',
      this.userId(req),
    );
    if (!req.headers['hx-request']) {
      return res.redirect(303, `/packing/${id}`);
    }
    const item = list.items.getItems().find(({ id }) => id === itemId)!;
    return res.render('partials/packing_row_update', {
      layout: false,
      list,
      row: this.toRow(item, i18n),
      ...this.progress(list),
      justPacked: item.packed ? item.id : undefined,
    });
  }

  @Post(':id/items/:itemId/delete')
  async removeItem(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.packingService.removeItem(id, itemId, this.userId(req));
    return res.redirect(303, `/packing/${id}`);
  }

  @Post(':id/unpack')
  async unpack(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.packingService.unpack(id, this.userId(req));
    return res.redirect(303, `/packing/${id}`);
  }

  private toIds(raw: Ids): number[] {
    return [raw ?? []].flat().map(Number).filter(Number.isInteger);
  }

  private progress(list: PackingList) {
    const items = list.items.getItems();
    const packed = items.filter((item) => item.packed);
    const packedCount = packed.length;
    return {
      inCase: photosOf(packed),
      packedCount,
      itemCount: items.length,
      allPacked: items.length > 0 && packedCount === items.length,
    };
  }

  /** View model for the checklist: garments by category, then other things. */
  private checklist(list: PackingList, i18n: I18nContext) {
    const items = list.items.getItems();
    const garments = items.filter((item) => item.garment);
    const extras = items.filter((item) => !item.garment);
    const groups = this.groupByCategory(
      garments,
      (item) => item.garment!.category,
      i18n,
    ).map((group) => ({
      label: group.label,
      extras: false,
      items: group.items.map((item) => this.toRow(item, i18n)),
    }));
    if (extras.length) {
      groups.push({
        label: i18n.t('lang.PACKING_EXTRAS'),
        extras: true,
        items: extras.map((item) => this.toRow(item, i18n)),
      });
    }
    return { list, groups, ...this.progress(list) };
  }

  private toRow(item: PackingItem, i18n: I18nContext) {
    const { garment } = item;
    return {
      id: item.id,
      listId: item.list.id,
      packed: item.packed,
      garmentId: garment?.id,
      category: garment?.category,
      name: garment
        ? garment.name ||
          this.garmentService.resolveCategoryLabel(garment.category, i18n)
        : item.label,
      photo: garment?.photo?.fileName,
      // Worth a warning while it still has to be found and packed.
      status:
        garment && !item.packed && garment.status !== GarmentStatus.AVAILABLE
          ? garment.status
          : undefined,
    };
  }

  private groupByCategory<T>(
    items: T[],
    categoryOf: (item: T) => string,
    i18n: I18nContext,
  ): { label: string; items: T[] }[] {
    const order = Object.values(GarmentCategory) as string[];
    const rank = (category: string) => {
      const index = order.indexOf(category);
      return index < 0 ? order.length : index;
    };
    const groups = new Map<string, T[]>();
    for (const item of items) {
      const key = categoryOf(item).trim().toLowerCase();
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([, grouped]) => ({
        // Spelled as the person typed it, not as the lower-case grouping key
        label: this.garmentService.resolveCategoryLabel(
          categoryOf(grouped[0]),
          i18n,
        ),
        items: grouped,
      }));
  }
}

function photosOf(items: PackingItem[]) {
  return items.flatMap(({ id, garment }) =>
    garment?.photo ? [{ id, photo: garment.photo.fileName }] : [],
  );
}
