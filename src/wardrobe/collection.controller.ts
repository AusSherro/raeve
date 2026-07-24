import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { CollectionService } from './collection.service';
import { OutfitService } from './outfit.service';

@UseGuards(ConditionalAuthGuard)
@Controller('collections')
export class CollectionController {
  constructor(
    @Inject()
    private readonly collectionService: CollectionService,
    @Inject()
    private readonly outfitService: OutfitService,
  ) {}

  private userId(req: Request): number | undefined {
    return req.user?.userId;
  }

  @Get()
  @Render('collections/index')
  async index(@Req() req: Request) {
    const collections = await this.collectionService.findAll(this.userId(req));
    return { collections };
  }

  @Get('new')
  @Render('collections/form')
  async newForm(@Req() req: Request) {
    const outfits = await this.outfitService.findAll(this.userId(req));
    return { collection: null, outfits };
  }

  @Post()
  async create(
    @Body()
    body: {
      name: string;
      description?: string;
      outfitIds?: string | string[];
    },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const outfitIds = body.outfitIds
      ? (Array.isArray(body.outfitIds) ? body.outfitIds : [body.outfitIds])
          .filter(Boolean)
          .map(Number)
      : [];
    const collection = await this.collectionService.create(
      { name: body.name, description: body.description, outfitIds },
      this.userId(req),
    );
    return res.redirect(`/collections/${collection.id}`);
  }

  @Get(':id')
  @Render('collections/show')
  async show(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    const collection = await this.collectionService.findOne(
      id,
      this.userId(req),
    );
    return { collection };
  }

  @Get(':id/edit')
  @Render('collections/form')
  async editForm(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    const [collection, outfits] = await Promise.all([
      this.collectionService.findOne(id, this.userId(req)),
      this.outfitService.findAll(this.userId(req)),
    ]);
    const selectedOutfitIds = collection.outfits.getItems().map((o) => o.id);
    return { collection, outfits, selectedOutfitIds };
  }

  @Post(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      name?: string;
      description?: string;
      outfitIds?: string | string[];
    },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const outfitIds = body.outfitIds
      ? (Array.isArray(body.outfitIds) ? body.outfitIds : [body.outfitIds])
          .filter(Boolean)
          .map(Number)
      : [];
    await this.collectionService.update(
      id,
      { name: body.name, description: body.description, outfitIds },
      this.userId(req),
    );
    return res.redirect(`/collections/${id}`);
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.collectionService.remove(id, this.userId(req));
    res.setHeader('HX-Redirect', '/collections');
    return res.send();
  }
}
