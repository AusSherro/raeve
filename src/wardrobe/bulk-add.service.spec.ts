import { BadRequestException } from '@nestjs/common';
import { EMPTY } from 'rxjs';
import sharp from 'sharp';
import type { Garment } from '../dal/entity/garment.entity';
import { BulkAddService } from './bulk-add.service';
import { GarmentColor } from './garment-color.enum';

describe('BulkAddService', () => {
  const flush = jest.fn();
  const repository = {
    find: jest.fn(),
    count: jest.fn(),
    getEntityManager: () => ({ flush }),
  };
  const garmentService = {
    showSuitablePiece: jest.fn(),
    createFromMultipartWithDedup: jest.fn(),
    remove: jest.fn(),
  };
  const fileService = {
    getBufferPreferNobg: jest.fn(),
    tidy: jest.fn(),
  };
  const service = new BulkAddService(
    repository as never,
    garmentService as never,
    fileService as never,
  );

  beforeEach(() => jest.resetAllMocks());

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

    const garment = await service.addFromPhoto(Promise.resolve('tops'), EMPTY);

    expect(garment.color).toBeUndefined();
    expect(garment.needsDetails).toBe(true);
  });

  it('rejects an upload with no photo and leaves nothing behind', async () => {
    garmentService.createFromMultipartWithDedup.mockResolvedValue({
      garment: saved({ photo: undefined }),
    });

    await expect(
      service.addFromPhoto(Promise.resolve(undefined), EMPTY),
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
