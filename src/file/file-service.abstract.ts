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
import { cropToGarment } from './cleanup/crop-to-garment';
import { PhotoCleaner } from './cleanup/photo-cleaner';
import {
  applyMask,
  type GarmentPiece,
  listPieces,
  type Piece,
  PIECES,
} from './cleanup/worn-clothes';
import { FileServiceInterface } from './file-service.interface';
import { EmptyError, Observable } from 'rxjs';
import { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';

/** The versions of a photo that can be shown. */
export const PHOTO_STYLES = ['fresh', 'cutout', 'original', 'pressed'] as const;
export type PhotoStyle = (typeof PHOTO_STYLES)[number];

/**
 * Written into shown photos. Raised when photos cleaned up by an older version
 * are worth doing again.
 */
const CLEANUP_VERSION = 3;
/** From this version on, people are left out of cut-outs. */
const WITHOUT_PEOPLE = 2;
/** Longest side of an uploaded photo, so clothes seen from afar stay sharp. */
export const STORED_PHOTO_SIZE = 2048;
export const SHOWN_PHOTO_SIZE = 1080;

/** What a shown photo says about itself. */
interface ShownPhoto {
  style: PhotoStyle;
  version: number;
  /** The piece shown, if someone is wearing the clothes. */
  piece?: Piece;
  /** The cut-out still shows a person. */
  person: boolean;
}

interface TidyOptions {
  /** Whether someone is wearing the clothes. Left out, it is found out. */
  worn?: boolean;
  /** Start again from the original photo. */
  redo?: boolean;
}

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

  protected abstract readonly storageType: 'local' | 'object';
  private readonly cleaner: PhotoCleaner;
  /** Photos being cleaned up right now or waiting for their turn. */
  private readonly tidying = new Map<string, Promise<void>>();
  /** Not tried again until the app restarts. */
  private readonly failedPhotos = new Set<string>();
  /** Which pieces suit the garment a photo belongs to, best first. */
  private readonly wantedPieces = new Map<string, GarmentPiece[]>();

  constructor(readonly configService: ConfigService) {
    this.cleaner = new PhotoCleaner(
      configService.get<boolean>('SERVER_BG_REMOVAL_ENABLED', true)
        ? configService.get('SERVER_BG_REMOVAL_MODEL', 'medium')
        : 'off',
      join(configService.get<string>('DATA_PATH', 'data'), 'models'),
      configService.get<number>('MODEL_KEEP_MINUTES', 1),
    );
  }

  onModuleInit() {
    // Both storage services are created, but only one is used.
    if (
      this.configService.get('FILE_STORAGE_TYPE', 'local') === this.storageType
    ) {
      this.cleaner.start();
    }
  }

  onModuleDestroy() {
    this.cleaner.close();
  }

  /** Whether photos are cut out here. If not, the browser has to do it. */
  get cutsOutPhotos(): boolean {
    return this.cleaner.canCutOut;
  }

  isTidying(fileName: string): boolean {
    return this.tidying.has(fileName);
  }

  /**
   * Cut a photo out of its background and freshen it up. The original photo is
   * kept, and so is the plain cut-out, so either can be shown instead.
   */
  tidy(fileName: string): Promise<void> {
    return (
      this.tidying.get(fileName) ??
      this.track(fileName, () => this.runTidy(fileName))
    );
  }

  /** Clean a photo up again from the start, being told if it is worn. */
  tidyAgain(fileName: string, worn: boolean): void {
    this.track(fileName, () =>
      this.runTidy(fileName, { redo: true, worn }),
    ).catch((err) => this.warnUntidied(fileName, err));
  }

  /** Run work on a photo after any other work on it, and report it as busy. */
  private track(fileName: string, work: () => Promise<void>): Promise<void> {
    const before = this.tidying.get(fileName);
    const job: Promise<void> = (
      before?.catch(() => undefined) ?? Promise.resolve()
    )
      .then(work)
      .then(() => void this.failedPhotos.delete(fileName))
      .catch((err) => {
        this.failedPhotos.add(fileName);
        throw err;
      })
      .finally(() => {
        if (this.tidying.get(fileName) === job) this.tidying.delete(fileName);
      });
    this.tidying.set(fileName, job);
    return job;
  }

  /** Tidy in the background. Until it's done, the original photo is shown. */
  startTidying(fileName: string): void {
    this.tidy(fileName).catch((err) => this.warnUntidied(fileName, err));
  }

  private warnUntidied(fileName: string, err: unknown): void {
    this.logger.warn(`Could not tidy ${fileName}: ${String(err)}`);
  }

  private async runTidy(
    fileName: string,
    { worn, redo }: TidyOptions = {},
  ): Promise<void> {
    const photo = await this.readImage(fileName);
    if (!photo) throw new NotFoundException('File not found');
    const shown = await this.describeShown(fileName);
    const canCutOut = await this.cleaner.whenKnown();
    if (!redo && canCutOut && this.lacksPieces(shown)) {
      return this.findMorePieces(fileName, photo, shown!);
    }
    const outdated = this.keepsPeople(shown);
    const cutout =
      (redo || outdated) && canCutOut
        ? undefined
        : await this.readImage(this.cutoutFileName(fileName));
    if (!cutout && !canCutOut) {
      throw new Error('Background removal is unavailable on this computer');
    }
    let piece = cutout && shown?.piece;
    let result = await this.cleaner.clean({
      photo,
      cutout,
      chosen: !!piece,
      worn,
    });
    let masks: Uint8Array | undefined;
    if (result.worn) {
      masks = result.worn.masks;
      piece = this.suitablePiece(fileName, result.worn.names);
      result = await this.cleaner.clean({ photo, masks, piece });
    }

    // The garment may have been deleted while its photo was being cleaned up.
    if (!(await this.readImage(fileName))) return;
    if (!cutout) {
      if (masks) await this.save(this.piecesFileName(fileName), masks);
      else await this.delete(this.piecesFileName(fileName));
      await this.save(this.cutoutFileName(fileName), result.cutout);
    }
    const person = cutout ? !!shown?.person : !!result.person;
    const version = cutout && shown?.version;
    if (result.fresh) {
      await this.showAs(fileName, Buffer.from(result.fresh), 'fresh', {
        version,
        piece,
        person,
      });
    } else {
      await this.showAs(fileName, photo, 'original', { version, person });
    }
  }

  /** Made when a person wearing the clothes was not cut away yet. */
  private keepsPeople(shown: ShownPhoto | null): boolean {
    return !!shown && shown.version < WITHOUT_PEOPLE;
  }

  /** Made when only clothes were looked for, and not shoes, bags and hats. */
  private lacksPieces(shown: ShownPhoto | null): boolean {
    return (
      !!shown?.piece &&
      !this.keepsPeople(shown) &&
      shown.version < CLEANUP_VERSION
    );
  }

  /**
   * Look at a worn photo again for pieces older versions didn't know. What it
   * shows stays, since that may have been chosen or corrected by hand.
   */
  private async findMorePieces(
    fileName: string,
    photo: Buffer,
    shown: ShownPhoto,
  ): Promise<void> {
    const { worn } = await this.cleaner.clean({ photo, worn: true });
    const image = await this.readImage(this.nobgFileName(fileName));
    if (!image || !(await this.readImage(fileName))) return;
    if (worn) await this.save(this.piecesFileName(fileName), worn.masks);
    await this.showAs(fileName, image, shown.style, {
      ...shown,
      version: CLEANUP_VERSION,
    });
  }

  private async save(fileName: string, image: Uint8Array): Promise<void> {
    await this.store(fileName, Readable.from([Buffer.from(image)]));
  }

  /** The best piece for the garment, or else the largest. */
  private suitablePiece(fileName: string, names: GarmentPiece[]): GarmentPiece {
    const wanted = this.wantedPieces.get(fileName) ?? [];
    return wanted.find((name) => names.includes(name)) ?? names[0];
  }

  /**
   * Say which piece belongs to the garment, now that its category is known.
   * A photo that shows another piece is switched over.
   */
  async preferPieces(fileName: string, wanted: GarmentPiece[]): Promise<void> {
    if (!wanted.length) return;
    this.wantedPieces.set(fileName, wanted);
    await this.tidying.get(fileName)?.catch(() => undefined);
    const shown = await this.describeShown(fileName);
    if (shown?.style !== 'fresh' || !shown.piece || shown.piece === 'all') {
      return;
    }
    const names = await this.wornPieces(fileName);
    const piece = this.suitablePiece(fileName, names);
    if (wanted.includes(piece) && !wanted.includes(shown.piece)) {
      await this.showPiece(fileName, piece);
    }
  }

  /** What someone is wearing in a photo: clothes first, the largest leading. */
  async wornPieces(fileName: string): Promise<GarmentPiece[]> {
    const masks = await this.readImage(this.piecesFileName(fileName));
    if (!masks) return [];
    const photo = await this.readImage(fileName);
    return photo ? listPieces(photo, masks) : [];
  }

  /** Cut a photo of worn clothes down to one piece. */
  showPiece(fileName: string, piece: Piece): Promise<void> {
    return this.track(fileName, async () => {
      const photo = await this.readImage(fileName);
      const masks = await this.readImage(this.piecesFileName(fileName));
      if (!photo || !masks) throw new NotFoundException('File not found');
      const { cutout, fresh } = await this.cleaner.clean({
        photo,
        masks,
        piece,
      });
      if (!(await this.readImage(fileName))) return;
      await this.save(this.cutoutFileName(fileName), cutout);
      await this.showAs(fileName, Buffer.from(fresh ?? cutout), 'fresh', {
        piece,
      });
    });
  }

  /** Store a copy of a worn photo under a new name, to show another piece. */
  async copyWornPhoto(fileName: string, newName: string): Promise<void> {
    const photo = await this.readImage(fileName);
    const masks = await this.readImage(this.piecesFileName(fileName));
    if (!photo || !masks) throw new NotFoundException('File not found');
    await this.save(newName, photo);
    await this.save(this.piecesFileName(newName), masks);
  }

  /** Cut a photo out along a mask drawn by hand: white stays, black goes. */
  async applyDrawnMask(fileName: string, mask: Buffer): Promise<void> {
    await this.tidying.get(fileName)?.catch(() => undefined);
    const photo = await this.readImage(fileName);
    if (!photo) throw new NotFoundException('File not found');
    let cutout: Buffer;
    try {
      cutout = await applyMask(photo, mask);
    } catch (err) {
      throw this.toUploadError(err);
    }
    const alpha = await sharp(cutout)
      .ensureAlpha()
      .extractChannel(3)
      .raw()
      .toBuffer();
    if (!alpha.some((value) => value >= 128)) {
      throw new BadRequestException('Nothing would be left of the photo');
    }
    const piece = (await this.describeShown(fileName))?.piece;
    await this.track(fileName, async () => {
      const { fresh } = await this.cleaner.clean({
        photo,
        cutout,
        chosen: true,
      });
      await this.save(this.cutoutFileName(fileName), cutout);
      await this.showAs(fileName, Buffer.from(fresh ?? cutout), 'fresh', {
        piece,
      });
    });
  }

  /** Whether there is a cut-out to show, and what it leaves out. */
  async cutoutState(fileName: string): Promise<'none' | 'person' | 'clean'> {
    const cutout = await this.readImage(this.cutoutFileName(fileName));
    if (!cutout) return 'none';
    const shown = await this.describeShown(fileName);
    // Older clean-ups kept whoever was wearing the clothes.
    return this.keepsPeople(shown) || shown?.person ? 'person' : 'clean';
  }

  /** Which version of a photo the app shows, or null before it is tidied. */
  async getPhotoStyle(fileName: string): Promise<PhotoStyle | null> {
    return (await this.describeShown(fileName))?.style ?? null;
  }

  /** Which piece of a worn photo the app shows. */
  async getPiece(fileName: string): Promise<Piece | undefined> {
    return (await this.describeShown(fileName))?.piece;
  }

  private async describeShown(fileName: string): Promise<ShownPhoto | null> {
    const shown = await this.readImage(this.nobgFileName(fileName));
    if (!shown) return null;
    const { exif } = await sharp(shown).metadata();
    const text = exif?.toString('latin1') ?? '';
    const read = (name: string) =>
      new RegExp(`raeve-${name}:(\\w+)`).exec(text)?.[1];
    const style = PHOTO_STYLES.find((name) => name === read('photo'));
    if (!style) return null;
    return {
      style,
      version: Number(read('version') ?? 1),
      piece: PIECES.find((name) => name === read('piece')),
      person: read('person') === 'yes',
    };
  }

  async hasPressedPhoto(fileName: string): Promise<boolean> {
    return !!(await this.readImage(this.pressedFileName(fileName)));
  }

  /** False for photos that would come out better if tidied now. */
  async wasTidied(fileName: string): Promise<boolean> {
    if (this.failedPhotos.has(fileName)) return true;
    // Photos restored from a backup have a style but no separate cut-out.
    const shown = await this.describeShown(fileName);
    if (!shown) return false;
    if (this.lacksPieces(shown)) return false;
    return !this.keepsPeople(shown) || shown.style !== 'fresh';
  }

  /**
   * The photo for an AI service to describe. A cut-out is used even where the
   * original is shown, so that nobody who is in the photo is sent along.
   */
  async getPhotoToRead(fileName: string): Promise<Buffer | undefined> {
    if (!(await this.wasTidied(fileName))) {
      await this.tidy(fileName).catch((err) =>
        this.warnUntidied(fileName, err),
      );
    }
    await this.tidying.get(fileName)?.catch(() => undefined);
    if ((await this.getPhotoStyle(fileName)) === 'original') {
      return this.getPhotoToPress(fileName);
    }
    return this.getBufferPreferNobg(fileName);
  }

  /** The photo as it was added. */
  getOriginal(fileName: string): Promise<Buffer | undefined> {
    return this.readImage(fileName);
  }

  /**
   * The photo to sell a garment with. An AI service may have changed what it
   * looks like, so buyers get the cut-out it started from.
   */
  async getPhotoToSell(fileName: string): Promise<Buffer | undefined> {
    await this.tidying.get(fileName)?.catch(() => undefined);
    if (
      (await this.getPhotoStyle(fileName)) === 'pressed' &&
      (await this.cutoutState(fileName)) === 'clean'
    ) {
      return this.readImage(this.cutoutFileName(fileName));
    }
    return this.getBufferPreferNobg(fileName);
  }

  /** The photo to give an AI service: cut out, but never already pressed. */
  async getPhotoToPress(fileName: string): Promise<Buffer | undefined> {
    return (
      (await this.readImage(this.cutoutFileName(fileName))) ??
      (await this.readImage(fileName))
    );
  }

  /**
   * The photo as it was taken, to stand in for a bad cut-out in a picture that
   * may be shared. Left out if it shows whoever was wearing the clothes.
   */
  async getUncutPhoto(fileName: string): Promise<Buffer | undefined> {
    const shown = await this.describeShown(fileName);
    if (shown?.person || shown?.piece) return undefined;
    return this.readImage(fileName);
  }

  /** Choose which version of a photo the app shows. */
  async setPhotoStyle(fileName: string, style: PhotoStyle): Promise<void> {
    // Otherwise a clean-up still running would undo the choice.
    await this.tidying.get(fileName)?.catch(() => undefined);
    const shown = await this.describeShown(fileName);
    if (style === 'fresh') {
      // The first run only adds what an older version didn't look for.
      if (this.lacksPieces(shown)) await this.tidy(fileName);
      return this.tidy(fileName);
    }
    if (style === 'cutout') {
      const name = this.cutoutFileName(fileName);
      if (this.keepsPeople(shown) || !(await this.readImage(name)))
        await this.tidy(fileName);
    }
    const source = {
      original: fileName,
      cutout: this.cutoutFileName(fileName),
      pressed: this.pressedFileName(fileName),
    }[style];
    const image = await this.readImage(source);
    if (!image) throw new NotFoundException('File not found');
    await this.showAs(
      fileName,
      image,
      style,
      (await this.describeShown(fileName)) ?? undefined,
    );
  }

  /**
   * Cut out a photo that isn't stored, down to the `wanted` piece if someone
   * is wearing it. Undefined when that can't be done.
   */
  async cutOut(
    photo: Uint8Array,
    wanted: GarmentPiece[] = [],
  ): Promise<Buffer | undefined> {
    if (!(await this.cleaner.whenKnown())) return undefined;
    let result = await this.cleaner.clean({ photo });
    if (result.worn) {
      const { names, masks } = result.worn;
      const piece = wanted.find((name) => names.includes(name)) ?? names[0];
      result = await this.cleaner.clean({ photo, masks, piece });
    }
    // Without a freshened version, almost nothing was left of the photo.
    return result.fresh ? Buffer.from(result.fresh) : undefined;
  }

  /**
   * Everything someone wears in a photo that isn't stored, each cut out on its
   * own. A photo without a person gives one image without a piece. Undefined
   * when this computer can't cut photos out.
   */
  async cutOutAll(
    photo: Uint8Array,
  ): Promise<{ piece?: GarmentPiece; image: Buffer }[] | undefined> {
    if (!(await this.cleaner.whenKnown())) return undefined;
    const { worn, fresh, person } = await this.cleaner.clean({ photo });
    if (!worn) {
      return fresh && !person ? [{ image: Buffer.from(fresh) }] : [];
    }
    const pieces: { piece: GarmentPiece; image: Buffer }[] = [];
    for (const piece of worn.names) {
      const cut = await this.cleaner.clean({ photo, masks: worn.masks, piece });
      if (cut.fresh) pieces.push({ piece, image: Buffer.from(cut.fresh) });
    }
    return pieces;
  }

  /** Keep a version pressed by an AI service, cut out again, and show it. */
  async storePressedPhoto(fileName: string, image: Buffer): Promise<void> {
    // Some services remove the background themselves.
    const { isOpaque } = await sharp(image).stats();
    const { cutout, fresh } =
      !isOpaque || (await this.cleaner.whenKnown())
        ? await this.cleaner.clean({
            photo: image,
            cutout: isOpaque ? undefined : image,
            worn: false,
          })
        : { cutout: image, fresh: null };
    const pressed = await sharp(Buffer.from(fresh ?? cutout))
      .resize(SHOWN_PHOTO_SIZE, SHOWN_PHOTO_SIZE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 95 })
      .toBuffer();
    if (!(await this.readImage(fileName))) return;
    await this.store(this.pressedFileName(fileName), Readable.from([pressed]));
    await this.showAs(
      fileName,
      pressed,
      'pressed',
      (await this.describeShown(fileName)) ?? undefined,
    );
  }

  /**
   * Make an image the shown version. Its style is written into the image
   * itself, so backups carry it along without a database column.
   */
  private async showAs(
    fileName: string,
    image: Buffer,
    style: PhotoStyle,
    about: Partial<ShownPhoto> = {},
  ): Promise<void> {
    const tag = [
      `raeve-photo:${style}`,
      `raeve-version:${about.version ?? CLEANUP_VERSION}`,
      ...(about.piece ? [`raeve-piece:${about.piece}`] : []),
      ...(about.person ? ['raeve-person:yes'] : []),
    ].join(' ');
    const tagged = await sharp(image)
      .resize(SHOWN_PHOTO_SIZE, SHOWN_PHOTO_SIZE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 95 })
      .withExif({ IFD0: { ImageDescription: tag } })
      .toBuffer();
    await this.store(this.nobgFileName(fileName), Readable.from([tagged]));
    // Rebuilt from the new image on the next request.
    await this.delete(this.thumbFileName(fileName));
  }

  private async readImage(fileName: string): Promise<Buffer | undefined> {
    try {
      const stream = await this.get(fileName);
      return stream && (await this.streamToBuffer(stream));
    } catch (err) {
      if (err instanceof NotFoundException) return undefined;
      throw err;
    }
  }

  /** Every file kept for one photo. */
  allVersions(fileName: string): string[] {
    return [
      fileName,
      this.nobgFileName(fileName),
      this.thumbFileName(fileName),
      this.oldThumbFileName(fileName),
      this.cutoutFileName(fileName),
      this.pressedFileName(fileName),
      this.piecesFileName(fileName),
    ];
  }

  /** The version the app shows, whichever style that is. */
  public nobgFileName(fileName: string): string {
    return this.withSuffix(fileName, 'nobg');
  }

  public thumbFileName(fileName: string): string {
    return this.withSuffix(fileName, 'small');
  }

  /** Thumbnails from before they were cropped to the garment. */
  private oldThumbFileName(fileName: string): string {
    return this.withSuffix(fileName, 'thumb');
  }

  /** The photo without its background, otherwise untouched. */
  public cutoutFileName(fileName: string): string {
    return this.withSuffix(fileName, 'cutout');
  }

  private pressedFileName(fileName: string): string {
    return this.withSuffix(fileName, 'pressed');
  }

  /** One mask per piece that is worn, for photos of people. */
  private piecesFileName(fileName: string): string {
    return this.withSuffix(fileName, 'pieces');
  }

  private withSuffix(fileName: string, suffix: string): string {
    const extIndex = fileName.lastIndexOf('.');
    return extIndex === -1
      ? `${fileName}-${suffix}`
      : `${fileName.slice(0, extIndex)}-${suffix}${fileName.slice(extIndex)}`;
  }

  async getOrCreateThumbnail(fileName: string): Promise<Readable | null> {
    const thumbName = this.thumbFileName(fileName);

    const existing = await this.get(thumbName).catch(() => undefined);
    if (existing) return existing;

    const shown = await this.getOrCreateNobgVariant(fileName, 'lazy');
    // Don't make a thumbnail that is out of date a moment later.
    if (!shown && this.isTidying(fileName)) return null;
    try {
      const image = shown
        ? await this.sharpestShown(fileName, shown)
        : await this.readImage(fileName);
      if (!image) return null;
      const thumb = await (
        await cropToGarment(image)
      )
        .resize(640, 640, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer();
      await this.save(thumbName, thumb);
      await this.delete(this.oldThumbFileName(fileName));
    } catch (err) {
      this.logger.warn(`Failed to create thumbnail for ${fileName}`, err);
      return null;
    }

    return (await this.get(thumbName).catch(() => undefined)) ?? null;
  }

  /**
   * The shown photo with as much detail as there is. A plain cut-out is stored
   * larger than it is shown, which counts when the garment is far away.
   */
  private async sharpestShown(
    fileName: string,
    shown: Readable,
  ): Promise<Buffer> {
    const image = await this.streamToBuffer(shown);
    if ((await this.describeShown(fileName))?.style !== 'cutout') return image;
    return (await this.readImage(this.cutoutFileName(fileName))) ?? image;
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

    if (this.failedPhotos.has(fileName)) return null;
    if (mode === 'lazy') {
      const photo = await this.get(fileName).catch(() => undefined);
      photo?.destroy();
      if (photo) this.startTidying(fileName);
      return null;
    }
    try {
      await this.tidy(fileName);
    } catch (err) {
      // Fall back to the original photo rather than a broken image.
      this.logger.warn(`Could not tidy ${fileName}: ${String(err)}`);
      return null;
    }
    return (await this.get(nobgName).catch(() => undefined)) ?? null;
  }

  abstract storeImageFromFileUpload(
    upload$: Observable<MultipartFileStream>,
    userId?: number,
    fileName?: string,
  ): Promise<File>;
  abstract delete(fileName: string): Promise<void>;

  /** Store a cut-out made in the browser. `tidy` then starts from it. */
  async storeCutoutFromStream(
    stream: Readable,
    originalFileName: string,
  ): Promise<void> {
    const cutoutName = this.cutoutFileName(originalFileName);
    const transformer = sharp()
      .webp({ quality: 100 })
      .resize(STORED_PHOTO_SIZE, STORED_PHOTO_SIZE, { fit: sharp.fit.inside });
    await this.storeTransformed(stream, transformer, cutoutName).catch(
      (err) => {
        throw this.toUploadError(err);
      },
    );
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
  /** Changes when the stored image does. Undefined where that isn't known. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  versionOf(fileName: string): Promise<string | undefined> {
    return Promise.resolve(undefined);
  }
  protected abstract store(fileName: string, stream: Readable): Promise<void>;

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
   * it composites cleanly onto a look book page. Falls back to the original file.
   */
  async getBufferPreferNobg(fileName: string): Promise<Buffer | undefined> {
    for (const name of [this.nobgFileName(fileName), fileName]) {
      const stream = await this.get(name).catch(() => undefined);
      if (stream) {
        try {
          return await this.streamToBuffer(stream);
        } catch (err) {
          this.logger.warn(`Failed reading ${name} for a picture`, err);
        }
      }
    }
    return undefined;
  }
}
