import { BadRequestException } from '@nestjs/common';
import Joi from 'joi';
import { GarmentColor } from './garment-color.enum';
import { GarmentStatus, GARMENT_STATUSES } from './garment-status.enum';
import type { GarmentTags } from './garment-tags';
import { isDateString, isTimeZone } from './local-date';
import {
  type Condition,
  CONDITIONS,
  type ListingEdits,
  PILE_KINDS,
  type PileKind,
} from './pile/pile';
import { type GarmentLookData, lookSchema } from './suggest/garment-look';

export interface BackupGarment {
  /** Lets a restore recognise garments that are still in the wardrobe. */
  shareableId?: string;
  name?: string;
  category: string;
  color?: GarmentColor;
  brand?: string;
  size?: string;
  fabric?: string;
  notes?: string;
  purchasePrice?: number;
  purchasedAt?: string;
  status?: GarmentStatus;
  wishlist?: boolean;
  pile?: PileKind;
  pilePrice?: number;
  condition?: Condition;
  listing?: ListingEdits;
  keptAt?: string;
  goneAt?: string;
  shared?: boolean;
  tags?: GarmentTags;
  photoFileName?: string;
  photoFileNames?: string[];
  /** What an AI service saw in the cover photo, so it needn't be paid twice. */
  look?: GarmentLookData;
}

export interface BackupOutfitSlot {
  category: string;
  garmentIndex: number | null;
  /** Set instead of an index when the garment is shared by someone else. */
  sharedGarmentId?: string;
}

export interface BackupOutfit {
  shareableId?: string;
  name?: string;
  notes?: string;
  slots?: BackupOutfitSlot[];
}

export interface BackupCalendarEntry {
  date: string;
  outfitIndex: number;
  wornAt: string | null;
  notes?: string;
}

export interface BackupCollection {
  name: string;
  description?: string;
  outfitIndexes: number[];
}

export interface BackupWearLog {
  date: string;
  garmentIndex: number | null;
  /** Set instead of an index when the garment is shared by someone else. */
  sharedGarmentId?: string;
  outfitIndex: number | null;
}

export interface BackupPackingItem {
  garmentIndex: number | null;
  /** Set instead of an index when the garment is shared by someone else. */
  sharedGarmentId?: string;
  /** Set for items that are not garments. */
  label?: string;
  packed: boolean;
}

export interface BackupPackingList {
  name: string;
  startDate?: string;
  endDate?: string;
  notes?: string;
  items: BackupPackingItem[];
}

export interface BackupEvent {
  name: string;
  date: string;
  kind: string;
  place?: string;
  notes?: string;
  outfitIndexes: number[];
}

export interface BackupRatedPiece {
  garmentIndex: number | null;
  /** Set instead of an index when the garment is shared by someone else. */
  sharedGarmentId?: string;
  color?: GarmentColor;
}

export interface BackupRating {
  liked: boolean;
  ratedAt: string;
  pieces: BackupRatedPiece[];
}

export interface BackupSettings {
  reminderEnabled?: boolean;
  reminderTime?: string;
  reminderTimeZone?: string;
  reminderLocale?: string;
}

export interface WardrobeBackup {
  version: 2 | 3;
  exportedAt: string;
  garments: BackupGarment[];
  outfits: BackupOutfit[];
  calendarEntries: BackupCalendarEntry[];
  /** Absent from backups made before collections and wear logs were included. */
  collections?: BackupCollection[];
  wearLogs?: BackupWearLog[];
  /** Absent from backups made before packing lists were added. */
  packingLists?: BackupPackingList[];
  /** Absent from backups made before events were added. */
  events?: BackupEvent[];
  /** Absent from backups made before suggestions could be rated. */
  ratings?: BackupRating[];
  settings?: BackupSettings;
  /** The tag choices offered on the garment form. */
  tagConfig?: GarmentTags;
}

interface LegacyOutfitSlot {
  category: string;
  garmentId: number | null;
}

interface LegacyBackup {
  version: 1;
  exportedAt: string;
  garments: BackupGarment[];
  outfits: Array<{
    name?: string;
    notes?: string;
    slots?: LegacyOutfitSlot[];
    garmentIds?: number[];
  }>;
  calendarEntries: Array<{
    date: string;
    outfitId: number;
    wornAt: string | null;
    notes?: string;
  }>;
}

// The garment and outfit forms don't limit text, so these limits are generous:
// anything the app let someone save has to be restorable.
// Blank fields are exported as null, so read null as "not set".
const shortText = Joi.string().max(10_000).allow('').empty(null);
const notes = Joi.string().max(100_000).allow('').empty(null);
const tagValues = Joi.array().items(Joi.string().min(1).max(1_000)).max(1_000);
const shareableId = Joi.string().guid().empty(null);
// Written by earlier versions; accepted, but no longer used
const removed = Joi.any().strip();
const day = Joi.string()
  .custom((value: string, helpers) =>
    isDateString(value) ? value : helpers.error('any.invalid'),
  )
  .empty(null);
