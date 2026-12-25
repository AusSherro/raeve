import { EntityManager, EntityRepository, FilterQuery } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import { from, lastValueFrom, mergeMap, Observable, of } from 'rxjs';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { I18nContext } from 'nestjs-i18n';
import { Collection } from '../dal/entity/collection.entity';
import { Garment } from '../dal/entity/garment.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { TagConfig } from '../dal/entity/tag-config.entity';
import { File } from '../dal/entity/file.entity';
import { User } from '../dal/entity/user.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { FileService } from '../file/file-service.abstract';
import { ProfileService } from '../profile/profile.service';
import { CreateGarmentDto } from './dto/create-garment.dto';
import { UpdateGarmentDto } from './dto/update-garment.dto';
import { SearchGarmentDto, GarmentSort } from './dto/search-garment.dto';
import { GarmentCategory } from './garment-category.enum';
import { GarmentStatus, GARMENT_STATUSES } from './garment-status.enum';
import { type GarmentTags, TAG_CATEGORIES, DEFAULT_TAGS } from './garment-tags';
import type { TagCategory } from './garment-tags';
import type { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';
import { parseWardrobeBackup, type WardrobeBackup } from './wardrobe-backup';
import type { BackupGarment } from './wardrobe-backup';

const CANONICAL_SIZES = [
  'XX-Small',
  'X-Small',
  'Small',
  'Medium',
  'Large',
  'X-Large',
  'XX-Large',
  '3X-Large',
  '4X-Large',
  '5X-Large',
];

/** Maximum number of photos accepted per garment upload request. */
const MAX_PHOTOS_PER_GARMENT = 8;

/** A parsed photo upload field: which slot it targets and whether it is the nobg variant. */
interface ParsedPhotoField {
  index: number;
  isNobg: boolean;
}

/** Supported bulk operations on a selection of garments. */
export type BulkAction =
  | 'delete'
  | 'status'
  | 'wishlist_add'
  | 'wishlist_remove'
  | 'tag_add'
  | 'tag_remove';

/** Extra parameters for a bulk operation (status value, tag category/value). */
export interface BulkActionOptions {
  value?: string;
  tagCategory?: string;
  tagValue?: string;
}

const SIZE_ALIASES: Record<string, string> = {
  xxxxxl: '5X-Large',
  '5xl': '5X-Large',
  '5xlarge': '5X-Large',
  xxxxxlarge: '5X-Large',
  xxxxl: '4X-Large',
  '4xl': '4X-Large',
  '4xlarge': '4X-Large',
  xxxxlarge: '4X-Large',
  xxxl: '3X-Large',
  '3xl': '3X-Large',
  '3xlarge': '3X-Large',
  xxxlarge: '3X-Large',
  xxl: 'XX-Large',
  '2xl': 'XX-Large',
  '2xlarge': 'XX-Large',
  xxlarge: 'XX-Large',
  xl: 'X-Large',
  xlarge: 'X-Large',
  l: 'Large',
  large: 'Large',
  m: 'Medium',
  medium: 'Medium',
  s: 'Small',
  small: 'Small',
  xs: 'X-Small',
  xsmall: 'X-Small',
  xxs: 'XX-Small',
  '2xs': 'XX-Small',
  '2xsmall': 'XX-Small',
  xxsmall: 'XX-Small',
};

@Injectable()
export class GarmentService {
  private readonly logger = new Logger(GarmentService.name);

  constructor(
    @InjectRepository(Garment)
    private readonly garmentRepository: EntityRepository<Garment>,
    @InjectRepository(OutfitCalendar)
    private readonly calendarRepository: EntityRepository<OutfitCalendar>,
    @InjectRepository(TagConfig)
    private readonly tagConfigRepository: EntityRepository<TagConfig>,
    @InjectRepository(User)
    private readonly userRepository: EntityRepository<User>,
    @InjectRepository(WearLog)
    private readonly wearLogRepository: EntityRepository<WearLog>,
    private readonly fileService: FileService,
    private readonly profileService: ProfileService,
  ) {}

  /**
   * Garments a person may see and use: their own, plus those other household
   * profiles have shared.  Login accounts never see each other's garments.
   */
  visibleTo(userId?: number): FilterQuery<Garment> {
    if (userId == null) return { owner: null };
    if (!this.profileService.isEnabled()) return { owner: { id: userId } };
    return {
      $or: [
        { owner: { id: userId } },
        { shared: true, owner: { isProfile: true } },
      ],
    };
  }

  /** Narrow a filter to what a person may see. */
  withVisibility(
    filters: FilterQuery<Garment>,
    userId?: number,
  ): FilterQuery<Garment> {
    const visible = this.visibleTo(userId);
    return '$or' in (visible as object)
      ? { $and: [visible, filters] }
      : {
          ...(visible as object),
          ...(filters as object),
        };
  }

  private isSharedWithProfiles(garment: Garment): boolean {
    return (
      garment.shared && garment.owner != null && this.profileService.isEnabled()
    );
  }

  resolveCategoryLabel(value: string, i18n: I18nContext): string {
    const normalized = value.toLowerCase();
    if ((Object.values(GarmentCategory) as string[]).includes(normalized)) {
      return i18n.t(`lang.CATEGORY_${normalized.toUpperCase()}`);
    }
    return value;
  }

  private buildSearchConditions(
    dto: SearchGarmentDto,
    userId?: number,
  ): FilterQuery<Garment> {
    const normalizedSize = this.normalizeSize(dto.size);
    const filters: FilterQuery<Garment> = {
      wishlist: dto.wishlist === 'true' || dto.wishlist === '1',
      ...(dto.category ? { category: dto.category } : {}),
      ...(dto.color ? { color: dto.color } : {}),
      ...(normalizedSize ? { size: normalizedSize } : {}),
      ...(dto.status ? { status: dto.status } : {}),
      ...(dto.keyword
        ? {
            $or: [
              { name: { $like: `%${dto.keyword}%` } },
              { notes: { $like: `%${dto.keyword}%` } },
              { brand: { $like: `%${dto.keyword}%` } },
            ],
          }
        : {}),
    };
    return this.withVisibility(filters, userId);
  }

  async findAll(
    userId?: number,
    dto: SearchGarmentDto = {},
  ): Promise<Garment[]> {
    let garments = await this.garmentRepository.find(
      this.buildSearchConditions(dto, userId),
      { populate: ['photo'], orderBy: { id: 'DESC' } },
    );

    // Post-filter by tag (JSON column — can't query directly)
    if (dto.tag) {
      const tagFilter = dto.tag;
      garments = garments.filter((g) => {
        if (!g.tags) return false;
        return TAG_CATEGORIES.some((cat) => g.tags?.[cat]?.includes(tagFilter));
      });
    }

    const sort = dto.sort ?? 'newest';
    return this.applyGarmentSort(garments, sort, userId);
  }

  private async applyGarmentSort(
    garments: Garment[],
    sort: GarmentSort,
    userId?: number,
  ): Promise<Garment[]> {
    if (
      sort !== 'never_worn' &&
      sort !== 'most_worn' &&
      sort !== 'least_worn'
    ) {
      return this.sortGarments(garments, sort);
    }
    const wearMap = await this.getWearCountsMap(userId);
    const filtered =
      sort === 'never_worn'
        ? garments.filter((g) => (wearMap.get(g.id) ?? 0) === 0)
        : garments;
    return this.sortGarments(filtered, sort, wearMap);
  }

  /** Combined wear count per garment (calendar wears + ad-hoc logs). */
  async getWearCountsMap(userId?: number): Promise<Map<number, number>> {
    const where = userId != null ? { owner: { id: userId } } : { owner: null };
    const [calEntries, wearLogs] = await Promise.all([
      this.calendarRepository.find(
        { ...where, wornAt: { $ne: null } },
        { populate: ['outfit', 'outfit.garments'] },
      ),
      this.wearLogRepository.find(where),
    ]);
    const map = this.garmentWearCounts(calEntries);
    for (const log of wearLogs) {
      const gid = log.garment.id;
      map.set(gid, (map.get(gid) ?? 0) + 1);
    }
    return map;
  }

  /** Most recent wear per garment (calendar wears + ad-hoc logs). */
  async getLastWornMap(userId?: number): Promise<Map<number, Date>> {
    const where = userId != null ? { owner: { id: userId } } : { owner: null };
    const [entries, logs] = await Promise.all([
      this.calendarRepository.find(
        { ...where, wornAt: { $ne: null } },
        { populate: ['outfit', 'outfit.garments'] },
      ),
      this.wearLogRepository.find(where),
    ]);
    const map = new Map<number, Date>();
    const record = (garmentId: number, date: Date) => {
      const latest = map.get(garmentId);
      if (!latest || date > latest) map.set(garmentId, date);
    };
    for (const entry of entries) {
      for (const garment of entry.outfit.unwrap().garments.getItems()) {
        record(garment.id, entry.wornAt!);
      }
    }
    for (const log of logs) record(log.garment.id, log.date);
    return map;
  }

  /** Wear counts for the given garments, whoever wore them. */
  private async getWearCountsForGarments(
    garments: Garment[],
  ): Promise<Map<number, number>> {
    const ids = garments.map((g) => g.id);
    const [calEntries, logs] = await Promise.all([
      this.calendarRepository.find(
        { wornAt: { $ne: null }, outfit: { garments: { id: { $in: ids } } } },
        { populate: ['outfit', 'outfit.garments'], populateWhere: 'all' },
      ),
      this.wearLogRepository.find({ garment: { $in: ids } }),
    ]);
    const map = this.garmentWearCounts(calEntries);
    for (const log of logs) {
      const gid = log.garment.id;
      map.set(gid, (map.get(gid) ?? 0) + 1);
    }
    return map;
  }

  private sortGarments(
    garments: Garment[],
    sort: GarmentSort,
    wearMap?: Map<number, number>,
  ): Garment[] {
    const wear = (g: Garment) => wearMap?.get(g.id) ?? 0;
    const byNewest = (a: Garment, b: Garment) => b.id - a.id;
    const sorted = [...garments];
    switch (sort) {
      case 'oldest':
        return sorted.sort((a, b) => a.id - b.id);
      case 'name':
        return sorted.sort((a, b) =>
          (a.name || a.category).localeCompare(b.name || b.category),
        );
      case 'price_high':
        return sorted.sort(
          (a, b) => (b.purchasePrice ?? 0) - (a.purchasePrice ?? 0),
        );
      case 'price_low':
        return sorted.sort(
          (a, b) => (a.purchasePrice ?? 0) - (b.purchasePrice ?? 0),
        );
      case 'most_worn':
        return sorted.sort((a, b) => wear(b) - wear(a) || byNewest(a, b));
      case 'least_worn':
      case 'never_worn':
        return sorted.sort((a, b) => wear(a) - wear(b) || byNewest(a, b));
      case 'newest':
      default:
        return sorted.sort(byNewest);
    }
  }

  async findOne(id: number, userId?: number): Promise<Garment> {
    const garment = await this.garmentRepository.findOne(id, {
      populate: ['photo', 'photos', 'outfits'],
    });
    if (!garment) throw new NotFoundException('Garment not found');
    if (userId != null) {
      // must be the owner, unless a household profile shared it
      if (garment.owner?.id !== userId && !this.isSharedWithProfiles(garment)) {
        throw new ForbiddenException();
      }
    } else {
      // no-auth mode: only allow ownerless garments
      if (garment.owner != null) throw new ForbiddenException();
    }
    return garment;
  }

  /** Like findOne, but shared garments of other profiles are refused too. */
  async findOneOwned(id: number, userId?: number): Promise<Garment> {
    const garment = await this.findOne(id, userId);
    if (userId != null && garment.owner?.id !== userId) {
      throw new ForbiddenException();
    }
    return garment;
  }

  async create(dto: CreateGarmentDto, userId?: number): Promise<Garment> {
    let photo: File | undefined = undefined;
    if (dto.photo$) {
      const photoFileName = `${randomUUID()}.webp`;
      const photoPromise = this.fileService.storeImageFromFileUpload(
        dto.photo$,
        userId,
        photoFileName,
      );
      const nobgPromise = this.streamNobgIfPresent(
        dto.nobgPhoto$,
        photoFileName,
      );

      [photo] = await Promise.all([photoPromise, nobgPromise]);
    }

    return this.persistCreatedGarment(dto, userId, photo ? [photo] : []);
  }

  async createFromMultipart(
    dtoPromise: Promise<CreateGarmentDto>,
    files$: Observable<MultipartFileStream>,
    userId?: number,
  ): Promise<Garment> {
    // Subscribe to the file stream synchronously (before awaiting the DTO) so
    // busboy parts are consumed as they arrive and never drained mid-await.
    const photosPromise = this.storePhotosFromFiles(files$, userId);
    const [dto, photos] = await this.withPhotos(dtoPromise, photosPromise);
    return this.persistCreatedGarment(dto, userId, photos);
  }

  /**
   * Create a garment from a multipart upload, but first check for a likely
   * duplicate in the user's wardrobe.  When one is found and the user hasn't
   * confirmed, the freshly uploaded photos are rolled back and the matched
   * garment is returned so the caller can re-prompt instead of saving.
   */
  async createFromMultipartWithDedup(
    parsedPromise: Promise<{
      dto: CreateGarmentDto;
      confirmDuplicate: boolean;
    }>,
    files$: Observable<MultipartFileStream>,
    userId?: number,
  ): Promise<{
    garment?: Garment;
    duplicate?: Garment;
    dto: CreateGarmentDto;
  }> {
    const photosPromise = this.storePhotosFromFiles(files$, userId);
    const [{ dto, confirmDuplicate }, photos] = await this.withPhotos(
      parsedPromise,
      photosPromise,
    );

    if (!confirmDuplicate) {
      const duplicate = await this.findDuplicate(dto, userId);
      if (duplicate) {
        await this.deleteStoredPhotos(photos);
        return { duplicate, dto };
      }
    }

    const garment = await this.persistCreatedGarment(dto, userId, photos);
    return { garment, dto };
  }

  /**
   * Find an existing garment that looks like a duplicate of the given draft:
   * either the same category + brand + colour + size, or a very similar name.
   * Metadata only — no image comparison.
   */
  async findDuplicate(
    dto: CreateGarmentDto,
    userId?: number,
  ): Promise<Garment | null> {
    const garments = await this.garmentRepository.find(this.visibleTo(userId));
    return (
      garments.find(
        (garment) =>
          this.isMetadataMatch(garment, dto) || this.isNameMatch(garment, dto),
      ) ?? null
    );
  }

  private isMetadataMatch(garment: Garment, dto: CreateGarmentDto): boolean {
    const norm = (value?: string) => (value ?? '').trim().toLowerCase();
    if (!norm(dto.category) || norm(garment.category) !== norm(dto.category)) {
      return false;
    }
    // Require at least one distinguishing detail so we don't flag every item
    // that merely shares a category.
    const hasDetail = !!(norm(dto.brand) || norm(dto.color) || norm(dto.size));
    return (
      hasDetail &&
      norm(garment.brand) === norm(dto.brand) &&
      norm(garment.color) === norm(dto.color) &&
      norm(this.normalizeSize(garment.size)) ===
        norm(this.normalizeSize(dto.size))
    );
  }

  private isNameMatch(garment: Garment, dto: CreateGarmentDto): boolean {
    const clean = (value?: string) =>
      (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const a = clean(dto.name);
    const b = clean(garment.name);
    if (!a || !b) return false;
    if (a === b) return true;
    const maxLen = Math.max(a.length, b.length);
    return maxLen >= 4 && this.levenshtein(a, b) / maxLen <= 0.2;
  }

  /** Levenshtein edit distance between two strings (row-rolled DP). */
  private levenshtein(a: string, b: string): number {
    const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const temp = dp[j];
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
        prev = temp;
      }
    }
    return dp[b.length];
  }

  /**
   * Await something alongside a photo upload that has already started. Both are
   * always settled, and photos stored for a request that fails are removed.
   */
  private async withPhotos<T>(
    other: Promise<T>,
    photosPromise: Promise<File[]>,
  ): Promise<[T, File[]]> {
    const [otherResult, photosResult] = await Promise.allSettled([
      other,
      photosPromise,
    ]);
    if (otherResult.status === 'rejected') {
      if (photosResult.status === 'fulfilled') {
        await this.deleteStoredPhotos(photosResult.value);
      }
      throw otherResult.reason;
    }
    if (photosResult.status === 'rejected') throw photosResult.reason;
    return [otherResult.value, photosResult.value];
  }

  /** Delete freshly-stored (not yet garment-linked) photo files after a rollback. */
  private async deleteStoredPhotos(photos: File[]): Promise<void> {
    if (!photos.length) return;
    const em = this.garmentRepository.getEntityManager();
    for (const photo of photos) em.remove(photo);
    await em.flush();
    await this.deletePhysicalVariants(photos.map((photo) => photo.fileName));
  }

  /**
   * Append newly uploaded photos to an existing garment.  If the garment has no
   * cover yet, the first uploaded photo becomes the cover.
   */
  async addPhotos(
    id: number,
    files$: Observable<MultipartFileStream>,
    userId?: number,
  ): Promise<Garment> {
    // Start consuming the upload BEFORE the findOne round-trip (see update()).
    const photosPromise = this.storePhotosFromFiles(files$, userId);
    const [garment, photos] = await this.withPhotos(
      this.findOne(id, userId),
      photosPromise,
    );
    for (const photo of photos) photo.garment = garment;
    if (!garment.photo && photos[0]) garment.photo = photos[0];
    await this.garmentRepository.getEntityManager().flush();
    return garment;
  }

  /**
   * Consume a multipart file stream that may contain several photos, each an
   * original (`photo`/`photo<i>`) optionally paired with a client-generated
   * background-removed variant (`nobgPhoto`/`nobgPhoto<i>`).  Streams are
   * consumed in arrival order; every emitted stream is drained to avoid a
   * busboy deadlock.  Returns the stored cover-capable File rows in slot order.
   */
  private async storePhotosFromFiles(
    files$: Observable<MultipartFileStream>,
    userId?: number,
  ): Promise<File[]> {
    const uuidByIndex = new Map<number, string>();
    const originalByIndex = new Map<number, Promise<File>>();

    const nameForIndex = (index: number): string => {
      let name = uuidByIndex.get(index);
      if (!name) {
        name = `${randomUUID()}.webp`;
        uuidByIndex.set(index, name);
      }
      return name;
    };

    await lastValueFrom(
      files$.pipe(
        mergeMap((stream) => {
          const parsed = this.parsePhotoField(stream.fieldname);
          if (!parsed || parsed.index >= MAX_PHOTOS_PER_GARMENT) {
            stream.resume(); // drain ignored parts so busboy can continue
            return of(undefined);
          }
          const name = nameForIndex(parsed.index);
          if (parsed.isNobg) {
            return from(
              this.fileService.storeNobgVariantFromStream(stream, name),
            );
          }
          const filePromise = this.fileService.storeImageFromFileUpload(
            of(stream),
            userId,
            name,
          );
          originalByIndex.set(parsed.index, filePromise);
          return from(filePromise);
        }),
      ),
      { defaultValue: undefined },
    ).catch(async (err) => {
      // One photo failed: don't leave the others behind without a garment.
      const settled = await Promise.allSettled(originalByIndex.values());
      await this.deleteStoredPhotos(
        settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
      );
      throw err;
    });

    const orderedIndexes = [...originalByIndex.keys()].sort((a, b) => a - b);
    return Promise.all(orderedIndexes.map((i) => originalByIndex.get(i)!));
  }

  /** Parse an upload field name into its photo slot and variant role. */
  private parsePhotoField(fieldname: string): ParsedPhotoField | null {
    const match = /^(nobgPhoto|photo)(\d*)$/.exec(fieldname);
    if (!match) return null;
    return {
      isNobg: match[1] === 'nobgPhoto',
      index: match[2] === '' ? 0 : Number.parseInt(match[2], 10),
    };
  }

  private async persistCreatedGarment(
    dto: CreateGarmentDto,
    userId: number | undefined,
    photos: File[] = [],
  ): Promise<Garment> {
    const cover = photos[0];
    const garment = this.garmentRepository.create({
      name: dto.name,
      category: dto.category,
      brand: dto.brand,
      color: dto.color,
      size: this.normalizeSize(dto.size),
      notes: dto.notes,
      purchasePrice: dto.purchasePrice,
      status: dto.status ?? GarmentStatus.AVAILABLE,
      wishlist: dto.wishlist ?? false,
      shared: dto.shared ?? false,
      tags: dto.tags,
      photo: cover ?? undefined,
    });

    if (userId != null) {
      garment.owner = this.userRepository.getReference(userId, {
        wrapped: true,
      });
    }

    // Owning side of the OneToMany lives on File; set it so every uploaded
    // photo joins the garment's gallery collection.
    for (const photo of photos) photo.garment = garment;

    await this.garmentRepository.getEntityManager().persistAndFlush(garment);
    return garment;
  }

  async findAvailableFilters(userId?: number): Promise<{
    brands: string[];
    sizes: string[];
    categories: string[];
    tags: string[];
  }> {
    const garments = await this.garmentRepository.find(this.visibleTo(userId));

    const brands = [
      ...new Set(garments.map((g) => g.brand).filter(Boolean) as string[]),
    ].sort();
    const allSizes = [
      ...new Set(garments.map((g) => g.size).filter(Boolean) as string[]),
    ];
    const sizes = allSizes.sort((a, b) => {
      const ai = CANONICAL_SIZES.indexOf(a);
      const bi = CANONICAL_SIZES.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });

    const categories = [
      ...new Set(garments.map((g) => g.category).filter(Boolean)),
    ].sort();

    // Collect all tags in use across garments
    const tagSet = new Set<string>();
    for (const g of garments) {
      if (!g.tags) continue;
      for (const cat of TAG_CATEGORIES) {
        for (const t of g.tags[cat] ?? []) tagSet.add(t);
      }
    }
    const tags = [...tagSet].sort();

    return { brands, sizes, categories, tags };
  }

  async update(
    id: number,
    dto: UpdateGarmentDto,
    userId?: number,
  ): Promise<Garment> {
    // Process the file upload BEFORE any async DB operations.
    // The multipart interceptor calls stream.resume() on all file streams before
    // the controller runs. With Postgres, the async findOne() yields the event
    // loop long enough for a resume()'d stream to drain/discard its data. By
    // piping the stream to disk first (synchronous from the stream's perspective)
    // we consume it before any Postgres round-trip can drain it.
    //
    // IMPORTANT: photo$ and nobgPhoto$ must be subscribed concurrently, not
    // sequentially. Both come from the same hot Subject in the multipart
    // interceptor.
    let photo: File | undefined;
    if (dto.photo$) {
      const photoFileName = `${randomUUID()}.webp`;
      const photoPromise = this.fileService.storeImageFromFileUpload(
        dto.photo$,
        userId,
        photoFileName,
      );
      const nobgPromise = this.streamNobgIfPresent(
        dto.nobgPhoto$,
        photoFileName,
      );

      [photo] = await Promise.all([photoPromise, nobgPromise]);
    }

    const garment = await this.findOne(id, userId);

    if (photo) {
      await this.deleteOldPhoto(garment);
      garment.photo = photo;
    }

    this.applyGarmentUpdates(garment, dto);
    // Only the owner decides whether the household sees a garment
    if (dto.shared !== undefined && garment.owner?.id === userId) {
      garment.shared = dto.shared;
    }

    await this.garmentRepository.getEntityManager().flush();
    return garment;
  }

  private applyGarmentUpdates(garment: Garment, dto: UpdateGarmentDto): void {
    if ('name' in dto) garment.name = dto.name;
    garment.category = dto.category ?? garment.category;
    garment.needsDetails = false;
    if (dto.status) garment.status = dto.status;
    if ('wishlist' in dto) garment.wishlist = dto.wishlist ?? false;
    this.applyClearableFields(garment, dto);
  }

  private applyClearableFields(garment: Garment, dto: UpdateGarmentDto): void {
    if ('brand' in dto) garment.brand = dto.brand;
    if ('color' in dto) garment.color = dto.color;
    if ('size' in dto) garment.size = this.normalizeSize(dto.size);
    if ('notes' in dto) garment.notes = dto.notes;
    if ('purchasePrice' in dto) garment.purchasePrice = dto.purchasePrice;
    if ('tags' in dto) garment.tags = dto.tags;
  }

  private async deleteOldPhoto(garment: Garment) {
    const oldFileName = garment.photo?.fileName;
    if (oldFileName) {
      await this.fileService
        .delete(oldFileName)
        .catch((err) => this.logger.warn(err));
      const nobgFileName = this.fileService.nobgFileName(oldFileName);
      await this.fileService
        .delete(nobgFileName)
        .catch((err) => this.logger.warn(err));
    }
  }

  private streamNobgIfPresent(
    nobgPhoto$: UpdateGarmentDto['nobgPhoto$'],
    photoFileName: string,
  ): Promise<void> {
    if (!nobgPhoto$) return Promise.resolve();

    return lastValueFrom(
      nobgPhoto$.pipe(
        mergeMap((fileStream) =>
          this.fileService.storeNobgVariantFromStream(
            fileStream,
            photoFileName,
          ),
        ),
      ),
      { defaultValue: undefined },
    );
  }

  /**
   * Get or create the user's tag configuration.
   * Seeded with DEFAULT_TAGS on first access.
   */
  async getOrCreateTagConfig(userId?: number): Promise<TagConfig> {
    const where = userId != null ? { owner: { id: userId } } : { owner: null };
    let config = await this.tagConfigRepository.findOne(where);
    if (!config) {
      const tags: GarmentTags = {};
      for (const cat of TAG_CATEGORIES) {
        tags[cat] = [...DEFAULT_TAGS[cat]];
      }
      config = this.tagConfigRepository.create({ tags });
      if (userId != null) {
        config.owner = this.userRepository.getReference(userId, {
          wrapped: true,
        });
      }
      await this.tagConfigRepository.getEntityManager().persistAndFlush(config);
    }
    return config;
  }

  /**
   * Save updated tag configuration.
   */
  async saveTagConfig(userId?: number, tags?: GarmentTags): Promise<TagConfig> {
    const config = await this.getOrCreateTagConfig(userId);
    if (tags) config.tags = tags;
    await this.tagConfigRepository.getEntityManager().flush();
    return config;
  }

  /**
   * Get tag suggestions per category from the user's saved config.
   */
  async getTagSuggestions(userId?: number): Promise<Record<string, string[]>> {
    const config = await this.getOrCreateTagConfig(userId);
    const result: Record<string, string[]> = {};
    for (const cat of TAG_CATEGORIES) {
      result[cat] = [...(config.tags?.[cat] ?? [])].sort();
    }
    return result;
  }

  /**
   * Count how many times a garment has been worn, summing scheduled wears
   * (OutfitCalendar with wornAt set) and ad-hoc wear logs.
   */
  async getWearCount(garmentId: number): Promise<number> {
    const { count } = await this.getWearInfo(garmentId);
    return count;
  }

  /**
   * Combined wear info for a garment: total wear count and most recent wear
   * date, across scheduled calendar wears and ad-hoc wear logs.
   */
  async getWearInfo(
    garmentId: number,
  ): Promise<{ count: number; lastWornAt: Date | null }> {
    const [calEntries, logs] = await Promise.all([
      this.calendarRepository.find({
        wornAt: { $ne: null },
        outfit: { garments: { id: garmentId } },
      }),
      this.wearLogRepository.find({ garment: garmentId }),
    ]);
    const dates: Date[] = [
      ...calEntries.map((e) => e.wornAt).filter((d): d is Date => d != null),
      ...logs.map((l) => l.date),
    ];
    const lastWornAt = dates.reduce<Date | null>(
      (max, d) => (max == null || d > max ? d : max),
      null,
    );
    return { count: calEntries.length + logs.length, lastWornAt };
  }

  /**
   * Log that a garment was worn today. Returns true if a new wear was recorded.
   */
  async logWear(garmentId: number, userId?: number): Promise<boolean> {
    const garment = await this.findOne(garmentId, userId);
    return this.recordWear(garment, undefined, userId);
  }

  /**
   * Record a wear for a garment on today's date. Idempotent per calendar day so
   * a double-tap (or the same garment logged via two outfits) won't double-count.
   */
  async recordWear(
    garment: Garment,
    outfit: Outfit | undefined,
    userId?: number,
  ): Promise<boolean> {
    const { start, end } = this.dayRange(new Date());
    const existing = await this.wearLogRepository.findOne({
      garment: garment.id,
      owner: userId ?? null,
      date: { $gte: start, $lt: end },
    });
    if (existing) return false;
    const em = this.wearLogRepository.getEntityManager();
    const log = this.wearLogRepository.create({
      garment,
      outfit,
      date: new Date(),
      owner:
        userId == null
          ? undefined
          : em.getReference(User, userId, { wrapped: true }),
    });
    await em.persistAndFlush(log);
    return true;
  }

  private dayRange(day: Date): { start: Date; end: Date } {
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start, end };
  }

  /**
   * Aggregate wardrobe statistics for the insights dashboard.
   */
  async getStatistics(userId?: number) {
    // Wishlist items aren't owned yet, so they have no value or wear history.
    // Totals cover the person's own garments; shared ones owned by others only
    // appear in "most worn".
    const visible = await this.garmentRepository.find(
      this.withVisibility({ wishlist: false }, userId),
      { populate: ['photo'] },
    );
    const garments = visible.filter(
      (g) => g.owner == null || g.owner.id === userId,
    );
    const garmentById = new Map(visible.map((g) => [g.id, g]));

    const totalGarments = garments.length;
    const totalValue = garments.reduce(
      (sum, g) => sum + (g.purchasePrice ?? 0),
      0,
    );

    // Category breakdown
    const categoryMap = this.countGarmentValues(garments, (g) => g.category);
    const categoryBreakdown = [...categoryMap.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    // Color distribution
    const colorMap = this.countGarmentValues(garments, (g) => g.color);
    const colorDistribution = [...colorMap.entries()]
      .map(([color, count]) => ({ color, count }))
      .sort((a, b) => b.count - a.count);

    // Worn data from calendar
    const calWhere =
      userId != null ? { owner: { id: userId } } : { owner: null };
    const calEntries = await this.calendarRepository.find(
      { ...calWhere, wornAt: { $ne: null } },
      { populate: ['outfit', 'outfit.garments'] },
    );

    // Count wears per garment
    const garmentWearMap = this.garmentWearCounts(calEntries);

    // Fold in ad-hoc wear logs (garment/outfit wears not on the calendar)
    const wearLogs = await this.wearLogRepository.find(calWhere);
    for (const log of wearLogs) {
      const gid = log.garment.id;
      garmentWearMap.set(gid, (garmentWearMap.get(gid) ?? 0) + 1);
    }

    // Most worn garments (top 5)
    const mostWorn = [...garmentWearMap.entries()]
      .filter(([id]) => garmentById.has(id))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, wearCount]) => {
        const g = garmentById.get(id);
        return {
          id,
          name: g?.name || g?.category,
          category: g?.category ?? '',
          wearCount,
          photo: g?.photo?.fileName ?? null,
        };
      });

    // Wears by other profiles count towards a garment's value too
    const allWears = garments.some((g) => g.shared)
      ? await this.getWearCountsForGarments(garments)
      : garmentWearMap;

    // Never worn garments
    const wornGarmentIds = new Set(allWears.keys());
    const neverWorn = garments.filter((g) => !wornGarmentIds.has(g.id)).length;

    // Cost per wear (top 5 best value)
    const costPerWearItems = garments
      .filter((g) => g.purchasePrice && allWears.has(g.id))
      .map((g) => ({
        id: g.id,
        name: g.name || g.category,
        costPerWear: g.purchasePrice! / allWears.get(g.id)!,
        wearCount: allWears.get(g.id)!,
        purchasePrice: g.purchasePrice!,
        photo: g.photo?.fileName ?? null,
      }))
      .sort((a, b) => a.costPerWear - b.costPerWear)
      .slice(0, 5);

    // Wears this month
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const wearsThisMonth =
      calEntries.filter((e) => e.wornAt! >= monthStart).length +
      wearLogs.filter((l) => l.date >= monthStart).length;

    return {
      totalGarments,
      totalValue,
      categoryBreakdown,
      colorDistribution,
      mostWorn,
      neverWorn,
      costPerWearItems,
      wearsThisMonth,
      totalWears: calEntries.length + wearLogs.length,
    };
  }

  private countGarmentValues(
    garments: Garment[],
    getValue: (garment: Garment) => string | undefined,
  ): Map<string, number> {
    const counts = new Map<string, number>();
    for (const garment of garments) {
      const value = getValue(garment);
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return counts;
  }

  private garmentWearCounts(entries: OutfitCalendar[]): Map<number, number> {
    const counts = new Map<number, number>();
    for (const entry of entries) {
      for (const garment of entry.outfit.unwrap().garments.getItems()) {
        counts.set(garment.id, (counts.get(garment.id) ?? 0) + 1);
      }
    }
    return counts;
  }

  async remove(id: number, userId?: number): Promise<void> {
    const garment = await this.findOneOwned(id, userId);
    const files = this.collectGarmentFiles(garment);
    const fileNames = files.map((file) => file.fileName);
    const em = this.garmentRepository.getEntityManager();

    // Break the garment -> cover FK first so the circular reference between
    // garment.photo_id and file.garment_id doesn't block the delete ordering.
    garment.photo = undefined;
    await em.flush();

    for (const file of files) em.remove(file);
    await em.removeAndFlush(garment);

    await this.deletePhysicalVariants(fileNames);
  }

  /** All distinct File rows attached to a garment (cover + gallery photos). */
  private collectGarmentFiles(garment: Garment): File[] {
    const files: File[] = [];
    const seen = new Set<number>();
    const add = (file?: File) => {
      if (file && !seen.has(file.id)) {
        seen.add(file.id);
        files.push(file);
      }
    };
    add(garment.photo);
    if (garment.photos.isInitialized()) {
      for (const file of garment.photos.getItems()) add(file);
    }
    return files;
  }

  /**
   * The garment's gallery: every distinct photo with the cover first, so the
   * detail view can render a carousel and mark the current cover.
   */
  buildGallery(garment: Garment): File[] {
    return this.collectGarmentFiles(garment);
  }

  /** Delete a stored image plus its derived nobg and thumbnail variants. */
  private async deletePhysicalVariants(fileNames: string[]): Promise<void> {
    for (const fileName of fileNames) {
      for (const name of [
        fileName,
        this.fileService.nobgFileName(fileName),
        this.fileService.thumbFileName(fileName),
      ]) {
        await this.fileService
          .delete(name)
          .catch((err) => this.logger.warn(err));
      }
    }
  }

  /** Promote one of a garment's photos to be the cover/primary image. */
  async setCoverPhoto(
    garmentId: number,
    fileId: number,
    userId?: number,
  ): Promise<Garment> {
    const garment = await this.findOne(garmentId, userId);
    const target = this.collectGarmentFiles(garment).find(
      (file) => file.id === fileId,
    );
    if (!target) throw new NotFoundException('Photo not found');
    garment.photo = target;
    await this.garmentRepository.getEntityManager().flush();
    return garment;
  }

  /** Remove a single photo from a garment, reassigning the cover if needed. */
  async deletePhoto(
    garmentId: number,
    fileId: number,
    userId?: number,
  ): Promise<Garment> {
    const garment = await this.findOne(garmentId, userId);
    const files = this.collectGarmentFiles(garment);
    const target = files.find((file) => file.id === fileId);
    if (!target) throw new NotFoundException('Photo not found');

    if (garment.photo?.id === fileId) {
      garment.photo = files.find((file) => file.id !== fileId) ?? undefined;
    }
    if (garment.photos.isInitialized()) garment.photos.remove(target);

    const em = this.garmentRepository.getEntityManager();
    await em.flush(); // persist cover change before deleting the row
    em.remove(target);
    await em.flush();

    await this.deletePhysicalVariants([target.fileName]);
    return garment;
  }

  /**
   * Apply a bulk operation to a selection of garments, scoped to the caller's
   * ownership (auth user, or ownerless garments in no-auth mode).  Returns how
   * many garments were affected.
   */
  async bulkAction(
    ids: number[],
    action: string,
    userId?: number,
    options: BulkActionOptions = {},
  ): Promise<{ affected: number }> {
    if (!ids.length) return { affected: 0 };

    const garments = await this.garmentRepository.find(
      // Shared garments can be edited by anyone but deleted only by their owner
      action === 'delete'
        ? {
            id: { $in: ids },
            owner: userId != null ? { id: userId } : null,
          }
        : this.withVisibility({ id: { $in: ids } }, userId),
      { populate: ['photo', 'photos'] },
    );
    if (!garments.length) return { affected: 0 };

    await this.applyBulkAction(garments, action, options);
    return { affected: garments.length };
  }

  private async applyBulkAction(
    garments: Garment[],
    action: string,
    options: BulkActionOptions,
  ): Promise<void> {
    switch (action) {
      case 'delete':
        await this.bulkDelete(garments);
        return;
      case 'status':
        this.bulkSetStatus(garments, options.value);
        break;
      case 'wishlist_add':
        for (const garment of garments) garment.wishlist = true;
        break;
      case 'wishlist_remove':
        for (const garment of garments) garment.wishlist = false;
        break;
      case 'tag_add':
        this.bulkTag(garments, options, true);
        break;
      case 'tag_remove':
        this.bulkTag(garments, options, false);
        break;
      default:
        throw new BadRequestException(`Unknown bulk action: ${action}`);
    }
    await this.garmentRepository.getEntityManager().flush();
  }

  private bulkSetStatus(garments: Garment[], value?: string): void {
    if (!value || !GARMENT_STATUSES.includes(value as GarmentStatus)) {
      throw new BadRequestException('Invalid status');
    }
    for (const garment of garments) garment.status = value as GarmentStatus;
  }

  private bulkTag(
    garments: Garment[],
    options: BulkActionOptions,
    add: boolean,
  ): void {
    const category = options.tagCategory as TagCategory | undefined;
    const tag = this.normalizeTag(options.tagValue);
    if (!category || !TAG_CATEGORIES.includes(category) || !tag) {
      throw new BadRequestException('Invalid tag');
    }
    for (const garment of garments) {
      const tags: GarmentTags = { ...(garment.tags ?? {}) };
      const current = new Set(tags[category] ?? []);
      if (add) current.add(tag);
      else current.delete(tag);
      if (current.size) tags[category] = [...current];
      else delete tags[category];
      garment.tags = Object.keys(tags).length ? tags : undefined;
    }
  }

  private normalizeTag(value?: string): string | undefined {
    const tag = value?.trim().toLowerCase().replace(/\s+/g, '-');
    return tag ? tag : undefined;
  }

  /** Delete every garment a profile owns, including the stored photos. */
  async removeAllOwnedBy(ownerId: number): Promise<void> {
    const garments = await this.garmentRepository.find(
      { owner: { id: ownerId } },
      { populate: ['photo', 'photos'] },
    );
    if (garments.length) await this.bulkDelete(garments);
  }

  private async bulkDelete(garments: Garment[]): Promise<void> {
    const em = this.garmentRepository.getEntityManager();
    const files: File[] = [];
    for (const garment of garments) {
      files.push(...this.collectGarmentFiles(garment));
      garment.photo = undefined;
    }
    await em.flush(); // clear cover FKs before deleting file rows
    for (const file of files) em.remove(file);
    for (const garment of garments) em.remove(garment);
    await em.flush();
    await this.deletePhysicalVariants(files.map((file) => file.fileName));
  }

  /**
   * Export all wardrobe data (garments, outfits, calendar entries) as JSON.
   */
  async exportData(userId?: number): Promise<WardrobeBackup> {
    const where = userId != null ? { owner: { id: userId } } : { owner: null };

    const garments = await this.garmentRepository.find(where, {
      populate: ['photo', 'photos'],
    });
    const outfits = await this.garmentRepository
      .getEntityManager()
      .getRepository(Outfit)
      .find(where, { populate: ['garments'] });

    const calEntries = await this.calendarRepository.find(where, {
      populate: ['outfit'],
    });

    const collections = await this.garmentRepository
      .getEntityManager()
      .getRepository(Collection)
      .find(where, { populate: ['outfits'] });
    const wearLogs = await this.wearLogRepository.find(where);

    const garmentIndexById = new Map(
      garments.map((garment, index) => [garment.id, index]),
    );
    const outfitIndexById = new Map(
      outfits.map((outfit, index) => [outfit.id, index]),
    );

    return {
      exportedAt: new Date().toISOString(),
      version: 3,
      garments: garments.map((g) => ({
        name: g.name,
        category: g.category,
        color: g.color,
        brand: g.brand,
        size: g.size,
        notes: g.notes,
        purchasePrice: g.purchasePrice,
        status: g.status,
        wishlist: g.wishlist,
        shared: g.shared,
        tags: g.tags,
        photoFileName: g.photo?.fileName,
        photoFileNames: this.buildGallery(g).map((file) => file.fileName),
      })),
      outfits: outfits.map((o) => ({
        name: o.name,
        notes: o.notes,
        slots: (o.slots ?? []).map((slot) => ({
          category: slot.category,
          garmentIndex:
            slot.garmentId == null
              ? null
              : (garmentIndexById.get(slot.garmentId) ?? null),
        })),
      })),
      calendarEntries: calEntries.flatMap((entry) => {
        const outfitIndex = outfitIndexById.get(entry.outfit.unwrap().id);
        if (outfitIndex == null) return [];
        return [
          {
            date: entry.date.toISOString(),
            outfitIndex,
            wornAt: entry.wornAt?.toISOString() ?? null,
            notes: entry.notes,
          },
        ];
      }),
      collections: collections.map((collection) => ({
        name: collection.name,
        description: collection.description,
        outfitIndexes: collection.outfits
          .getItems()
          .map((outfit) => outfitIndexById.get(outfit.id))
          .filter((index): index is number => index != null),
      })),
      wearLogs: wearLogs.flatMap((log) => {
        const garmentIndex = garmentIndexById.get(log.garment.id);
        if (garmentIndex == null) return [];
        return [
          {
            date: log.date.toISOString(),
            garmentIndex,
            outfitIndex: log.outfit
              ? (outfitIndexById.get(log.outfit.id) ?? null)
              : null,
          },
        ];
      }),
    };
  }

  /**
   * Import wardrobe data from a previously exported JSON payload.
   * Creates new garments and outfits (does not merge/deduplicate).
   */
  async importData(
    data: unknown,
    userId?: number,
  ): Promise<{ garments: number; outfits: number; calendarEntries: number }> {
    const backup = parseWardrobeBackup(data);
    const em = this.garmentRepository.getEntityManager();
    const owner =
      userId != null
        ? this.userRepository.getReference(userId, { wrapped: true })
        : undefined;

    // Import garments — track old index → new entity for outfit re-linking
    const garmentMap = new Map<number, Garment>();
    for (const [index, garmentData] of backup.garments.entries()) {
      const garment = this.garmentRepository.create({
        name: garmentData.name,
        category: garmentData.category,
        color: garmentData.color,
        brand: garmentData.brand,
        size: garmentData.size,
        notes: garmentData.notes,
        purchasePrice: garmentData.purchasePrice,
        status: garmentData.status ?? GarmentStatus.AVAILABLE,
        wishlist: garmentData.wishlist ?? false,
        shared: garmentData.shared ?? false,
        tags: garmentData.tags,
        owner,
      });
      em.persist(garment);
      garmentMap.set(index, garment);
    }
    await em.flush();

    await this.relinkImportedPhotos(em, backup, garmentMap, userId);

    // Import outfits
    const outfitRepository = em.getRepository(Outfit);
    const outfitMap = new Map<number, Outfit>();
    for (const [index, outfitData] of backup.outfits.entries()) {
      const linkedGarments: Garment[] = [];
      const slots = outfitData.slots?.map((slot) => {
        const garment =
          slot.garmentIndex == null
            ? undefined
            : garmentMap.get(slot.garmentIndex);
        if (slot.garmentIndex != null && !garment) {
          throw new BadRequestException(
            `Outfit references missing garment index ${slot.garmentIndex}`,
          );
        }
        if (garment && !linkedGarments.includes(garment)) {
          linkedGarments.push(garment);
        }
        return {
          category: slot.category,
          garmentId: garment?.id ?? null,
        };
      });

      const outfit = outfitRepository.create({
        name: outfitData.name,
        notes: outfitData.notes,
        slots,
        owner,
      });
      outfit.garments.set(linkedGarments);
      em.persist(outfit);
      outfitMap.set(index, outfit);
    }
    await em.flush();

    let calendarEntryCount = 0;
    for (const entryData of backup.calendarEntries) {
      const outfit = outfitMap.get(entryData.outfitIndex);
      if (!outfit) {
        throw new BadRequestException(
          `Calendar entry references missing outfit index ${entryData.outfitIndex}`,
        );
      }

      const entry = this.calendarRepository.create({
        date: new Date(entryData.date),
        outfit: em.getReference(Outfit, outfit.id, { wrapped: true }),
        owner,
        wornAt: entryData.wornAt ? new Date(entryData.wornAt) : undefined,
        notes: entryData.notes,
      });
      em.persist(entry);
      calendarEntryCount++;
    }

    for (const data of backup.collections ?? []) {
      const collection = em.getRepository(Collection).create({
        name: data.name,
        description: data.description,
        owner,
      });
      collection.outfits.set(
        data.outfitIndexes.map((index) => outfitMap.get(index)!),
      );
      em.persist(collection);
    }

    for (const data of backup.wearLogs ?? []) {
      em.persist(
        this.wearLogRepository.create({
          date: new Date(data.date),
          garment: garmentMap.get(data.garmentIndex)!,
          outfit:
            data.outfitIndex == null
              ? undefined
              : outfitMap.get(data.outfitIndex),
          owner,
        }),
      );
    }
    await em.flush();

    return {
      garments: garmentMap.size,
      outfits: outfitMap.size,
      calendarEntries: calendarEntryCount,
    };
  }

  /**
   * Re-attach photos to freshly imported garments by matching the exported
   * filenames against File rows that already exist and are not yet owned by a
   * garment.  Cross-instance imports (no matching files) are silently skipped.
   */
  private async relinkImportedPhotos(
    em: EntityManager,
    backup: WardrobeBackup,
    garmentMap: Map<number, Garment>,
    userId?: number,
  ): Promise<void> {
    const wanted = new Set<string>();
    for (const garmentData of backup.garments) {
      for (const name of this.backupPhotoNames(garmentData)) wanted.add(name);
    }
    if (wanted.size === 0) return;

    const rows = await em.getRepository(File).find({
      fileName: { $in: [...wanted] },
      garment: null,
      createdBy: userId ?? null,
    });
    // Covers from before multi-photo support have no owning garment recorded,
    // but are still in use and can't be the cover of a second garment.
    const inUse = new Set(
      (
        await this.garmentRepository.find({
          photo: { $in: rows.map((file) => file.id) },
        })
      ).map((garment) => garment.photo?.id),
    );
    const byName = new Map(
      rows
        .filter((file) => !inUse.has(file.id))
        .map((file) => [file.fileName, file]),
    );
    if (byName.size === 0) return;

    for (const [index, garmentData] of backup.garments.entries()) {
      const garment = garmentMap.get(index);
      if (!garment) continue;
      const files = this.backupPhotoNames(garmentData)
        .map((name) => byName.get(name))
        .filter((file): file is File => file != null);
      for (const file of files) {
        file.garment = garment;
        byName.delete(file.fileName); // a photo belongs to one garment only
      }
      garment.photo =
        files.find((file) => file.fileName === garmentData.photoFileName) ??
        files[0] ??
        garment.photo;
    }
    await em.flush();
  }

  /** All distinct photo filenames referenced by a backup garment. */
  private backupPhotoNames(garmentData: BackupGarment): string[] {
    const names = new Set<string>();
    if (garmentData.photoFileName) names.add(garmentData.photoFileName);
    for (const name of garmentData.photoFileNames ?? []) names.add(name);
    return [...names];
  }

  private normalizeSize(input?: string): string | undefined {
    if (!input) return undefined;
    const normalized = input
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '');
    return SIZE_ALIASES[normalized] ?? input.trim();
  }
}
