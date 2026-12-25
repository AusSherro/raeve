import { BadRequestException } from '@nestjs/common';
import { EMPTY } from 'rxjs';
import sharp from 'sharp';
import type { Garment } from '../dal/entity/garment.entity';
import { BulkAddService } from './bulk-add.service';
import { GarmentColor } from './garment-color.enum';

describe('BulkAddService', () => {
  const flush = jest.fn();
  const nativeUpdate = jest.fn();
  const repository = {
    find: jest.fn(),
    count: jest.fn(),
    getEntityManager: () => ({ flush, fork: () => ({ nativeUpdate }) }),
  };
  const garmentService = {
    showSuitablePiece: jest.fn(),
    createFromMultipartWithDedup: jest.fn(),
    createFromWornPhoto: jest.fn(),
    remove: jest.fn(),
  };
  const fileService = {
    getBufferPreferNobg: jest.fn(),
    tidy: jest.fn(),
    getPhotoToPress: jest.fn(),
    getOriginal: jest.fn(),
    getPiece: jest.fn(),
    wornPieces: jest.fn(),
    showPiece: jest.fn(),
  };
  const photoDetailsService = { suggest: jest.fn() };
  const service = new BulkAddService(
    repository as never,
    garmentService as never,
    fileService as never,
    photoDetailsService as never,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    fileService.tidy.mockResolvedValue(undefined);
  });

  /** Photos are looked at in the background, after the upload is answered. */
  const settled = async () => {
    while (service.isReading(1)) await new Promise(setImmediate);
  };
  // Otherwise one test's background work would show up in the next.
  afterEach(settled);

  const saved = (extra: object = {}) =>
    ({
      id: 1,
      category: 'other',
      photo: { fileName: 'a.webp' },
      ...extra,
    }) as unknown as Garment;

  it('saves a photo as an unreviewed garment with its main colour', async () => {
    garmentService.createFromMultipartWithDedup.mockResolvedValue({
      garment: saved(),
    });
    fileService.getBufferPreferNobg.mockResolvedValue(
      await sharp({
        create: { width: 50, height: 50, channels: 3, background: '#c01818' },
      })
        .png()
        .toBuffer(),
    );

    const garment = await service.addFromPhoto(
      Promise.resolve(undefined),
      EMPTY,
      'en',
      7,
    );

    expect(garment.needsDetails).toBe(true);
    expect(garment.color).toBe(GarmentColor.RED);
    const [parsed, , userId] = garmentService.createFromMultipartWithDedup.mock
      .calls[0] as [Promise<unknown>, unknown, number];
    expect(await parsed).toEqual({
      dto: { category: 'other' },
      confirmDuplicate: true,
    });
    expect(userId).toBe(7);
  });

  it('keeps the garment when its colour cannot be read', async () => {
    garmentService.createFromMultipartWithDedup.mockResolvedValue({
      garment: saved(),
    });
    fileService.getBufferPreferNobg.mockResolvedValue(Buffer.from('nope'));

    const garment = await service.addFromPhoto(
      Promise.resolve('tops'),
      EMPTY,
      'en',
    );

    expect(garment.color).toBeUndefined();
    expect(garment.needsDetails).toBe(true);
  });

  describe('once the photo has been looked at', () => {
    const add = async (category?: string) => {
      garmentService.createFromMultipartWithDedup.mockResolvedValue({
        garment: saved({ category: category ?? 'other' }),
      });
      fileService.getOriginal.mockResolvedValue(Buffer.from('photo'));
      photoDetailsService.suggest.mockResolvedValue({
        name: 'Red hoodie',
        category: 'tops',
        color: 'red',
      });
      await service.addFromPhoto(Promise.resolve(category), EMPTY, 'en');
      expect(service.isReading(1)).toBe(true);
      await settled();
      return nativeUpdate.mock.calls.map(
        ([, where, change]: [unknown, unknown, unknown]) => [where, change],
      );
    };
    const unreviewed = { id: 1, needsDetails: true };

    it('fills in only what nobody has filled in yet', async () => {
      expect(await add()).toEqual([
        [{ ...unreviewed, category: 'other' }, { category: 'tops' }],
        [{ ...unreviewed, name: null }, { name: 'Red hoodie' }],
        [
          { ...unreviewed, $or: [{ color: null }, { color: null }] },
          { color: 'red' },
        ],
      ]);
    });

    it('keeps a category chosen for the whole batch', async () => {
      const changes = await add('Gym clothes');
      expect(changes.map(([, change]) => change)).toEqual([
        { name: 'Red hoodie' },
        { color: 'red' },
      ]);
    });
  });

  it('ignores a name that contradicts which piece it is', async () => {
    fileService.getPiece.mockResolvedValue('upper');
    fileService.wornPieces.mockResolvedValue(['upper', 'lower', 'shoes']);
    fileService.showPiece.mockResolvedValue(undefined);
    fileService.getPhotoToPress.mockResolvedValue(Buffer.from('photo'));
    photoDetailsService.suggest.mockResolvedValue({
      name: 'Grey heels',
      category: 'footwear',
      color: 'grey',
    });
    garmentService.createFromWornPhoto.mockImplementation(
      (_photo: string, category: string) =>
        Promise.resolve(
          saved({ id: category === 'bottoms' ? 1 : 2, category }),
        ),
    );
    expect(await service.addOtherPieces('a.webp', 'en')).toBe(2);
    await settled();

    const changes = (id: number) =>
      nativeUpdate.mock.calls
        .filter(([, where]) => (where as { id: number }).id === id)
        .map(([, , change]) => change as unknown);
    expect(changes(1)).toEqual([{ category: 'bottoms' }, { color: 'grey' }]);
    expect(changes(2)).toEqual([
      { category: 'footwear' },
      { name: 'Grey heels' },
      { color: 'grey' },
    ]);
  });

  it('rejects an upload with no photo and leaves nothing behind', async () => {
    garmentService.createFromMultipartWithDedup.mockResolvedValue({
      garment: saved({ photo: undefined }),
    });

    await expect(
      service.addFromPhoto(Promise.resolve(undefined), EMPTY, 'en'),
    ).rejects.toThrow(BadRequestException);
    expect(garmentService.remove).toHaveBeenCalledWith(1, undefined);
  });

  it('finishes rows with a category, keeps the rest, and removes marked ones', async () => {
    const done = saved({ id: 1, needsDetails: true });
    const blank = saved({ id: 2, needsDetails: true });
    const removed = saved({ id: 3, needsDetails: true });
    repository.find.mockResolvedValue([done, blank, removed]);

    await service.saveReview(
      [
        { id: 1, name: ' Red shirt ', category: 'tops', color: 'red' },
        { id: 2, name: 'Unsure', category: '', color: 'nonsense' },
        { id: 3, category: 'tops', remove: true },
        { id: 99, category: 'tops', remove: true },
      ],
      7,
    );

    expect(repository.find).toHaveBeenCalledWith(
      expect.objectContaining({ owner: { id: 7 }, needsDetails: true }),
      { populate: ['photo'] },
    );
    expect(done).toMatchObject({
      name: 'Red shirt',
      category: 'tops',
      color: 'red',
      needsDetails: false,
    });
    expect(blank).toMatchObject({
      name: 'Unsure',
      category: 'other',
      color: undefined,
      needsDetails: true,
    });
    expect(garmentService.remove.mock.calls).toEqual([[3, 7]]);
  });
});