const tags = Joi.object({
  style: tagValues,
  season: tagValues,
  occasion: tagValues,
  silhouette: tagValues,
  colourPalette: tagValues,
})
  .unknown(false)
  .empty(null);

const moment = Joi.string().isoDate().empty(null);

const garment = Joi.object({
  name: shortText,
  category: Joi.string().min(1).max(10_000).required(),
  color: Joi.string()
    .valid(...Object.values(GarmentColor))
    // Clearing a colour used to store an empty string
    .empty(Joi.valid(null, '')),
  brand: shortText,
  size: shortText,
  notes,
  purchasePrice: Joi.number().empty(null),
  tags,
  photoFileName: shortText,
}).unknown(false);

const garmentV3 = garment.keys({
  shareableId,
  fabric: shortText,
  photoFileNames: Joi.array().items(Joi.string().max(255)).max(1_000),
  purchasedAt: day,
  status: Joi.string().valid(...GARMENT_STATUSES),
  wearsSinceWash: removed,
  wishlist: Joi.boolean(),
  pile: Joi.string()
    .valid(...PILE_KINDS)
    .empty(null),
  pilePrice: Joi.number().min(0).empty(null),
  condition: Joi.string()
    .valid(...CONDITIONS)
    .empty(null),
  listing: Joi.object({ title: shortText, text: notes })
    .unknown(false)
    .empty(null),
  keptAt: moment,
  goneAt: moment,
  shared: Joi.boolean(),
  look: lookSchema.empty(null),
});

const v2Slot = Joi.object({
  category: Joi.string().min(1).max(10_000).required(),
  garmentIndex: Joi.number().integer().min(0).allow(null).required(),
  sharedGarmentId: shareableId,
}).unknown(false);

const v1Slot = Joi.object({
  category: Joi.string().min(1).max(10_000).required(),
  garmentId: Joi.number().integer().min(1).allow(null).required(),
}).unknown(false);

const outfitFields = {
  name: shortText,
  notes,
};

const indexedOutfits = Joi.array()
  .items(
    Joi.object({
      ...outfitFields,
      shareableId,
      slots: Joi.array().items(v2Slot).max(100),
    }).unknown(false),
  )
  .max(10_000)
  .required();

const indexedCalendarEntries = Joi.array()
  .items(
    Joi.object({
      date: Joi.string().isoDate().required(),
      outfitIndex: Joi.number().integer().min(0).required(),
      wornAt: Joi.string().isoDate().allow(null).required(),
      notes,
    }).unknown(false),
  )
  .max(50_000)
  .required();

const v2Schema = Joi.object({
  version: Joi.number().valid(2).required(),
  exportedAt: Joi.string().isoDate().required(),
  garments: Joi.array().items(garment).max(10_000).required(),
  outfits: indexedOutfits,
  calendarEntries: indexedCalendarEntries,
}).unknown(false);

const v3Schema = Joi.object({
  version: Joi.number().valid(3).required(),
  exportedAt: Joi.string().isoDate().required(),
  garments: Joi.array().items(garmentV3).max(10_000).required(),
  outfits: indexedOutfits,
  calendarEntries: indexedCalendarEntries,
  collections: Joi.array()
    .items(
      Joi.object({
        name: Joi.string().max(10_000).allow('').required(),
        description: notes,
        outfitIndexes: Joi.array()
          .items(Joi.number().integer().min(0))
          .max(10_000)
          .required(),
      }).unknown(false),
    )
    .max(10_000),
  wearLogs: Joi.array()
    .items(
      Joi.object({
        date: Joi.string().isoDate().required(),
        garmentIndex: Joi.number().integer().min(0).allow(null).required(),
        sharedGarmentId: shareableId,
        outfitIndex: Joi.number().integer().min(0).allow(null).required(),
      }).unknown(false),
    )
    .max(200_000),
  packingLists: Joi.array()
    .items(
      Joi.object({
        name: Joi.string().max(10_000).required(),
        startDate: day,
        endDate: day,
        notes,
        items: Joi.array()
          .items(
            Joi.object({
              garmentIndex: Joi.number()
                .integer()
                .min(0)
                .allow(null)
                .required(),
              sharedGarmentId: shareableId,
              label: shortText,
              packed: Joi.boolean().required(),
            }).unknown(false),
          )
          .max(10_000)
          .required(),
      }).unknown(false),
    )
    .max(10_000),
  events: Joi.array()
    .items(
      Joi.object({
        name: Joi.string().max(10_000).required(),
        date: day.required(),
        kind: Joi.string().max(255).required(),
        place: shortText,
        notes,
        outfitIndexes: Joi.array()
          .items(Joi.number().integer().min(0))
          .max(10_000)
          .required(),
      }).unknown(false),
    )
    .max(10_000),
  ratings: Joi.array()
    .items(
      Joi.object({
        liked: Joi.boolean().required(),
        ratedAt: Joi.string().isoDate().required(),
        pieces: Joi.array()
          .items(
            Joi.object({
              garmentIndex: Joi.number()
                .integer()
                .min(0)
                .allow(null)
                .required(),
              sharedGarmentId: shareableId,
              color: Joi.string()
                .valid(...Object.values(GarmentColor))
                .empty(null),
            }).unknown(false),
          )
          .max(100)
          .required(),
      }).unknown(false),
    )
    .max(100_000),
  settings: Joi.object({
    laundryRules: removed,
    reminderEnabled: Joi.boolean(),
    reminderTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
    reminderTimeZone: Joi.string().custom((value: string, helpers) =>
      isTimeZone(value) ? value : helpers.error('any.invalid'),
    ),
    reminderLocale: Joi.string().max(35),
  })
    .unknown(false)
    .empty(null),
  tagConfig: tags,
}).unknown(false);

