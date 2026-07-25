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
});
