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
    service.files.set('a-small.webp', images.photo);
    await service.tidy('a.webp');

    expect(await shown()).toEqual([0, 0, 1]);
    expect(await service.getPhotoStyle('a.webp')).toBe('fresh');
    expect(service.files.get('a.webp')).toBe(images.photo);
    expect(service.files.has('a-small.webp')).toBe(false);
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
    expect(cleaner.clean).toHaveBeenLastCalledWith(
      expect.objectContaining({ cutout: images.cutout }),
    );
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

  describe('with someone wearing the clothes', () => {
    /** A top in the first channel and trousers in the second. */
    const masks = () => square('rgb(200, 100, 0)');

    beforeEach(async () => {
      const worn = { names: ['upper', 'lower'], masks: await masks() };
      cleaner.clean.mockImplementation((job: { piece?: string }) =>
        Promise.resolve(
          job.piece
            ? { cutout: images.cutout, fresh: images.fresh }
            : { cutout: images.photo, fresh: null, worn },
        ),
      );
    });

    it('shows the largest piece and never stores the person cut out', async () => {
      await service.tidy('a.webp');

      expect(await service.wornPieces('a.webp')).toEqual(['upper', 'lower']);
      expect(await service.getPiece('a.webp')).toBe('upper');
      expect(service.files.get('a-cutout.webp')).toEqual(images.cutout);
      expect(await service.cutoutState('a.webp')).toBe('clean');
    });

    it('switches to the piece that suits the garment', async () => {
      service.startTidying('a.webp');
      await service.preferPieces('a.webp', ['lower']);
      expect(await service.getPiece('a.webp')).toBe('lower');

      await service.showPiece('a.webp', 'all');
      expect(await service.getPiece('a.webp')).toBe('all');
      // Chosen by hand, so a new category doesn't change it.
      await service.preferPieces('a.webp', ['upper']);
      expect(await service.getPiece('a.webp')).toBe('all');
    });

    it('keeps the piece when switching versions', async () => {
      await service.tidy('a.webp');
      await service.setPhotoStyle('a.webp', 'original');
      await service.setPhotoStyle('a.webp', 'fresh');
      expect(await service.getPiece('a.webp')).toBe('upper');
    });

    it('sends the cut-out to an AI service even when the original is shown', async () => {
      await service.tidy('a.webp');
      await service.setPhotoStyle('a.webp', 'original');
      expect(await service.getPhotoToRead('a.webp')).toEqual(images.cutout);
    });

    it('looks for new pieces in older photos, but keeps what they show', async () => {
      await service.tidy('a.webp');
      await service.applyDrawnMask('a.webp', await square('white'));
      const fixed = service.files.get('a-cutout.webp');
      service.files.set(
        'a-nobg.webp',
        await sharp(service.files.get('a-nobg.webp'))
          .withExif({
            IFD0: {
              ImageDescription:
                'raeve-photo:fresh raeve-version:2 raeve-piece:lower',
            },
          })
          .toBuffer(),
      );
      const before = await shown();
      expect(await service.wasTidied('a.webp')).toBe(false);
      // Nobody is in it, so an AI service may still have it.
      expect(await service.cutoutState('a.webp')).toBe('clean');

      const more = await sharp(await masks())
        .removeAlpha()
        .extend({ bottom: 8, background: 'rgb(90, 0, 0)' })
        .webp({ lossless: true })
        .toBuffer();
      cleaner.clean.mockResolvedValue({
        cutout: images.photo,
        fresh: null,
        worn: { names: ['upper', 'lower', 'shoes'], masks: more },
      });
      await service.tidy('a.webp');

      expect(await service.wornPieces('a.webp')).toEqual([
        'upper',
        'lower',
        'shoes',
      ]);
      expect(await service.getPiece('a.webp')).toBe('lower');
      expect(await shown()).toEqual(before);
      expect(service.files.get('a-cutout.webp')).toEqual(fixed);
      expect(await service.wasTidied('a.webp')).toBe(true);
    });

    it('starts over when told that no one wears it', async () => {
      await service.tidy('a.webp');
      cleaner.clean.mockResolvedValue({
        cutout: images.cutout,
        fresh: images.fresh,
      });
      service.tidyAgain('a.webp', false);
      await service.tidy('a.webp');

      expect(cleaner.clean).toHaveBeenLastCalledWith(
        expect.objectContaining({ worn: false, cutout: undefined }),
      );
      expect(await service.wornPieces('a.webp')).toEqual([]);
    });
  });

  it('does photos again that an older version cleaned up', async () => {
    service.files.set('a-cutout.webp', images.photo);
    service.files.set(
      'a-nobg.webp',
      await sharp(images.photo)
        .withExif({ IFD0: { ImageDescription: 'raeve-photo:fresh' } })
        .toBuffer(),
    );
    expect(await service.wasTidied('a.webp')).toBe(false);
    expect(await service.cutoutState('a.webp')).toBe('person');

    await service.tidy('a.webp');
    expect(service.files.get('a-cutout.webp')).toEqual(images.cutout);
    expect(await service.wasTidied('a.webp')).toBe(true);
    expect(await service.cutoutState('a.webp')).toBe('clean');
  });

  it('cuts out along a drawn mask, and refuses an empty one', async () => {
    await service.tidy('a.webp');
    const png = (color: string) =>
      sharp({ create: { width: 4, height: 4, channels: 3, background: color } })
        .png()
        .toBuffer();

    await service.applyDrawnMask('a.webp', await png('white'));
    const { channels } = await sharp(
      service.files.get('a-cutout.webp'),
    ).stats();
    expect(channels[0].mean).toBeGreaterThan(200);

    await expect(
      service.applyDrawnMask('a.webp', await png('black')),
    ).rejects.toThrow('Nothing would be left');
    await expect(
      service.applyDrawnMask('a.webp', Buffer.from('not a picture')),
    ).rejects.toThrow('could not be read');
  });

  it('crops the thumbnail to the garment and keeps its detail', async () => {
    const far = (size: number) =>
      sharp({
        create: {
          width: size,
          height: size,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([
          {
            input: {
              create: {
                width: size / 5,
                height: size / 10,
                channels: 4,
                background: 'lime',
              },
            },
            left: size / 2,
            top: size / 4,
          },
        ])
        .webp({ lossless: true })
        .toBuffer();
    cleaner.clean.mockResolvedValue({ cutout: await far(2000), fresh: null });
    await service.tidy('a.webp');
    await service.setPhotoStyle('a.webp', 'cutout');
    service.files.set('a-thumb.webp', images.photo);
    const kept = ['a.webp', 'a-cutout.webp', 'a-nobg.webp'];
    const before = kept.map((name) => service.files.get(name));

    const thumb = await service.getOrCreateThumbnail('a.webp');
    const { width, height } = await sharp(await buffer(thumb!)).metadata();
    // 400 x 200 in the stored cut-out, with a little room around it
    expect(width).toBeGreaterThanOrEqual(400);
    expect(width).toBeLessThan(450);
    expect(height).toBeGreaterThanOrEqual(200);
    expect(height).toBeLessThan(250);
    expect(kept.map((name) => service.files.get(name))).toEqual(before);
    // The one from before this was done goes
    expect(service.files.has('a-thumb.webp')).toBe(false);
  });

  it('keeps a photo with its background whole in the thumbnail', async () => {
    await service.tidy('a.webp');
    await service.setPhotoStyle('a.webp', 'original');
    const thumb = await service.getOrCreateThumbnail('a.webp');
    const { width, height } = await sharp(await buffer(thumb!)).metadata();
    expect([width, height]).toEqual([8, 8]);
  });
});
