import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { Readable } from 'stream';
import { File } from '../dal/entity/file.entity';
import { FileService } from './file-service.abstract';

/** Minimal concrete subclass so the abstract FileService can be unit-tested. */
class TestFileService extends FileService {
  async onModuleInit(): Promise<void> {
    // Skip background-removal model loading in tests.
  }
  storeImageFromFileUpload(): Promise<File> {
    return Promise.resolve({} as File);
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
  deleteById(): Promise<void> {
    return Promise.resolve();
  }
  get(): Promise<Readable | undefined> {
    return Promise.resolve(undefined);
  }
  getByShareableId(): Promise<Readable | undefined> {
    return Promise.resolve(undefined);
  }
  protected store(): Promise<void> {
    return Promise.resolve();
  }
}

describe('FileService.composeShareCard', () => {
  let service: TestFileService;

  beforeEach(() => {
    const config = {
      get: jest.fn((key: string, def?: unknown) =>
        key === 'APP_NAME' ? 'Raeve' : def,
      ),
      getOrThrow: jest.fn((key: string) =>
        key === 'ICON_NAME' ? 'raeve-icon.webp' : undefined,
      ),
    } as unknown as ConfigService;
    service = new TestFileService(config);
  });

  const sampleImage = () =>
    sharp({
      create: {
        width: 400,
        height: 600,
        channels: 4,
        background: { r: 120, g: 60, b: 90, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

  it('renders a 1080x1350 PNG for a single garment', async () => {
    const image = await sampleImage();
    const card = await service.composeShareCard({
      title: 'Black Linen Blazer',
      eyebrow: 'Outerwear',
      subtitle: "Levi's",
      images: [image],
    });
    const meta = await sharp(card).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1350);
  });

  it('renders a collage for multiple garments', async () => {
    const image = await sampleImage();
    const card = await service.composeShareCard({
      title: 'Autumn Layers',
      eyebrow: 'Outfit',
      images: [image, image, image],
    });
    const meta = await sharp(card).metadata();
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1350);
  });

  it('renders a monogram fallback and escapes XML in the title', async () => {
    const card = await service.composeShareCard({
      title: 'A & B <cool> "tee"',
      images: [],
    });
    const meta = await sharp(card).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1350);
  });
});
