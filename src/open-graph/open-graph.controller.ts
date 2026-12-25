import {
  Controller,
  Get,
  Header,
  Query,
  Render,
  Req,
  Res,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import { OpenGraphService } from './open-graph.service';

@Controller('share')
export class OpenGraphController {
  constructor(private readonly openGraphService: OpenGraphService) {}

  @Get()
  @Render('share')
  share(
    @Query('shareableId') shareableId: string,
    @Query('type') type: string,
    @Req() req: Request,
  ) {
    return this.openGraphService.getShareableTagValues(shareableId, type, req);
  }

  @Get('card')
  @Header('Cache-Control', 'public, max-age=86400')
  async card(
    @Query('shareableId') shareableId: string,
    @Query('type') type: string,
    @Res() res: Response,
  ) {
    const image = await this.openGraphService.getShareCard(shareableId, type);
    // Outfits come as a JPEG, single items as a PNG
    res.type(image[0] === 0xff ? 'jpeg' : 'png').send(image);
  }
}
