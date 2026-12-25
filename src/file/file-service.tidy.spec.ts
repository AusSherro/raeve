import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import sharp from 'sharp';
import type { File } from '../dal/entity/file.entity';
import { PhotoCleaner } from './cleanup/photo-cleaner';
import { FileService } from './file-service.abstract';

jest.mock('./cleanup/photo-cleaner');

class MemoryFileService extends FileService {
  protected readonly storageType = 'local';
  readonly files = new Map<string, Buffer>();

  get(name: string): Promise<Readable> {
    const file = this.files.get(name);
    return file
      ? Promise.resolve(Readable.from([file]))
      : Promise.reject(new NotFoundException());
  }
  protected async store(name: string, stream: Readable): Promise<void> {
    this.files.set(name, await buffer(stream));
  }
  delete(name: string): Promise<void> {
    this.files.delete(name);
    return Promise.resolve();
  }
  storeImageFromFileUpload = (): Promise<File> => Promise.reject(new Error());
  deleteById = (): Promise<void> => Promise.reject(new Error());
  getByShareableId = (): Promise<undefined> => Promise.resolve(undefined);
}

const square = (background: string) =>
  sharp({ create: { width: 8, height: 8, channels: 4, background } })
    .webp({ lossless: true })
    .toBuffer();

describe('FileService photo versions', () => {
  let service: MemoryFileService;
  let cleaner: { whenKnown: jest.Mock; clean: jest.Mock };
  let images: Record<'photo' | 'cutout' | 'fresh', Buffer>;

  beforeEach(async () => {
    jest.clearAllMocks();
    service = new MemoryFileService({
      get: (_name: string, fallback: unknown) => fallback,
    } as unknown as ConfigService);
    service.logger = { warn: jest.fn() } as never;
    cleaner = jest.mocked(PhotoCleaner).mock
      .instances[0] as unknown as typeof cleaner;
    images = {
      photo: await square('red'),
      cutout: await square('lime'),
      fresh: await square('blue'),
    };
    cleaner.whenKnown.mockResolvedValue(true);
    cleaner.clean.mockResolvedValue({
      cutout: images.cutout,
      fresh: images.fresh,
    });
    service.files.set('a.webp', images.photo);
  });

  /** Red, green and blue of the version being shown. */
  const shown = async () => {
    const { data } = await sharp(service.files.get('a-nobg.webp'))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return [...data.subarray(0, 3)].map((value) => (value > 128 ? 1 : 0));
  };

  it('shows the freshened photo and keeps the original', async () => {
    service.files.set('a-thumb.webp', images.photo);
    await service.tidy('a.webp');

    expect(await shown()).toEqual([0, 0, 1]);
    expect(await service.getPhotoStyle('a.webp')).toBe('fresh');
    expect(service.files.get('a.webp')).toBe(images.photo);
    expect(service.files.has('a-thumb.webp')).toBe(false);
  });

  it('switches between versions and back', async () => {
    await service.tidy('a.webp');

    await service.setPhotoStyle('a.webp', 'original');
    expect(await shown()).toEqual([1, 0, 0]);
    expect(await service.getPhotoStyle('a.webp')).toBe('original');

    await service.setPhotoStyle('a.webp', 'cutout');
    expect(await shown()).toEqual([0, 1, 0]);

    await service.setPhotoStyle('a.webp', 'fresh');
    expect(await shown()).toEqual([0, 0, 1]);
    // The cut-out from the first time is used again.
    expect(cleaner.clean.mock.calls[1][1]).toEqual(images.cutout);
  });

  it('shows the photo itself when the cut-out missed the garment', async () => {
    cleaner.clean.mockResolvedValue({ cutout: images.cutout, fresh: null });
    await service.tidy('a.webp');

    expect(await service.getPhotoStyle('a.webp')).toBe('original');
    expect(await service.wasTidied('a.webp')).toBe(true);
  });

  it('starts tidying on first view, and stops trying after a failure', async () => {
    cleaner.clean.mockRejectedValue(new Error('No memory'));

    expect(await service.getOrCreateNobgVariant('a.webp', 'lazy')).toBeNull();
    expect(service.isTidying('a.webp')).toBe(true);
    await service.tidy('a.webp').catch(() => undefined);

    expect(await service.getOrCreateNobgVariant('a.webp', 'lazy')).toBeNull();
    expect(service.isTidying('a.webp')).toBe(false);
    expect(cleaner.clean).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing behind when the photo is deleted meanwhile', async () => {
    cleaner.clean.mockImplementation(() => {
      service.files.clear();
      return Promise.resolve({ cutout: images.cutout, fresh: images.fresh });
    });
    await service.tidy('a.webp');

    expect(service.files.size).toBe(0);
  });

  it('keeps an AI pressed photo as one more version', async () => {
    await service.tidy('a.webp');
    await service.storePressedPhoto('a.webp', images.photo);
    expect(await service.getPhotoStyle('a.webp')).toBe('pressed');

    await service.setPhotoStyle('a.webp', 'original');
    expect(await service.hasPressedPhoto('a.webp')).toBe(true);
    expect(await service.getPhotoToPress('a.webp')).toEqual(images.cutout);
  });
});
