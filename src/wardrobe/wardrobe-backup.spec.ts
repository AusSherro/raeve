import { BadRequestException } from '@nestjs/common';
import { parseWardrobeBackup } from './wardrobe-backup';

describe('parseWardrobeBackup', () => {
  it('accepts a complete v2 backup', () => {
    const backup = parseWardrobeBackup({
      version: 2,
      exportedAt: '2026-07-12T00:00:00.000Z',
      garments: [
        {
          name: 'Black blazer',
          category: 'outerwear',
          color: 'black',
          tags: { style: ['formal'] },
        },
      ],
      outfits: [
        {
          name: 'Dinner',
          slots: [{ category: 'outerwear', garmentIndex: 0 }],
        },
      ],
      calendarEntries: [
        {
          date: '2026-07-12T00:00:00.000Z',
          outfitIndex: 0,
          wornAt: null,
        },
      ],
    });

    expect(backup.version).toBe(2);
    expect(backup.outfits[0].slots?.[0].garmentIndex).toBe(0);
    expect(backup.calendarEntries[0].outfitIndex).toBe(0);
  });

  it('accepts a v3 backup with multiple photos per garment', () => {
    const backup = parseWardrobeBackup({
      version: 3,
      exportedAt: '2026-07-25T00:00:00.000Z',
      garments: [
        {
          category: 'tops',
          photoFileName: 'cover.webp',
          photoFileNames: ['cover.webp', 'back.webp', 'detail.webp'],
        },
      ],
      outfits: [],
      calendarEntries: [],
    });

    expect(backup.version).toBe(3);
    expect(backup.garments[0].photoFileNames).toEqual([
      'cover.webp',
      'back.webp',
      'detail.webp',
    ]);
  });

  it('rejects malformed garment and tag data', () => {
    expect(() =>
      parseWardrobeBackup({
        version: 2,
        exportedAt: 'not-a-date',
        garments: [{ category: '', tags: { style: 'formal' } }],
        outfits: [],
        calendarEntries: [],
      }),
    ).toThrow(BadRequestException);
  });

  it('normalizes v1 backups without preserving unverifiable ID links', () => {
    const backup = parseWardrobeBackup({
      version: 1,
      exportedAt: '2026-07-12T00:00:00.000Z',
      garments: [{ category: 'tops' }],
      outfits: [
        {
          name: 'Legacy outfit',
          slots: [{ category: 'tops', garmentId: 42 }],
          garmentIds: [42],
        },
      ],
      calendarEntries: [
        {
          date: '2026-07-12T00:00:00.000Z',
          outfitId: 12,
          wornAt: null,
        },
      ],
    });

    expect(backup.version).toBe(2);
    expect(backup.outfits[0].slots).toEqual([
      { category: 'tops', garmentIndex: null },
    ]);
    expect(backup.calendarEntries).toEqual([]);
  });

  const v3 = (extra: object) => ({
    version: 3,
    exportedAt: '2026-07-25T00:00:00.000Z',
    garments: [],
    outfits: [],
    calendarEntries: [],
    ...extra,
  });

  it('reads the nulls and blank colours that exports contain as unset', () => {
    const backup = parseWardrobeBackup(
      v3({
        garments: [
          {
            name: null,
            category: 'tops',
            color: '',
            brand: null,
            size: null,
            notes: null,
            purchasePrice: null,
            tags: null,
          },
        ],
        outfits: [{ name: null, notes: null, slots: [] }],
      }),
    );
    expect(backup.garments[0]).toEqual({ category: 'tops' });
  });

  it('still accepts backups made while there were laundry rules', () => {
    const backup = parseWardrobeBackup(
      v3({
        garments: [{ category: 'tops', status: 'laundry', wearsSinceWash: 2 }],
        settings: { laundryRules: { tops: 3 }, reminderTime: '06:45' },
      }),
    );
    expect(backup.garments).toEqual([{ category: 'tops', status: 'laundry' }]);
    expect(backup.settings).toEqual({ reminderTime: '06:45' });
  });

  it.each([
    { outfits: [{ slots: [{ category: 'tops', garmentIndex: 3 }] }] },
    { calendarEntries: [{ date: '2026-07-25', outfitIndex: 0, wornAt: null }] },
    { collections: [{ name: 'Trip', outfitIndexes: [0] }] },
    { wearLogs: [{ date: '2026-07-25', garmentIndex: 0, outfitIndex: null }] },
  ])('rejects dangling references before import: %j', (extra) => {
    expect(() => parseWardrobeBackup(v3(extra))).toThrow(/missing/);
  });
});
