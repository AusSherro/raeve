import sharp from 'sharp';
import type { Garment } from '../../dal/entity/garment.entity';
import type { FileService } from '../../file/file-service.abstract';
import type { PhotoReader } from '../../file/reading/photo-reader';
import { GarmentCategory } from '../garment-category.enum';
import { GarmentColor } from '../garment-color.enum';
import type { PhotoDetailsService } from '../photo-details.service';
import { SeenPhotosService } from '../seen-photos.service';
import { describePiece } from '../suggest/describe-piece';
import type { OutfitSuggestionService } from '../suggest/outfit-suggestion.service';
import type { SuggestionSettingsService } from '../suggest/suggestion-settings.service';
import { RecreateService } from './recreate.service';

const picture = (background: string) =>
  sharp({ create: { width: 80, height: 100, channels: 3, background } })
    .png()
    .toBuffer();
const garment = (id: number, category: GarmentCategory, color: GarmentColor) =>
  ({ id, name: `Garment ${id}`, category, color }) as Garment;

const RACHEL = 7;
const JACOB = 8;

describe('RecreateService', () => {
  const cutOutAll = jest.fn();
  const providerConfig = jest.fn();
  const realFetch = global.fetch;
  const fetchMock = jest.fn();
  let service: RecreateService;

  beforeEach(async () => {
    jest.resetAllMocks();
    global.fetch = fetchMock;
    cutOutAll.mockResolvedValue([
      { piece: 'lower', image: await picture('#1c1c1c') },
      { piece: 'upper', image: await picture('#c0272d') },
    ]);
    const fileService = { cutOutAll } as unknown as FileService;
    const garments = [
      garment(1, GarmentCategory.TOPS, GarmentColor.RED),
      garment(2, GarmentCategory.TOPS, GarmentColor.GREEN),
      garment(3, GarmentCategory.BOTTOMS, GarmentColor.BLACK),
    ];
    service = new RecreateService(
      fileService,
      { nameFor: () => undefined } as unknown as PhotoDetailsService,
      new SeenPhotosService(fileService, { enabled: false } as PhotoReader),
      {
        loadWardrobe: () =>
          Promise.resolve({
            garments,
            describe: (one: Garment) => describePiece(one, {}, null),
          }),
      } as unknown as OutfitSuggestionService,
      {
        get: () => Promise.resolve({}),
        providerConfig,
      } as unknown as SuggestionSettingsService,
    );
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('puts the look together without sending the photo anywhere', async () => {
    const id = await service.start(RACHEL, await picture('#ffffff'), 'en');
    const look = await service.result(id, RACHEL, new Map());
    expect(look?.matches.map(({ chosen }) => chosen?.id)).toEqual([1, 3]);
    expect(look?.asked).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await service.pieceImage(id, 0, RACHEL)).toBeDefined();
  });

  it('keeps a photo to the person who added it', async () => {
    const id = await service.start(RACHEL, await picture('#ffffff'), 'en');
    expect(await service.photo(id, RACHEL)).toBeDefined();
    expect(await service.photo(id, JACOB)).toBeUndefined();
    expect(await service.result(id, JACOB, new Map())).toBeUndefined();
    expect(await service.pieceImage(id, 0, JACOB)).toBeUndefined();
  });

  it('refuses what is not a picture', async () => {
    await expect(
      service.start(RACHEL, Buffer.from('hello'), 'en'),
    ).rejects.toThrow('could not be read');
  });

  describe('with an AI service', () => {
    const answer = (content: unknown) =>
      fetchMock.mockResolvedValue(
        Response.json({
          choices: [{ message: { content: JSON.stringify(content) } }],
        }),
      );

    beforeEach(() =>
      providerConfig.mockReturnValue({
        provider: 'openai',
        model: 'some-model',
        apiKey: 'key',
      }),
    );

    it('uses its answer once asked', async () => {
      answer({
        items: [
          {
            slot: 'top',
            type: 'shirt',
            colors: ['#3F7D4A'],
            pattern: 'plain',
            name: 'Grünes Hemd',
          },
        ],
      });
      const id = await service.start(RACHEL, await picture('#ffffff'), 'de');
      await service.ask(id, RACHEL);
      const look = await service.result(id, RACHEL, new Map());
      expect(look?.asked).toBe(true);
      expect(look?.matches).toHaveLength(1);
      expect(look?.matches[0].worn.name).toBe('Grünes Hemd');
      expect(look?.matches[0].chosen?.id).toBe(2);
      const [[, request]] = fetchMock.mock.calls as [[string, RequestInit]];
      expect(request.body).toContain('German');
    });

    it('falls back to its own answer when the service fails', async () => {
      fetchMock.mockResolvedValue(Response.json({}, { status: 401 }));
      const id = await service.start(RACHEL, await picture('#ffffff'), 'en');
      await service.ask(id, RACHEL);
      const look = await service.result(id, RACHEL, new Map());
      expect(look?.problem).toBe('key');
      expect(look?.asked).toBe(false);
      expect(look?.matches).toHaveLength(2);
    });

    it("won't send someone else's photo", async () => {
      const id = await service.start(RACHEL, await picture('#ffffff'), 'en');
      await service.ask(id, JACOB);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
