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
import { GarmentLook } from '../dal/entity/garment-look.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { OutfitRating } from '../dal/entity/outfit-rating.entity';
import { PackingItem } from '../dal/entity/packing-item.entity';
import { PackingList } from '../dal/entity/packing-list.entity';
import { PlannedEvent } from '../dal/entity/planned-event.entity';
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
import { suitablePieces } from './garment-pieces';
import { GarmentStatus, GARMENT_STATUSES } from './garment-status.enum';
import { type GarmentTags, TAG_CATEGORIES, DEFAULT_TAGS } from './garment-tags';
import type { TagCategory } from './garment-tags';
import type { MultipartFileStream } from '@proventuslabs/nestjs-multipart-form';
import { isPileKind } from './pile/pile';
import { visibleGarments, withVisibility } from './garment-visibility';
import { SettingsService } from './settings.service';
import { countWears } from './wears';
import { isDateString } from './local-date';
import {
  backupPhotoNames,
  parseWardrobeBackup,
  type BackupOutfit,
  type BackupPackingItem,
  type BackupRatedPiece,
  type BackupWearLog,
  type WardrobeBackup,
} from './wardrobe-backup';
import { isSameOutfit } from './suggest/taste';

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
  | 'pile'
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

/** What a restore added, and how much of the backup was already there. */
export interface ImportResult {
  garments: number;
  outfits: number;
  calendarEntries: number;
  alreadyPresent: number;
}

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
    private readonly settingsService: SettingsService,
    private readonly profileService: ProfileService,
  ) {}

  /**
   * Garments a person may see and use: their own, plus those other household
   * profiles have shared.  Login accounts never see each other's garments.
   */
  visibleTo(userId?: number): FilterQuery<Garment> {
    return visibleGarments(this.profileService.isEnabled(), userId);
  }

  /** Narrow a filter to what a person may see. */
  withVisibility(
    filters: FilterQuery<Garment>,
    userId?: number,
  ): FilterQuery<Garment> {
    return withVisibility(filters, this.profileService.isEnabled(), userId);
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
      wishlist: this.isWishlist(dto),
      ...(dto.category ? { category: dto.category } : {}),
      ...(dto.color ? { color: dto.color } : {}),
      ...(normalizedSize ? { size: normalizedSize } : {}),
      ...(dto.status ? { status: dto.status } : {}),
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

    const words = dto.keyword?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    if (words.length) {
      garments = garments.filter((garment) => {
        const text = this.searchText(garment);
        return words.every((word) => text.includes(word));
      });
    }

    const sort = dto.sort ?? 'newest';
    return this.applyGarmentSort(garments, sort, userId);
  }

  private isWishlist(dto: SearchGarmentDto): boolean {
    return dto.wishlist === 'true' || dto.wishlist === '1';
  }

  /** How many are on the wishlist while in the wardrobe, and the reverse. */
  async countOtherList(
    userId?: number,
    dto: SearchGarmentDto = {},
  ): Promise<number> {
    return this.garmentRepository.count(
      this.withVisibility({ wishlist: !this.isWishlist(dto) }, userId),
    );
  }

  /** Everything about a garment that a search may match, in lower case. */
  private searchText(garment: Garment): string {
    const { name, brand, category, color, size, fabric, notes, tags } = garment;
    return [name, brand, category, color, size, fabric, notes]
      .concat(Object.values(tags ?? {}).flat())
      .filter(Boolean)
      .join('\n')
      .toLowerCase();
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
    return countWears(calEntries, wearLogs);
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
    return countWears(calEntries, logs);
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
            return from(this.fileService.storeCutoutFromStream(stream, name));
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
    const files = await Promise.all(
      orderedIndexes.map((i) => originalByIndex.get(i)!),
    );
    for (const file of files) this.fileService.startTidying(file.fileName);
    return files;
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
      fabric: dto.fabric,
      notes: dto.notes,
      purchasePrice: dto.purchasePrice,
      purchasedAt: dto.purchasedAt,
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
    this.showSuitablePiece(garment, photos);
    return garment;
  }

  /** In photos of someone wearing clothes, show the piece this garment is. */
  showSuitablePiece(
    garment: Garment,
    photos: File[] = this.collectGarmentFiles(garment),
  ): void {
    const wanted = suitablePieces(garment.category);
    for (const { fileName } of photos) {
      this.fileService
        .preferPieces(fileName, wanted)
        .catch((err) =>
          this.logger.warn(`Kept the piece of ${fileName}: ${String(err)}`),
        );
    }
  }

  /** Make a garment from another piece in a photo of someone's outfit. */
  async createFromWornPhoto(
    fileName: string,
    category: GarmentCategory,
    userId?: number,
  ): Promise<Garment> {
    const newName = `${randomUUID()}.webp`;
    await this.fileService.copyWornPhoto(fileName, newName);
    const em = this.garmentRepository.getEntityManager();
    const photo = em.create(File, {
      fileName: newName,
      createdOn: new Date().toISOString(),
      createdBy:
        userId == null
          ? undefined
          : em.getReference(User, userId, { wrapped: true }),
    });
    return this.persistCreatedGarment({ category }, userId, [photo]);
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
    ].sort((a, b) => a.localeCompare(b));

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

    const { category } = garment;
    this.applyGarmentUpdates(garment, dto);
    // Only the owner decides whether the household sees a garment
    if (dto.shared !== undefined && garment.owner?.id === userId) {
      garment.shared = dto.shared;
    }

    await this.garmentRepository.getEntityManager().flush();
    if (garment.category !== category) this.showSuitablePiece(garment);
    return garment;
  }

  private applyGarmentUpdates(garment: Garment, dto: UpdateGarmentDto): void {
    if ('name' in dto) garment.name = dto.name;
    garment.category = dto.category ?? garment.category;
    garment.needsDetails = false;
    if (dto.status) garment.status = dto.status;
    if ('wishlist' in dto) garment.wishlist = dto.wishlist ?? false;
    if (garment.wishlist) garment.pile = null;
    this.applyClearableFields(garment, dto);
  }

  private applyClearableFields(garment: Garment, dto: UpdateGarmentDto): void {
    if ('brand' in dto) garment.brand = dto.brand;
    if ('color' in dto) garment.color = dto.color;
    if ('size' in dto) garment.size = this.normalizeSize(dto.size);
    if ('fabric' in dto) garment.fabric = dto.fabric;
    if ('notes' in dto) garment.notes = dto.notes;
    if ('purchasePrice' in dto) garment.purchasePrice = dto.purchasePrice;
    if ('purchasedAt' in dto) garment.purchasedAt = dto.purchasedAt;
    if ('tags' in dto) garment.tags = dto.tags;
  }

  private async deleteOldPhoto(garment: Garment) {
    if (garment.photo) {
      await this.deletePhysicalVariants([garment.photo.fileName]);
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
          this.fileService.storeCutoutFromStream(fileStream, photoFileName),
        ),
      ),
      { defaultValue: undefined },
    );
  }

  /** Move a wishlist item into the wardrobe with what it cost and when. */
  async markBought(
    id: number,
    purchase: { price?: number; date?: string },
    userId?: number,
  ): Promise<Garment> {
    const { price, date } = purchase;
    if (price != null && !(Number.isFinite(price) && price >= 0)) {
      throw new BadRequestException('Invalid price');
    }
    if (date && !isDateString(date)) {
      throw new BadRequestException('Invalid date');
    }
    const garment = await this.findOne(id, userId);
    garment.wishlist = false;
    garment.purchasePrice = price ?? garment.purchasePrice;
    garment.purchasedAt = date || garment.purchasedAt;
    await this.garmentRepository.getEntityManager().flush();
    return garment;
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
   * Get tag suggestions per category from the user's saved config, plus any
   * `current` tags missing from it.  A form that left those out would drop
   * them from the garment on save.
   */
  async getTagSuggestions(
    userId?: number,
    current?: GarmentTags,
  ): Promise<Record<string, string[]>> {
    const config = await this.getOrCreateTagConfig(userId);
    const result: Record<string, string[]> = {};
    for (const cat of TAG_CATEGORIES) {
      result[cat] = [
        ...new Set([...(config.tags?.[cat] ?? []), ...(current?.[cat] ?? [])]),
      ].sort();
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
      this.calendarRepository.find(
        { wornAt: { $ne: null }, outfit: { garments: { id: garmentId } } },
        { populate: ['outfit', 'outfit.garments'], populateWhere: 'all' },
      ),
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
    return {
      count: countWears(calEntries, logs).get(garmentId) ?? 0,
      lastWornAt,
    };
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
    const existing = await this.wearLogRepository.findOne({
      ...this.loggedToday(userId),
      garment: garment.id,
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

  /** Which of these garments a person logged today, and from which outfits. */
  async wearToday(
    garmentIds: number[],
    userId?: number,
  ): Promise<{ garmentIds: Set<number>; outfitIds: Set<number> }> {
    const logs = await this.wearLogRepository.find({
      ...this.loggedToday(userId),
      garment: { $in: garmentIds },
    });
    return {
      garmentIds: new Set(logs.map((log) => log.garment.id)),
      outfitIds: new Set(logs.flatMap((log) => log.outfit?.id ?? [])),
    };
  }

  /** Take back today's logged wear of a garment, after a mistaken tap. */
  async undoWear(garmentId: number, userId?: number): Promise<void> {
    const garment = await this.findOne(garmentId, userId);
    await this.wearLogRepository.nativeDelete({
      ...this.loggedToday(userId),
      garment: garment.id,
    });
  }

  /** Take back the wears that logging this outfit today added. */
  async undoOutfitWear(outfit: Outfit, userId?: number): Promise<void> {
    await this.wearLogRepository.nativeDelete({
      ...this.loggedToday(userId),
      outfit: outfit.id,
    });
  }

  private loggedToday(userId?: number) {
    const { start, end } = this.dayRange(new Date());
    return { owner: userId ?? null, date: { $gte: start, $lt: end } };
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

    // Ad-hoc wear logs are garment/outfit wears not on the calendar
    const wearLogs = await this.wearLogRepository.find(calWhere);
    const garmentWearMap = countWears(calEntries, wearLogs);

    // Most worn garments (top 5)
    const mostWorn = [...garmentWearMap.entries()]
      .filter(([id]) => garmentById.has(id))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, wearCount]) => {
        const g = garmentById.get(id);
        return {
          id,
          name: g?.name,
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
        name: g.name,
        category: g.category,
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

  /** Delete a stored image and every version made from it. */
  private async deletePhysicalVariants(fileNames: string[]): Promise<void> {
    for (const fileName of fileNames) {
      for (const name of this.fileService.allVersions(fileName)) {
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

  /** The person's own garments, with every photo loaded. */
  findOwnedWithPhotos(userId?: number): Promise<Garment[]> {
    return this.garmentRepository.find(
      { owner: userId != null ? { id: userId } : null },
      { populate: ['photo', 'photos'] },
    );
  }

  /** One of a garment's photos, checked to belong to it. */
  async findPhoto(
    garmentId: number,
    fileId: number,
    userId?: number,
  ): Promise<File> {
    const garment = await this.findOne(garmentId, userId);
    const file = this.collectGarmentFiles(garment).find(
      ({ id }) => id === fileId,
    );
    if (!file) throw new NotFoundException('Photo not found');
    return file;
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
      // Shared garments can be edited by anyone, but only their owner deletes,
      // sells or donates them
      action === 'delete' || action === 'pile'
        ? {
            id: { $in: ids },
            owner: userId != null ? { id: userId } : null,
            goneAt: null,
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
        for (const garment of garments) {
          garment.wishlist = true;
          garment.pile = null;
        }
        break;
      case 'wishlist_remove':
        for (const garment of garments) garment.wishlist = false;
        break;
      case 'pile':
        this.bulkAddToPile(garments, options.value);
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
    for (const garment of garments) {
      garment.status = value as GarmentStatus;
    }
  }

  private bulkAddToPile(garments: Garment[], value?: string): void {
    if (!isPileKind(value)) throw new BadRequestException('Invalid pile');
    for (const garment of garments) {
      // A wish isn't owned yet
      if (!garment.wishlist) garment.pile = value;
    }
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
    const looks = new Map(
      (
        await this.garmentRepository.getEntityManager().find(GarmentLook, {
          garment: { $in: garments.map((garment) => garment.id) },
        })
      ).map((row) => [row.garment.id, row]),
    );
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
    const wearLogs = await this.wearLogRepository.find(where, {
      populate: ['garment'],
    });
    const tagConfig = await this.tagConfigRepository.findOne(where);
    const packingLists = await this.garmentRepository
      .getEntityManager()
      .getRepository(PackingList)
      .find(where, { populate: ['items', 'items.garment'] });
    const events = await this.garmentRepository
      .getEntityManager()
      .getRepository(PlannedEvent)
      .find(where, { populate: ['outfits'] });
    const settings = await this.settingsService.find(userId);
    const ratings = await this.garmentRepository
      .getEntityManager()
      .find(OutfitRating, where, { orderBy: { ratedAt: 'ASC', id: 'ASC' } });
    const ratedGarments = await this.garmentRepository.find({
      id: {
        $in: ratings.flatMap(({ pieces }) =>
          pieces.flatMap(({ garmentId }) => garmentId ?? []),
        ),
      },
    });

    // Garments that belong to someone else are not part of this person's
    // backup, so outfits, wears, packing lists and ratings refer to them by id.
    const sharedIdById = new Map(
      [
        ...outfits.flatMap((outfit) => outfit.garments.getItems()),
        ...wearLogs.map((log) => log.garment.unwrap()),
        ...packingLists.flatMap((list) =>
          list.items.getItems().flatMap((item) => item.garment ?? []),
        ),
        ...ratedGarments,
      ]
        .filter((garment) => (garment.owner?.id ?? null) !== (userId ?? null))
        .map((garment) => [garment.id, garment.shareableId]),
    );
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
        shareableId: g.shareableId,
        name: g.name,
        category: g.category,
        color: g.color,
        brand: g.brand,
        size: g.size,
        fabric: g.fabric,
        notes: g.notes,
        purchasePrice: g.purchasePrice,
        purchasedAt: g.purchasedAt,
        status: g.status,
        wishlist: g.wishlist,
        pile: g.pile ?? undefined,
        pilePrice: g.pilePrice ?? undefined,
        condition: g.condition ?? undefined,
        listing: g.listing ?? undefined,
        keptAt: g.keptAt?.toISOString(),
        goneAt: g.goneAt?.toISOString(),
        shared: g.shared,
        tags: g.tags,
        photoFileName: g.photo?.fileName,
        photoFileNames: this.buildGallery(g).map((file) => file.fileName),
        // A description of an earlier cover is out of date
        look:
          looks.get(g.id)?.photoFileName === g.photo?.fileName
            ? looks.get(g.id)?.look
            : undefined,
      })),
      outfits: outfits.map((o) => ({
        shareableId: o.shareableId,
        name: o.name,
        notes: o.notes,
        slots: (o.slots ?? []).map((slot) => ({
          category: slot.category,
          garmentIndex:
            slot.garmentId == null
              ? null
              : (garmentIndexById.get(slot.garmentId) ?? null),
          sharedGarmentId:
            slot.garmentId == null
              ? undefined
              : sharedIdById.get(slot.garmentId),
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
        const garmentIndex = garmentIndexById.get(log.garment.id) ?? null;
        const sharedGarmentId = sharedIdById.get(log.garment.id);
        if (garmentIndex == null && !sharedGarmentId) return [];
        return [
          {
            date: log.date.toISOString(),
            garmentIndex,
            sharedGarmentId,
            outfitIndex: log.outfit
              ? (outfitIndexById.get(log.outfit.id) ?? null)
              : null,
          },
        ];
      }),
      packingLists: packingLists.map((list) => ({
        name: list.name,
        startDate: list.startDate,
        endDate: list.endDate,
        notes: list.notes,
        items: list.items.getItems().map((item) => ({
          garmentIndex: item.garment
            ? (garmentIndexById.get(item.garment.id) ?? null)
            : null,
          sharedGarmentId: item.garment
            ? sharedIdById.get(item.garment.id)
            : undefined,
          label: item.label,
          packed: item.packed,
        })),
      })),
      events: events.map((event) => ({
        name: event.name,
        date: event.date,
        kind: event.kind,
        place: event.place,
        notes: event.notes,
        outfitIndexes: event.outfits
          .getItems()
          .map((outfit) => outfitIndexById.get(outfit.id))
          .filter((index): index is number => index != null),
      })),
      ratings: ratings.map(({ liked, ratedAt, pieces }) => ({
        liked,
        ratedAt: ratedAt.toISOString(),
        pieces: pieces.map(({ garmentId, color }) => ({
          garmentIndex: garmentIndexById.get(garmentId ?? 0) ?? null,
          sharedGarmentId: sharedIdById.get(garmentId ?? 0),
          color,
        })),
      })),
      settings: settings
        ? {
            reminderEnabled: settings.reminderEnabled,
            reminderTime: settings.reminderTime,
            reminderTimeZone: settings.reminderTimeZone,
            reminderLocale: settings.reminderLocale,
          }
        : undefined,
      tagConfig: tagConfig?.tags,
    };
  }

  /**
   * The person's own garments that a backup already covers, by backup index.
   * Backups made before ids were included never match.
   */
  async findBackedUpGarments(
    backup: WardrobeBackup,
    userId?: number,
  ): Promise<Map<number, Garment>> {
    return this.matchById(
      backup.garments,
      await this.garmentRepository.find(
        {
          shareableId: { $in: this.backupIds(backup.garments) },
          owner: userId ?? null,
        },
        { populate: ['photo'] },
      ),
    );
  }

  private backupIds(items: { shareableId?: string }[]): string[] {
    return items.flatMap((item) => item.shareableId ?? []);
  }

  private matchById<T extends { shareableId?: string }>(
    items: { shareableId?: string }[],
    existing: T[],
  ): Map<number, T> {
    const byId = new Map(
      existing.map((entity) => [entity.shareableId, entity]),
    );
    const matches = new Map<number, T>();
    for (const [index, item] of items.entries()) {
      const match = item.shareableId ? byId.get(item.shareableId) : undefined;
      if (match) matches.set(index, match);
    }
    return matches;
  }

  /**
   * Import wardrobe data from a previously exported JSON payload.
   *
   * Only adds: garments and outfits that are still in the wardrobe are kept as
   * they are now, and nothing is overwritten or deleted. It either completes
   * or, on any error, leaves the database untouched.
   *
   * `restoredPhotos` maps photo names in the backup to the names of copies
   * already placed in storage. Without it, photos are matched by name.
   */
  async importData(
    data: unknown,
    userId?: number,
    restoredPhotos?: Map<string, string>,
  ): Promise<ImportResult> {
    const backup = parseWardrobeBackup(data);
    return this.garmentRepository
      .getEntityManager()
      .transactional((em) =>
        this.importBackup(em, backup, userId, restoredPhotos),
      );
  }

  private async importBackup(
    em: EntityManager,
    backup: WardrobeBackup,
    userId?: number,
    restoredPhotos?: Map<string, string>,
  ): Promise<ImportResult> {
    const owner =
      userId != null
        ? this.userRepository.getReference(userId, { wrapped: true })
        : undefined;
    const outfitRepository = em.getRepository(Outfit);

    const existingGarments = await this.findBackedUpGarments(backup, userId);
    const existingOutfits = this.matchById(
      backup.outfits,
      await outfitRepository.find(
        {
          shareableId: { $in: this.backupIds(backup.outfits) },
          owner: userId ?? null,
        },
        { populate: ['garments'] },
      ),
    );

    // An id can already belong to someone else's copy of the same garment, for
    // example after restoring one person's backup into another's wardrobe.
    const takenIds = new Set<string | undefined>();
    for (const [repository, items] of [
      [this.garmentRepository, backup.garments],
      [outfitRepository, backup.outfits],
    ] as const) {
      const rows = await (
        repository as EntityRepository<Garment | Outfit>
      ).find({ shareableId: { $in: this.backupIds(items) } });
      for (const row of rows) takenIds.add(row.shareableId);
    }
    const claimId = (id?: string): string | undefined => {
      if (!id || takenIds.has(id)) return undefined;
      takenIds.add(id);
      return id;
    };

    // Import garments — track old index → entity for outfit re-linking
    const newGarments = new Map<number, Garment>();
    for (const [index, garmentData] of backup.garments.entries()) {
      if (existingGarments.has(index)) continue;
      const garment = this.garmentRepository.create({
        shareableId: claimId(garmentData.shareableId),
        name: garmentData.name,
        category: garmentData.category,
        color: garmentData.color,
        brand: garmentData.brand,
        size: garmentData.size,
        fabric: garmentData.fabric,
        notes: garmentData.notes,
        purchasePrice: garmentData.purchasePrice,
        purchasedAt: garmentData.purchasedAt,
        status: garmentData.status ?? GarmentStatus.AVAILABLE,
        wishlist: garmentData.wishlist ?? false,
        pile: garmentData.pile,
        pilePrice: garmentData.pilePrice,
        condition: garmentData.condition,
        listing: garmentData.listing,
        keptAt: garmentData.keptAt ? new Date(garmentData.keptAt) : undefined,
        goneAt: garmentData.goneAt ? new Date(garmentData.goneAt) : undefined,
        shared: garmentData.shared ?? false,
        tags: garmentData.tags,
        owner,
      });
      em.persist(garment);
      newGarments.set(index, garment);
    }
    await em.flush();
    const garmentMap = new Map([...existingGarments, ...newGarments]);
    const sharedGarments = await this.findSharedGarments(backup, userId);

    if (restoredPhotos) {
      await this.attachRestoredPhotos(
        em,
        backup,
        newGarments,
        restoredPhotos,
        userId,
      );
    } else {
      await this.relinkImportedPhotos(em, backup, newGarments, userId);
    }
    this.importLooks(em, backup, newGarments, restoredPhotos);

    // Import outfits
    const newOutfits = new Map<number, Outfit>();
    for (const [index, outfitData] of backup.outfits.entries()) {
      const existing = existingOutfits.get(index);
      if (existing) {
        await this.refillOutfit(existing, outfitData, newGarments);
        continue;
      }
      const linkedGarments: Garment[] = [];
      const slots = outfitData.slots?.map((slot) => {
        const garment = this.resolveGarment(slot, garmentMap, sharedGarments);
        if (garment && !linkedGarments.includes(garment)) {
          linkedGarments.push(garment);
        }
        return {
          category: slot.category,
          garmentId: garment?.id ?? null,
        };
      });

      const outfit = outfitRepository.create({
        shareableId: claimId(outfitData.shareableId),
        name: outfitData.name,
        notes: outfitData.notes,
        slots,
        owner,
      });
      outfit.garments.set(linkedGarments);
      em.persist(outfit);
      newOutfits.set(index, outfit);
    }
    await em.flush();
    const outfitMap = new Map([...existingOutfits, ...newOutfits]);

    const calendarEntryCount = await this.importCalendar(
      em,
      backup,
      outfitMap,
      owner,
    );
    await this.importCollections(em, backup, newOutfits, outfitMap, owner);
    await this.importEvents(em, backup, newOutfits, outfitMap, owner);
    await this.importWearLogs(
      em,
      backup,
      (log) => this.resolveGarment(log, garmentMap, sharedGarments),
      outfitMap,
      owner,
    );
    await this.importPackingLists(
      em,
      backup,
      new Set(newGarments.values()),
      (item) => this.resolveGarment(item, garmentMap, sharedGarments),
      owner,
    );
    await this.importRatings(
      em,
      backup,
      (piece) => this.resolveGarment(piece, garmentMap, sharedGarments),
      owner,
    );
    // Current settings win over the ones in the backup
    if (backup.settings && !(await this.settingsService.find(userId))) {
      await this.settingsService.save(backup.settings, userId);
    }
    await this.importTagConfig(em, backup, owner);
    await em.flush();

    return {
      garments: newGarments.size,
      outfits: newOutfits.size,
      calendarEntries: calendarEntryCount,
      alreadyPresent: existingGarments.size + existingOutfits.size,
    };
  }

  /** Photo descriptions, for garments that got the described cover back. */
  private importLooks(
    em: EntityManager,
    backup: WardrobeBackup,
    garments: Map<number, Garment>,
    restoredPhotos?: Map<string, string>,
  ): void {
    for (const [index, garment] of garments) {
      const { look, photoFileName } = backup.garments[index];
      if (!look || !photoFileName) continue;
      const cover = restoredPhotos
        ? restoredPhotos.get(photoFileName)
        : photoFileName;
      if (!cover || garment.photo?.fileName !== cover) continue;
      em.persist(
        em.create(GarmentLook, { garment, photoFileName: cover, look }),
      );
    }
  }

  /** Garments of other people that the backup uses and this person may see. */
  private async findSharedGarments(
    backup: WardrobeBackup,
    userId?: number,
  ): Promise<Map<string | undefined, Garment>> {
    const ids = [
      ...backup.outfits.flatMap((outfit) => outfit.slots ?? []),
      ...(backup.wearLogs ?? []),
      ...(backup.packingLists ?? []).flatMap((list) => list.items),
      ...(backup.ratings ?? []).flatMap((rating) => rating.pieces),
    ].flatMap((item) => item.sharedGarmentId ?? []);
    if (!ids.length) return new Map();
    const garments = await this.garmentRepository.find(
      this.withVisibility({ shareableId: { $in: ids } }, userId),
    );
    return new Map(garments.map((garment) => [garment.shareableId, garment]));
  }

  private resolveGarment(
    reference: { garmentIndex: number | null; sharedGarmentId?: string },
    garmentMap: Map<number, Garment>,
    sharedGarments: Map<string | undefined, Garment>,
  ): Garment | undefined {
    if (reference.garmentIndex != null) {
      return garmentMap.get(reference.garmentIndex);
    }
    return reference.sharedGarmentId
      ? sharedGarments.get(reference.sharedGarmentId)
      : undefined;
  }

  /**
   * Put restored garments back into an outfit that outlived them. Deleting a
   * garment leaves its id behind in the outfit's slot, so only slots pointing
   * at a garment that no longer exists are filled.
   */
  private async refillOutfit(
    outfit: Outfit,
    outfitData: BackupOutfit,
    newGarments: Map<number, Garment>,
  ): Promise<void> {
    const slots = outfit.slots ?? [];
    const ids = slots.flatMap((slot) => slot.garmentId ?? []);
    if (!ids.length) return;
    const found = await this.garmentRepository.find({ id: { $in: ids } });
    const live = new Set(found.map((garment) => garment.id));

    outfit.slots = slots.map((slot, position) => {
      const saved = outfitData.slots?.[position];
      const garment =
        saved?.garmentIndex != null && saved.category === slot.category
          ? newGarments.get(saved.garmentIndex)
          : undefined;
      if (!garment || slot.garmentId == null || live.has(slot.garmentId)) {
        return slot;
      }
      outfit.garments.add(garment);
      return { ...slot, garmentId: garment.id };
    });
  }

  private async importCalendar(
    em: EntityManager,
    backup: WardrobeBackup,
    outfitMap: Map<number, Outfit>,
    owner?: Garment['owner'],
  ): Promise<number> {
    const key = (outfitId: number, date: Date) =>
      `${outfitId}@${date.toISOString()}`;
    const present = new Set(
      (await this.calendarRepository.find({ owner: owner ?? null })).map(
        (entry) => key(entry.outfit.id, entry.date),
      ),
    );
    let count = 0;
    for (const entryData of backup.calendarEntries) {
      const outfit = outfitMap.get(entryData.outfitIndex)!;
      const date = new Date(entryData.date);
      if (present.has(key(outfit.id, date))) continue;
      em.persist(
        this.calendarRepository.create({
          date,
          outfit: em.getReference(Outfit, outfit.id, { wrapped: true }),
          owner,
          wornAt: entryData.wornAt ? new Date(entryData.wornAt) : undefined,
          notes: entryData.notes,
        }),
      );
      count++;
    }
    return count;
  }

  /** Collections have no id of their own in a backup, so match them by name. */
  private async importCollections(
    em: EntityManager,
    backup: WardrobeBackup,
    newOutfits: Map<number, Outfit>,
    outfitMap: Map<number, Outfit>,
    owner?: Garment['owner'],
  ): Promise<void> {
    if (!backup.collections?.length) return;
    const repository = em.getRepository(Collection);
    const byName = new Map(
      (
        await repository.find(
          { owner: owner ?? null },
          { populate: ['outfits'] },
        )
      ).map((collection) => [collection.name, collection]),
    );
    for (const data of backup.collections) {
      const existing = byName.get(data.name);
      if (existing) {
        existing.outfits.add(
          data.outfitIndexes.flatMap((index) => newOutfits.get(index) ?? []),
        );
        continue;
      }
      const collection = repository.create({
        name: data.name,
        description: data.description,
        owner,
      });
      collection.outfits.set(
        data.outfitIndexes.map((index) => outfitMap.get(index)!),
      );
      em.persist(collection);
    }
  }

  /** Events are matched by name and day, and keep any options added since. */
  private async importEvents(
    em: EntityManager,
    backup: WardrobeBackup,
    newOutfits: Map<number, Outfit>,
    outfitMap: Map<number, Outfit>,
    owner?: Garment['owner'],
  ): Promise<void> {
    if (!backup.events?.length) return;
    const key = ({ name, date }: { name: string; date: string }) =>
      JSON.stringify([name, date]);
    const present = new Map(
      (
        await em.find(
          PlannedEvent,
          { owner: owner ?? null },
          { populate: ['outfits'] },
        )
      ).map((event) => [key(event), event]),
    );
    for (const { outfitIndexes, ...data } of backup.events) {
      const existing = present.get(key(data));
      if (existing) {
        existing.outfits.add(
          outfitIndexes.flatMap((index) => newOutfits.get(index) ?? []),
        );
        continue;
      }
      const event = em.create(PlannedEvent, { ...data, owner });
      event.outfits.set(outfitIndexes.map((index) => outfitMap.get(index)!));
      em.persist(event);
    }
  }

  private async importWearLogs(
    em: EntityManager,
    backup: WardrobeBackup,
    garmentFor: (log: BackupWearLog) => Garment | undefined,
    outfitMap: Map<number, Outfit>,
    owner?: Garment['owner'],
  ): Promise<void> {
    if (!backup.wearLogs?.length) return;
    const key = (garmentId: number, date: Date) =>
      `${garmentId}@${date.toISOString()}`;
    const present = new Set(
      (await this.wearLogRepository.find({ owner: owner ?? null })).map((log) =>
        key(log.garment.id, log.date),
      ),
    );
    for (const data of backup.wearLogs) {
      const garment = garmentFor(data);
      if (!garment) continue; // no longer shared with this person
      const date = new Date(data.date);
      if (present.has(key(garment.id, date))) continue;
      em.persist(
        this.wearLogRepository.create({
          date,
          garment,
          outfit:
            data.outfitIndex == null
              ? undefined
              : outfitMap.get(data.outfitIndex),
          owner,
        }),
      );
    }
  }

  /**
   * Packing lists have no id either, so match them by name and dates. A list
   * that is still there only gets back the garments that were just restored.
   */
  private async importPackingLists(
    em: EntityManager,
    backup: WardrobeBackup,
    newGarments: Set<Garment>,
    garmentFor: (item: BackupPackingItem) => Garment | undefined,
    owner?: Garment['owner'],
  ): Promise<void> {
    if (!backup.packingLists?.length) return;
    const key = (list: {
      name: string;
      startDate?: string;
      endDate?: string;
    }) => JSON.stringify([list.name, list.startDate ?? '', list.endDate ?? '']);
    const present = new Map(
      (
        await em.find(
          PackingList,
          { owner: owner ?? null },
          { populate: ['items'] },
        )
      ).map((list) => [key(list), list]),
    );
    for (const data of backup.packingLists) {
      const existing = present.get(key(data));
      const list =
        existing ??
        em.create(PackingList, {
          name: data.name,
          startDate: data.startDate,
          endDate: data.endDate,
          notes: data.notes,
          owner,
        });
      em.persist(list);
      const listed = new Set(
        list.items.getItems().map((item) => item.garment?.id),
      );
      for (const item of data.items) {
        const garment = garmentFor(item);
        if (garment ? listed.has(garment.id) : !item.label) continue;
        if (existing && !(garment && newGarments.has(garment))) continue;
        listed.add(garment?.id);
        em.persist(
          em.create(PackingItem, {
            list,
            garment,
            label: garment ? undefined : item.label,
            // A garment that has left the suitcase since stays out of it
            packed:
              item.packed &&
              (!garment || garment.status === GarmentStatus.PACKED),
          }),
        );
      }
    }
  }

  /**
   * Ratings are matched by when they were made. One that is still there only
   * gets back links to garments that were deleted and have now returned.
   */
  private async importRatings(
    em: EntityManager,
    backup: WardrobeBackup,
    garmentFor: (piece: BackupRatedPiece) => Garment | undefined,
    owner?: Garment['owner'],
  ): Promise<void> {
    if (!backup.ratings?.length) return;
    const existing = await em.find(OutfitRating, { owner: owner ?? null });
    const byTime = new Map(existing.map((one) => [+one.ratedAt, one]));
    for (const { liked, ratedAt, pieces: saved } of backup.ratings) {
      const pieces = saved.map((piece) => ({
        garmentId: garmentFor(piece)?.id ?? null,
        color: piece.color,
      }));
      const present = byTime.get(+new Date(ratedAt));
      if (present) {
        if (pieces.every(({ garmentId }) => garmentId != null)) {
          present.pieces = pieces;
        }
        continue;
      }
      // An opinion given since the backup wins.
      if (existing.some((one) => isSameOutfit(one.pieces, pieces))) continue;
      em.persist(
        em.create(OutfitRating, {
          owner,
          liked,
          ratedAt: new Date(ratedAt),
          pieces,
        }),
      );
    }
  }

  /** Bring back custom tags without dropping any added since the backup. */
  private async importTagConfig(
    em: EntityManager,
    backup: WardrobeBackup,
    owner?: Garment['owner'],
  ): Promise<void> {
    if (!backup.tagConfig) return;
    const config = await this.tagConfigRepository.findOne({
      owner: owner ?? null,
    });
    if (!config) {
      em.persist(
        this.tagConfigRepository.create({ tags: backup.tagConfig, owner }),
      );
      return;
    }
    const tags: GarmentTags = {};
    for (const cat of TAG_CATEGORIES) {
      const merged = new Set([
        ...(config.tags?.[cat] ?? []),
        ...(backup.tagConfig[cat] ?? []),
      ]);
      if (merged.size) tags[cat] = [...merged];
    }
    config.tags = tags;
  }

  /** Create file rows for photos a backup brought along, and link them. */
  private async attachRestoredPhotos(
    em: EntityManager,
    backup: WardrobeBackup,
    garments: Map<number, Garment>,
    restoredPhotos: Map<string, string>,
    userId?: number,
  ): Promise<void> {
    const createdOn = new Date().toISOString();
    const unused = new Map(restoredPhotos);
    for (const [index, garment] of garments) {
      for (const name of backupPhotoNames(backup.garments[index])) {
        const fileName = unused.get(name);
        if (!fileName) continue;
        unused.delete(name); // a photo belongs to one garment only
        const file = em.getRepository(File).create({
          fileName,
          createdOn,
          createdBy:
            userId == null
              ? undefined
              : em.getReference(User, userId, { wrapped: true }),
          garment,
        });
        em.persist(file);
        garment.photo ??= file; // the cover comes first
      }
    }
    await em.flush();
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
      for (const name of backupPhotoNames(garmentData)) wanted.add(name);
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
      const files = backupPhotoNames(garmentData)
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

  private normalizeSize(input?: string): string | undefined {
    if (!input) return undefined;
    const normalized = input
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '');
    return SIZE_ALIASES[normalized] ?? input.trim();
  }
}
