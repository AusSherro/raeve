import sharp from 'sharp';
import type { Garment } from '../../dal/entity/garment.entity';
import type { FileService } from '../../file/file-service.abstract';
import type { PhotoReader } from '../../file/reading/photo-reader';
import { GarmentCategory } from '../garment-category.enum';
import { GarmentColor } from '../garment-color.enum';
import type { GarmentService } from '../garment.service';
import {
  ShopLinkError,
  type ShopLinkService,
} from '../shop-link/shop-link.service';
import { describePiece } from '../suggest/describe-piece';
import { SeenPhotosService } from '../seen-photos.service';
import type { OutfitSuggestionService } from '../suggest/outfit-suggestion.service';
import { ShopCheckService } from './shop-check.service';

const garment = (
  id: number,
  name: string,
  category: GarmentCategory,
  color: GarmentColor,
) => ({ id, name, category, color }) as Garment;

const { TOPS, BOTTOMS } = GarmentCategory;
const { BLUE, BLACK, GREY, BEIGE } = GarmentColor;

describe('ShopCheckService', () => {
  let owned: Garment[];
  const findOne = jest.fn();
  const read = jest.fn();
  const readPhoto = jest.fn();
  const cutOut = jest.fn();
  let service: ShopCheckService;

  beforeEach(() => {
    jest.resetAllMocks();
    owned = [
      garment(1, 'Black jeans', BOTTOMS, BLACK),
      garment(2, 'Grey trousers', BOTTOMS, GREY),
      garment(3, 'Chinos', BOTTOMS, BEIGE),
      garment(4, 'Oxford shirt', TOPS, BLUE),
    ];
    const fileService = { cutOut } as unknown as FileService;
    service = new ShopCheckService(
      { findOne } as unknown as GarmentService,
      {
        loadWardrobe: () =>
          Promise.resolve({
            garments: owned,
            describe: (one: Garment) => describePiece(one, {}, null),
          }),
      } as unknown as OutfitSuggestionService,
      { read, readPhoto } as unknown as ShopLinkService,
      fileService,
      new SeenPhotosService(fileService, { enabled: false } as PhotoReader),
    );
  });

  it('finds the outfits a shop page would add', async () => {
    const photo = await sharp({
      create: { width: 60, height: 60, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    read.mockResolvedValue({
      name: 'Linen Tee',
      category: TOPS,
      color: GarmentColor.WHITE,
      images: ['bad', 'good'],
      shop: 'shop.com',
    });
    readPhoto.mockRejectedValueOnce(new ShopLinkError('noPhoto'));
    readPhoto.mockResolvedValue(photo);
    cutOut.mockResolvedValue(undefined);

    const result = await service.check(undefined, {
      link: 'javascript:alert(1) https://shop.com/tee',
    });
    expect(result.find.url).toBe('https://shop.com/tee');
    expect(result.verdict).toBe('many');
    expect(result.similar).toEqual([]);
    expect(result.outfits).toHaveLength(3);
    expect(result.outfits[0].map(({ id }) => id)).toContain(undefined);
    expect(result.matches).toEqual([{ slot: 'bottom', matching: 3, total: 3 }]);
    expect(cutOut).toHaveBeenCalledWith(photo, ['upper', 'full']);

    const { src } = result.find.photo as { src: string };
    const shown = await service.photo(src.split('/').at(-1)!);
    expect((await sharp(shown).metadata()).format).toBe('webp');
    expect(service.photo('unknown')).toBeUndefined();

    // A correction doesn't bother the shop again.
    const fixed = await service.check(undefined, {
      link: 'javascript:alert(1) https://shop.com/tee',
      name: 'Blue shirt',
      color: BLUE,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(fixed.verdict).toBe('similar');
    expect(fixed.similar).toEqual([owned[3]]);
  });

  it('checks something on the wishlist, but not against itself', async () => {
    const wish = garment(4, 'Oxford shirt', TOPS, BLUE);
    findOne.mockResolvedValue(wish);
    const result = await service.check(7, { garmentId: 4 });
    expect(findOne).toHaveBeenCalledWith(4, 7);
    expect(result.similar).toEqual([]);
    expect(result.verdict).toBe('many');
  });

  it('asks for what it needs', async () => {
    read.mockResolvedValue({ name: 'Mystery', images: [], shop: 'shop.com' });
    expect(await service.check(undefined, { link: 'x.com' })).toMatchObject({
      missing: 'category',
      outfits: [],
    });
    expect(await service.check(undefined, { category: TOPS })).toMatchObject({
      missing: 'color',
      outfits: [],
    });
  });

  it('says so when there is little to compare with', async () => {
    owned = owned.slice(0, 1);
    const result = await service.check(undefined, {
      category: TOPS,
      color: GREY,
    });
    expect(result.verdict).toBe('sparse');
    expect(result.outfits).toHaveLength(1);
  });

  it('tries a link again after a failure', async () => {
    read.mockRejectedValueOnce(new ShopLinkError('slow'));
    await expect(service.check(undefined, { link: 'x.com' })).rejects.toThrow(
      ShopLinkError,
    );
    read.mockResolvedValue({ images: [], category: TOPS, color: BLACK });
    const result = await service.check(undefined, { link: 'x.com' });
    expect(result.verdict).toBe('many');
  });
});
