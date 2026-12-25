import { BadRequestException } from '@nestjs/common';
import Joi from 'joi';
import { GarmentColor } from './garment-color.enum';
import { GarmentStatus, GARMENT_STATUSES } from './garment-status.enum';
import type { GarmentTags } from './garment-tags';

export interface BackupGarment {
  name?: string;
  category: string;
  color?: GarmentColor;
  brand?: string;
  size?: string;
  notes?: string;
  purchasePrice?: number;
  status?: GarmentStatus;
  wishlist?: boolean;
  shared?: boolean;
  tags?: GarmentTags;
  photoFileName?: string;
  photoFileNames?: string[];
}

export interface BackupOutfitSlot {
  category: string;
  garmentIndex: number | null;
}

export interface BackupOutfit {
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
  garmentIndex: number;
  outfitIndex: number | null;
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

// Blank fields are exported as null, so read null as "not set".
const shortText = Joi.string().max(255).allow('').empty(null);
const notes = Joi.string().max(10_000).allow('').empty(null);
const tagValues = Joi.array().items(Joi.string().min(1).max(100)).max(100);
const tags = Joi.object({
  style: tagValues,
  season: tagValues,
  occasion: tagValues,
  silhouette: tagValues,
  colourPalette: tagValues,
})
  .unknown(false)
  .empty(null);

const garment = Joi.object({
  name: shortText,
  category: Joi.string().min(1).max(255).required(),
  color: Joi.string()
    .valid(...Object.values(GarmentColor))
    // Clearing a colour used to store an empty string
    .empty(Joi.valid(null, '')),
  brand: shortText,
  size: shortText,
  notes,
  purchasePrice: Joi.number().min(0).empty(null),
  tags,
  photoFileName: shortText,
}).unknown(false);

const garmentV3 = garment.keys({
  photoFileNames: Joi.array().items(Joi.string().max(255)).max(50),
  status: Joi.string().valid(...GARMENT_STATUSES),
  wishlist: Joi.boolean(),
  shared: Joi.boolean(),
});

const v2Slot = Joi.object({
  category: Joi.string().min(1).max(255).required(),
  garmentIndex: Joi.number().integer().min(0).allow(null).required(),
}).unknown(false);

const v1Slot = Joi.object({
  category: Joi.string().min(1).max(255).required(),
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
        name: Joi.string().max(255).allow('').required(),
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
        garmentIndex: Joi.number().integer().min(0).required(),
        outfitIndex: Joi.number().integer().min(0).allow(null).required(),
      }).unknown(false),
    )
    .max(200_000),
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

const schema = Joi.alternatives().try(v3Schema, v2Schema, v1Schema);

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
  for (const log of backup.wearLogs ?? []) {
    check(log.garmentIndex, backup.garments, 'garment');
    check(log.outfitIndex, backup.outfits, 'outfit');
  }
}

export function parseWardrobeBackup(data: unknown): WardrobeBackup {
  const validationResult: unknown = schema.validate(data, {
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