const v1Schema = Joi.object({
  version: Joi.number().valid(1).required(),
  exportedAt: Joi.string().isoDate().required(),
  garments: Joi.array().items(garment).max(10_000).required(),
  outfits: Joi.array()
    .items(
      Joi.object({
        ...outfitFields,
        slots: Joi.array().items(v1Slot).max(100),
        garmentIds: Joi.array().items(Joi.number().integer().min(1)).max(100),
      }).unknown(false),
    )
    .max(10_000)
    .required(),
  calendarEntries: Joi.array()
    .items(
      Joi.object({
        date: Joi.string().isoDate().required(),
        outfitId: Joi.number().integer().min(1).required(),
        wornAt: Joi.string().isoDate().allow(null).required(),
        notes,
      }).unknown(false),
    )
    .max(50_000)
    .required(),
}).unknown(false);

/** Checked against its own version only, so an error names the bad field. */
function schemaFor(data: unknown): Joi.ObjectSchema {
  const version = Number((data as { version?: unknown } | null)?.version);
  if (version === 1) return v1Schema;
  if (version === 2) return v2Schema;
  if (version === 3) return v3Schema;
  throw new BadRequestException('This is not a Raeve backup');
}

/** Check every index up front, so a bad backup is refused before any write. */
function assertReferencesExist(backup: WardrobeBackup): void {
  const check = (index: number | null, list: unknown[], what: string) => {
    if (index != null && index >= list.length) {
      throw new BadRequestException(
        `Backup references missing ${what} index ${index}`,
      );
    }
  };
  for (const outfit of backup.outfits) {
    for (const slot of outfit.slots ?? []) {
      check(slot.garmentIndex, backup.garments, 'garment');
    }
  }
  for (const entry of backup.calendarEntries) {
    check(entry.outfitIndex, backup.outfits, 'outfit');
  }
  for (const collection of backup.collections ?? []) {
    for (const index of collection.outfitIndexes) {
      check(index, backup.outfits, 'outfit');
    }
  }
  for (const event of backup.events ?? []) {
    for (const index of event.outfitIndexes) {
      check(index, backup.outfits, 'outfit');
    }
  }
  for (const log of backup.wearLogs ?? []) {
    check(log.garmentIndex, backup.garments, 'garment');
    check(log.outfitIndex, backup.outfits, 'outfit');
  }
  for (const list of backup.packingLists ?? []) {
    for (const item of list.items) {
      check(item.garmentIndex, backup.garments, 'garment');
    }
  }
  for (const rating of backup.ratings ?? []) {
    for (const piece of rating.pieces) {
      check(piece.garmentIndex, backup.garments, 'garment');
    }
  }
}

export function parseWardrobeBackup(data: unknown): WardrobeBackup {
  const validationResult: unknown = schemaFor(data).validate(data, {
    abortEarly: false,
    convert: true,
  });

  if (typeof validationResult !== 'object' || validationResult == null) {
    throw new BadRequestException('Invalid wardrobe backup');
  }

  const result = validationResult as { error?: unknown; value?: unknown };
  if (result.error) {
    const message =
      result.error instanceof Error
        ? result.error.message
        : 'Invalid wardrobe backup';
    throw new BadRequestException(message);
  }

  const parsed = result.value as WardrobeBackup | LegacyBackup;
  if (parsed.version === 2 || parsed.version === 3) {
    assertReferencesExist(parsed);
    return parsed;
  }

  return {
    version: 2,
    exportedAt: parsed.exportedAt,
    garments: parsed.garments,
    outfits: parsed.outfits.map((outfit) => ({
      name: outfit.name,
      notes: outfit.notes,
      slots: outfit.slots?.map((slot) => ({
        category: slot.category,
        garmentIndex: null,
      })),
    })),
    calendarEntries: [],
  };
}

/** All distinct photo filenames referenced by a backup garment, cover first. */
export function backupPhotoNames(garmentData: BackupGarment): string[] {
  const names = new Set<string>();
  if (garmentData.photoFileName) names.add(garmentData.photoFileName);
  for (const name of garmentData.photoFileNames ?? []) names.add(name);
  return [...names];
}
