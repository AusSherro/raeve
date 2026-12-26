import { readLines } from './page-data';
import { readCare, readFabric } from './read-fabric';

const from = (...lines: string[]) => readFabric(undefined, lines);

describe('readFabric', () => {
  it.each([
    ['100% Linen', '100% Linen'],
    ['Made from 100% organic cotton.', '100% organic cotton'],
    ['55% linen, 45% cotton', '55% linen, 45% cotton'],
    ['Fabric: 80% Merino Wool / 20% Nylon', '80% Merino Wool / 20% Nylon'],
    ['Linen 55%, Cotton 45%', 'Linen 55%, Cotton 45%'],
    [
      '97% recycled polyester and 3% elastane',
      '97% recycled polyester and 3% elastane',
    ],
    ['100% Euroflax Linen', '100% Euroflax Linen'],
    ['55 % lin, 45 % coton', '55 % lin, 45 % coton'],
  ])('finds %j', (line, fabric) => expect(from('Tee', line)).toBe(fabric));

  it('keeps the lining apart', () =>
    expect(
      from('Main: 59% Rayon, 21% Nylon, 20% Linen', 'Lining: 100% Rayon'),
    ).toBe('59% Rayon, 21% Nylon, 20% Linen; Lining: 100% Rayon'));

  it.each([
    'Take 20% off linen',
    'Up to 50% off all cotton shirts',
    '30% wool sale',
    'We are 100% committed to you',
    'Silky smooth',
  ])('finds nothing in %j', (line) => expect(from(line)).toBeUndefined());

  it('reads a value without amounts after its label', () => {
    expect(from('Material', 'Suede', 'Size')).toBe('Suede');
    expect(from('Composition: Cotton blend')).toBe('Cotton blend');
    expect(from('Fabric', 'Read our guide')).toBeUndefined();
  });

  it('prefers amounts to a bare name, and the description to the page', () => {
    expect(readFabric('Cotton', ['98% cotton, 2% elastane'])).toBe(
      '98% cotton, 2% elastane',
    );
    expect(readFabric('Cotton', ['Nice'])).toBe('Cotton');
    expect(readFabric('Blue', ['Nice'])).toBeUndefined();
    expect(readFabric(undefined, ['100% wool'], ['100% silk'])).toBe(
      '100% wool',
    );
  });

  it('stops at one garment', () =>
    expect(from('100% wool', 'You may also like', '100% silk')).toBe(
      '100% wool',
    ));

  it('is quick with awkward text', () => {
    const start = Date.now();
    from('100% a b c d '.repeat(230), '5% cotton '.repeat(290));
    from('1% '.repeat(5_000_000));
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('readCare', () => {
  it('collects washing instructions', () =>
    expect(
      readCare(
        readLines(
          '<p>Soft shirt.</p><ul><li>Cold gentle machine wash</li><li>Do not tumble dry</li><li>Made in Peru</li></ul>',
        ),
      ),
    ).toBe('Cold gentle machine wash\nDo not tumble dry'));

  it('keeps a long list whole', () => {
    const care = [
      'Cold machine wash',
      'Wash garment inside out.',
      'Wash dark colours together',
      'Do not soak',
      'Do not bleach',
      'Do not tumble dry',
      'Dry in shade',
      'Cool iron',
      'Do not dry clean',
    ];
    expect(readCare(['Linen shirt', ...care, 'Delivery'])).toBe(
      care.join('\n'),
    );
  });

  it('leaves out instructions further down the page', () =>
    expect(
      readCare(['Hand wash', 'Reviews', 'Lovely', 'Soft', 'Dry clean only']),
    ).toBe('Hand wash'));

  it('finds none in other text', () =>
    expect(
      readCare(['A washed finish', 'Iron-on badge', 'Mid wash dark denim']),
    ).toBeUndefined());
});
