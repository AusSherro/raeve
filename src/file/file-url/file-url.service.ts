import { Injectable } from '@nestjs/common';
import { Request } from 'express';

@Injectable()
export class FileUrlService {
  getWatermarkedFileUrl(shareableId: string, req: Request): string {
    return `${req.protocol}://${req.get('host')}/file/watermark/${shareableId}`;
  }
}
