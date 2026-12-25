import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { join } from 'path';
import sharp from 'sharp';
import { File } from 'src/dal/entity/file.entity';
import Stream, { Readable, type Duplex } from 'stream';
import { pipeline } from 'stream/promises';
import { FileServiceInterface } from './file-service.interface';
import { EmptyError, Observable, Subject, mergeMap } from 'rxjs';
import { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';

type BgJob = {
  key: string;
  inputFn: () => Promise<Buffer>;
  resolve: (result: Readable) => void;
  reject: (err: unknown) => void;
};

/**
 * Names this app gives stored images: a single path segment with an image
 * extension. DATA_PATH also holds the database and logs, and file names reach
 * the storage layer straight from public URLs, so anything else is refused.
 */
const STORED_IMAGE_NAME = /^[\w-][\w.-]*\.(?:webp|png|jpe?g|gif|avif)$/i;

@Injectable()
export abstract class FileService
  implements FileServiceInterface, OnModuleInit, OnModuleDestroy
{
  public logger = new Logger(FileService.name);

  private bgQueue$ = new Subject<BgJob>();
  private bgPendingJobs = new Map<string, { reject: (err: unknown) => void }>();
  private removeBackgroundFn: typeof import('@imgly/background-removal-node').removeBackground;

  constructor(readonly configService: ConfigService) {}

  async onModuleInit() {
    if (this.configService.get<boolean>('SERVER_BG_REMOVAL_ENABLED', true)) {
      try {
        const mod = await import('@imgly/background-removal-node');
        this.removeBackgroundFn = mod.removeBackground;
      } catch (err) {
        this.logger.warn(
          'Failed to load @imgly/background-removal-node — server-side background removal disabled.',
          err,
        );
        return;
      }

      const concurrency = this.configService.get<number>(
        'SERVER_BG_REMOVAL_CONCURRENCY',
        2,
      );

      this.bgQueue$
        .pipe(
          mergeMap(async ({ inputFn, resolve, reject }) => {
            try {
              const input = await inputFn();
              const { format } = await sharp(input).metadata();
              const mimeType = `image/${format}`;
              const inputBlob = new Blob([new Uint8Array(input)], {
                type: mimeType,
              });
              const model = this.configService.get<string>(
                'SERVER_BG_REMOVAL_MODEL',
                'small',
              ) as 'small' | 'medium' | 'large';
              const blob = await this.removeBackgroundFn(inputBlob, {
                model,
                output: {
                  format: mimeType as 'image/png' | 'image/jpeg' | 'image/webp',
                },
              });
              const webpStream = Readable.fromWeb(
                blob.stream() as Parameters<typeof Readable.fromWeb>[0],
              );
              resolve(webpStream);
            } catch (err) {
              reject(err);
            }
          }, concurrency),
        )
        .subscribe();
    }
  }

  onModuleDestroy() {
    const pending = this.bgPendingJobs.size;
    if (pending > 0) {
      this.logger.warn(
        `Module destroying with ${pending} background removal job(s) still pending. Rejecting all.`,
      );
      for (const { reject } of this.bgPendingJobs.values()) {
        reject(new Error('Service shutting down'));
      }
      this.bgPendingJobs.clear();
    } else {
      this.logger.log('Module destroying. No pending background removal jobs.');
    }
    this.bgQueue$.complete();
  }

  protected async processBackground(
    key: string,
    inputFn: () => Promise<Buffer>,
    thumbName: string,
  ): Promise<void> {
    if (!this.removeBackgroundFn) {
      this.logger.warn(
        'Background removal unavailable — skipping server-side processing.',
      );
      return;
    }
    if (this.bgPendingJobs.has(key)) {
      this.logger.log(
        `Background removal already in progress for ${key}, skipping duplicate.`,
      );
      return;
    }
    try {
      const outputStream = await new Promise<Readable>((resolve, reject) => {
        this.bgPendingJobs.set(key, { reject });
        this.logger.log(
          `Background removal job queued. Queue depth: ${this.bgPendingJobs.size}`,
        );
        this.bgQueue$.next({ key, inputFn, resolve, reject });
      });
      await this.store(key, outputStream);
      // Any existing thumbnail was made from the original photo; drop it so the
      // next request rebuilds it from the cut-out.
      await this.delete(thumbName).catch((err) => this.logger.warn(err));
      this.bgPendingJobs.delete(key);
      this.logger.log(
        `Background removal job completed. Queue depth: ${this.bgPendingJobs.size}`,
      );
    } catch (err) {
      this.bgPendingJobs.delete(key);
      this.logger.log(
        `Background removal job failed. Queue depth: ${this.bgPendingJobs.size}`,
      );
      throw err;
    }
  }

  public nobgFileName(fileName: string): string {
    const extIndex = fileName.lastIndexOf('.');
    return extIndex === -1
      ? `${fileName}-nobg`
      : `${fileName.slice(0, extIndex)}-nobg${fileName.slice(extIndex)}`;
  }

  public thumbFileName(fileName: string): string {
    const extIndex = fileName.lastIndexOf('.');
    return extIndex === -1
      ? `${fileName}-thumb`
      : `${fileName.slice(0, extIndex)}-thumb${fileName.slice(extIndex)}`;
  }

  async getOrCreateThumbnail(fileName: string): Promise<Readable | null> {
    const thumbName = this.thumbFileName(fileName);

    const existing = await this.get(thumbName).catch(() => undefined);
    if (existing) return existing;

    // Prefer the nobg variant as thumbnail source so grid cards show clean images
    const nobgName = this.nobgFileName(fileName);
    const source =
      (await this.get(nobgName).catch(() => undefined)) ??
      (await this.get(fileName).catch(() => undefined));
    if (!source) return null;

    const transformer = sharp()
      .resize(640, 640, { fit: sharp.fit.inside })
      .webp({ quality: 75 });

    try {
      await this.storeTransformed(source, transformer, thumbName);
    } catch (err) {
      this.logger.warn(`Failed to create thumbnail for ${fileName}`, err);
      return null;
    }

    return (await this.get(thumbName).catch(() => undefined)) ?? null;
  }

  async getOrCreateNobgVariant(
    fileName: string,
    mode: 'lazy' | 'eager',
  ): Promise<Readable | null> {
    const nobgName = this.nobgFileName(fileName);

    const existing = await this.get(nobgName).catch(() => undefined);
    if (existing) {
      return existing;
    }

    if (!this.configService.get<boolean>('SERVER_BG_REMOVAL_ENABLED', true)) {
      // Client-side happy path didn't run (or is disabled) and server fallback is off — redirect to original.
      return null;
    }

    const inputFn = async () => {
      const original = await this.get(fileName);
      if (!original) throw new Error(`File not found: ${fileName}`);
      const chunks: Buffer<ArrayBufferLike>[] = [];
      for await (const chunk of original) {
        chunks.push(Buffer.from(chunk as Uint8Array));
      }
      return Buffer.concat(chunks);
    };

    if (mode === 'eager') {
      try {
        await this.processBackground(
          nobgName,
          inputFn,
          this.thumbFileName(fileName),
        );
      } catch (err) {
        // Fall back to the original photo rather than a broken image.
        this.logger.error(
          `Failed to generate nobg variant for ${fileName}`,
          err,
        );
        return null;
      }
      return (await this.get(nobgName).catch(() => undefined)) ?? null;
    }

    // lazy: kick off async, caller will 302
    this.processBackground(
      nobgName,
      inputFn,
      this.thumbFileName(fileName),
    ).catch((err) =>
      this.logger.error(`Failed to generate nobg variant for ${fileName}`, err),
    );

    return null;
  }

  abstract storeImageFromFileUpload(
    upload$: Observable<MultipartFileStream>,
    userId?: number,
    fileName?: string,
  ): Promise<File>;
  abstract delete(fileName: string): Promise<void>;

  async storeNobgVariantFromStream(
    stream: Readable,
    originalFileName: string,
  ): Promise<void> {
    const nobgName = this.nobgFileName(originalFileName);
    const transformer = sharp()
      .webp({ quality: 100 })
      .resize(1080, 1080, { fit: sharp.fit.inside });
    await this.storeTransformed(stream, transformer, nobgName).catch((err) => {
      throw this.toUploadError(err);
    });
  }

  /** Store image bytes as they are, for photos coming back from a backup. */
  async storeUnchanged(fileName: string, data: Buffer): Promise<void> {
    await this.store(fileName, Readable.from([data]));
  }

  /** Throws unless `fileName` looks like an image this app stored. */
  protected assertStoredImageName(fileName: string): void {
    if (!STORED_IMAGE_NAME.test(fileName)) {
      throw new NotFoundException('File not found');
    }
  }

  /**
   * Run `source` through a sharp transform into storage. Errors from any stage
   * reject the returned promise; a bare `.pipe()` chain would leave them
   * unhandled and take the whole process down.
   */
  protected async storeTransformed(
    source: Readable,
    transformer: Duplex,
    fileName: string,
  ): Promise<void> {
    const passThrough = new Stream.PassThrough();
    await Promise.all([
      pipeline(source, transformer, passThrough),
      this.store(fileName, passThrough),
    ]);
  }

  /** Report a missing or unreadable upload as the client's error, not a 500. */
  protected toUploadError(err: unknown): unknown {
    if (err instanceof HttpException) return err;
    if (err instanceof EmptyError) {
      return new BadRequestException('No image was uploaded');
    }
    if (
      err instanceof Error &&
      /unsupported image format|Input buffer|corrupt/i.test(err.message)
    ) {
      return new BadRequestException('The image could not be read');
    }
    return err;
  }

  abstract deleteById(fileId: number, userId: number): Promise<void>;
  abstract get(fileName: string): Promise<Readable | undefined>;
  abstract getByShareableId(shareableId: string): Promise<Readable | undefined>;
  protected abstract store(fileName: string, stream: Readable): Promise<void>;

  async getWatermark() {
    return sharp(
      join(
        process.cwd(),
        'public',
        'assets',
        this.configService.getOrThrow('ICON_NAME'),
      ),
    )
      .resize(150, 150)
      .extend({
        top: 0,
        bottom: 20,
        left: 20,
        right: 0,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .composite([
        {
          input: Buffer.from([0, 0, 0, 200]),
          raw: {
            width: 1,
            height: 1,
            channels: 4,
          },
          tile: true,
          blend: 'dest-in',
        },
      ])
      .toBuffer();
  }

  async watermarkImage(
    fileStream: Stream.Readable | undefined,
  ): Promise<Readable | undefined> {
    if (!fileStream) return undefined;
    const watermark = await this.getWatermark();
    const transformer = sharp()
      .jpeg()
      .resize(1080, 1080, { fit: sharp.fit.inside })
      .composite([{ input: watermark, gravity: 'southwest' }]);
    fileStream.on('error', (err) => transformer.destroy(err));
    return fileStream.pipe(transformer);
  }

  /** Collect a readable stream into a single Buffer. */
  protected async streamToBuffer(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk as Uint8Array));
    }
    return Buffer.concat(chunks);
  }

  /**
   * Return an image as a Buffer, preferring the transparent (nobg) variant so
   * it composites cleanly onto a share card. Falls back to the original file.
   */
  async getBufferPreferNobg(fileName: string): Promise<Buffer | undefined> {
    for (const name of [this.nobgFileName(fileName), fileName]) {
      const stream = await this.get(name).catch(() => undefined);
      if (stream) {
        try {
          return await this.streamToBuffer(stream);
        } catch (err) {
          this.logger.warn(`Failed reading ${name} for share card`, err);
        }
      }
    }
    return undefined;
  }

  private escapeXml(value: string): string {
    return (value ?? '').replace(
      /[<>&'"]/g,
      (char) =>
        ({
          '<': '&lt;',
          '>': '&gt;',
          '&': '&amp;',
          "'": '&apos;',
          '"': '&quot;',
        })[char] ?? char,
    );
  }

  /** Greedy word-wrap into at most `maxLines` lines, adding an ellipsis if truncated. */
  private wrapText(text: string, maxChars: number, maxLines: number): string[] {
    const words = (text ?? '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      if (!line) {
        line = word;
        continue;
      }
      const candidate = `${line} ${word}`;
      if (candidate.length <= maxChars) {
        line = candidate;
        continue;
      }
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    }
    return this.finalizeWrappedLines(
      lines,
      line,
      words.length,
      maxChars,
      maxLines,
    );
  }

  private finalizeWrappedLines(
    lines: string[],
    pending: string,
    totalWords: number,
    maxChars: number,
    maxLines: number,
  ): string[] {
    if (lines.length < maxLines && pending) lines.push(pending);
    const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
    if (usedWords < totalWords && lines.length) {
      const last = lines[lines.length - 1];
      const trimmed =
        last.length > maxChars - 1
          ? last.slice(0, maxChars - 1).trimEnd()
          : last;
      lines[lines.length - 1] = `${trimmed}…`;
    }
    return lines;
  }

  /**
   * Render a shareable "poster" card (1080×1350 PNG): garment cut-outs hanging
   * below a clothes rail, above a paper tag with the item name and metadata.
   * Used by the Share action so users get a good-looking image, not just a link.
   */
  async composeShareCard(opts: {
    title?: string;
    eyebrow?: string;
    subtitle?: string;
    images: Buffer[];
  }): Promise<Buffer> {
    const layout = { width: 1080, height: 1350, margin: 96 };
    const brandName = this.configService.get<string>('APP_NAME', 'Raeve');
    const title = (opts.title ?? '').trim() || brandName;
    const images = (opts.images ?? []).filter(Boolean).slice(0, 4);

    const composites = await this.layoutShareCardImages(images, layout);
    const svg = this.buildShareCardSvg({
      ...layout,
      brandName,
      title,
      eyebrow: (opts.eyebrow ?? '').trim(),
      subtitle: (opts.subtitle ?? '').trim(),
      hasImage: images.length > 0,
      hasHanger: images.length === 1,
    });

    return sharp(Buffer.from(svg)).composite(composites).png().toBuffer();
  }

  private async layoutShareCardImages(
    images: Buffer[],
    layout: { width: number; margin: number },
  ): Promise<sharp.OverlayOptions[]> {
    if (!images.length) return [];
    const areaX = layout.margin;
    const single = images.length === 1;
    const areaY = single ? 176 : 150;
    const areaW = layout.width - layout.margin * 2;
    const areaH = 900 - areaY;
    const cols = images.length === 1 ? 1 : 2;
    const rows = Math.ceil(images.length / cols);
    const gap = images.length === 1 ? 0 : 24;
    const cellW = Math.floor((areaW - gap * (cols - 1)) / cols);
    const cellH = Math.floor((areaH - gap * (rows - 1)) / rows);
    const transparent = { r: 0, g: 0, b: 0, alpha: 0 };

    const composites: sharp.OverlayOptions[] = [];
    for (let i = 0; i < images.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const buf = await sharp(await this.trimCutOut(images[i]))
        .resize(cellW, cellH, {
          fit: sharp.fit.inside,
          background: transparent,
        })
        .toBuffer();
      const meta = await sharp(buf).metadata();
      const cellX = areaX + col * (cellW + gap);
      const cellY = areaY + row * (cellH + gap);
      composites.push({
        input: buf,
        left: Math.round(cellX + (cellW - (meta.width ?? cellW)) / 2),
        // A single garment hangs from its hanger; several are laid out centred.
        top: single
          ? cellY
          : Math.round(cellY + (cellH - (meta.height ?? cellH)) / 2),
      });
    }
    return composites;
  }

  /** Drop the empty margin around a cut-out; leave ordinary photos alone. */
  private async trimCutOut(image: Buffer): Promise<Buffer> {
    try {
      const { hasAlpha } = await sharp(image).metadata();
      if (!hasAlpha) return image;
      return await sharp(image)
        .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .toBuffer();
    } catch {
      return image;
    }
  }

  private buildShareCardSvg(opts: {
    width: number;
    height: number;
    margin: number;
    brandName: string;
    title: string;
    eyebrow: string;
    subtitle: string;
    hasImage: boolean;
    hasHanger: boolean;
  }): string {
    const { width: W, height: H, margin: M } = opts;
    const { brandName, title, eyebrow, subtitle, hasImage, hasHanger } = opts;

    const display =
      "'Sofia Sans Extra Condensed', 'Arial Narrow', 'Liberation Sans Narrow', Arial, sans-serif";
    const body = "Onest, 'Helvetica Neue', Arial, sans-serif";
    const ink = '#12291f';

    const titleLines = this.wrapText(title, 20, 2);
    const titleSize = titleLines.length > 1 ? 72 : 96;
    const titleLineHeight = titleSize;
    const titleBaseY = titleLines.length > 1 ? 1086 : 1100;
    const titleTspans = titleLines
      .map(
        (line, i) =>
          `<tspan x="${M}" y="${titleBaseY + i * titleLineHeight}">${this.escapeXml(line)}</tspan>`,
      )
      .join('');
    const subtitleY =
      titleBaseY + (titleLines.length - 1) * titleLineHeight + 54;
    const monogram = (title[0] || brandName[0] || 'R').toUpperCase();

    const monogramEl = hasImage
      ? ''
      : `<text x="${W / 2}" y="660" text-anchor="middle" font-family="${display}" font-weight="800" font-size="480" fill="${ink}" fill-opacity="0.12">${this.escapeXml(monogram)}</text>`;
    const hangerEl = hasHanger
      ? `<g transform="translate(${W / 2 - 200} 58) scale(2.5)" fill="none" stroke="${ink}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M69 13a11 11 0 1 1 15 10c-3 1.200-4 3-4 6v5M80 34 14 58h132Z"/></g>`
      : '';
    const eyebrowEl = eyebrow
      ? `<text x="${M}" y="1000" font-family="${body}" font-size="30" fill="#3c5346">${this.escapeXml(eyebrow[0].toUpperCase() + eyebrow.slice(1))}</text>`
      : '';
    const subtitleEl = subtitle
      ? `<text x="${M}" y="${subtitleY}" font-family="${body}" font-size="32" fill="#3c5346">${this.escapeXml(subtitle)}</text>`
      : '';

    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="rail" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5d7468"/>
      <stop offset="0.28" stop-color="#f4f8f2"/>
      <stop offset="0.48" stop-color="#cdd8cf"/>
      <stop offset="0.82" stop-color="#6b8276"/>
      <stop offset="1" stop-color="#42574b"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="#c9d9c6"/>
  <rect y="72" width="${W}" height="22" fill="url(#rail)"/>
  ${hangerEl}
  ${monogramEl}
  <rect y="940" width="${W}" height="${H - 940}" fill="#fcfdf9"/>
  <rect y="940" width="${W}" height="12" fill="#ffd028"/>
  ${eyebrowEl}
  <text font-family="${display}" font-size="${titleSize}" font-weight="800" fill="${ink}">${titleTspans}</text>
  ${subtitleEl}
  <text x="${W - M}" y="1300" text-anchor="end" font-family="${display}" font-size="44" font-weight="900" fill="${ink}">${this.escapeXml(brandName)}</text>
</svg>`;
  }
}
