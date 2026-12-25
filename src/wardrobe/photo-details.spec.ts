import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describePhoto } from './photo-details';
import { PhotoDetailsService } from './photo-details.service';

/** What the image model saw in real photos. */
const seen = JSON.parse(
  readFileSync(join(__dirname, 'photo-details.fixture.json'), 'utf8'),
) as Record<string, number[]>;

const messages = (lang: string) =>
  JSON.parse(
    readFileSync(join(__dirname, `../i18n/${lang}/lang.json`), 'utf8'),
  ) as Record<string, string>;

describe('describePhoto', () => {
  it('recognises garments in real photos', () => {
    expect(describePhoto(seen['black leather jacket'])).toEqual({
      category: 'outerwear',
      type: 'leather_jacket',
      color: 'black',
      pattern: undefined,
    });
    expect(describePhoto(seen['red GAP hoodie'])).toEqual({
      category: 'tops',
      type: 'hoodie',
      color: 'red',
      pattern: 'graphic',
    });
    expect(describePhoto(seen['plaid shirt'])).toMatchObject({
      category: 'tops',
      type: 'shirt',
      color: 'blue',
      pattern: 'check',
    });
  });

  it('says nothing about a photo without clothes', () => {
    expect(describePhoto(seen['plain wall'])).toBeNull();
  });

  it('has a name for every garment and pattern it knows', () => {
    const words = JSON.parse(
      readFileSync(join(process.cwd(), 'models/garment-words.json'), 'utf8'),
    ) as Record<string, { id: string }[]>;
    const keys = [
      ...words.types.map(({ id }) => `GARMENT_TYPE_${id.toUpperCase()}`),
      ...words.patterns
        .filter(({ id }) => id !== 'solid')
        .map(({ id }) => `PATTERN_NAME_${id.toUpperCase()}`),
      ...words.colors.map(({ id }) => `COLOR_${id.toUpperCase()}`),
    ];
    expect(keys.filter((key) => !(key in messages('en')))).toEqual([]);
  });
});

describe('PhotoDetailsService', () => {
  const read = jest.fn();
  const i18n = {
    t: (
      key: string,
      { lang, args = {} }: { lang: string; args?: Record<string, string> },
    ) =>
      messages(lang)[key.replace('lang.', '')].replace(
        /\{(\w+)\}/g,
        (_, name: string) => args[name],
      ),
  };
  const service = new PhotoDetailsService(
    { enabled: true, read } as never,
    i18n as never,
  );
  const photo = Buffer.from('photo');

  it('names a garment in the order of the language', async () => {
    read.mockResolvedValue(seen['red GAP hoodie']);
    expect(await service.suggest(photo, 'en')).toEqual({
      category: 'tops',
      color: 'red',
      name: 'Red graphic hoodie',
    });
    expect((await service.suggest(photo, 'fr'))?.name).toBe(
      'Sweat à capuche, rouge, avec imprimé',
    );
    read.mockResolvedValue(seen['black leather jacket']);
    expect((await service.suggest(photo, 'fr'))?.name).toBe(
      'Veste en cuir, noir',
    );
  });

  it('suggests nothing when the photo cannot be read', async () => {
    read.mockRejectedValue(new Error('offline'));
    expect(await service.suggest(photo, 'en')).toBeNull();
  });
});
