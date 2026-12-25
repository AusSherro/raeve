import {
  Controller,
  Get,
  HttpCode,
  Logger,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Request, type Response } from 'express';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import {
  type RestoreResult,
  WardrobeArchiveService,
} from './wardrobe-archive.service';

@UseGuards(ConditionalAuthGuard)
@Controller('backup')
export class BackupController {
  private readonly logger = new Logger(BackupController.name);

  constructor(private readonly archiveService: WardrobeArchiveService) {}

  @Get('download')
  async download(@Req() req: Request, @Res() res: Response): Promise<void> {
    const zip = await this.archiveService.create(req.user?.userId);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="raeve-backup-${date}.zip"`,
    );
    try {
      await pipeline(zip, res);
    } catch (err) {
      // Cancelling the download is not an error worth reporting.
      if ((err as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE')
        this.logger.error('Backup download failed', err);
    }
  }

  /** Takes the zip itself as the request body. */
  @Post('restore')
  @HttpCode(200)
  async restore(@Req() req: Request): Promise<RestoreResult> {
    // Reading a zip needs random access, so it goes to disk first.
    const directory = await fs.promises.mkdtemp(
      path.join(tmpdir(), 'raeve-restore-'),
    );
    try {
      const zipPath = path.join(directory, 'backup.zip');
      await pipeline(req, fs.createWriteStream(zipPath));
      return await this.archiveService.restore(zipPath, req.user?.userId);
    } finally {
      await fs.promises.rm(directory, { recursive: true, force: true });
    }
  }
}
