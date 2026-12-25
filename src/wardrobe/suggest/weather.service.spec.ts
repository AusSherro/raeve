import { WeatherService } from './weather.service';

describe('WeatherService', () => {
  const fetchMock = jest.fn();
  const realFetch = global.fetch;
  let service: WeatherService;

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
    service = new WeatherService();
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  describe('findPlace', () => {
    const place = (admin1: string, country: string, population?: number) => ({
      name: 'Newcastle',
      admin1,
      country,
      population,
      latitude: 1,
      longitude: 2,
    });

    const nsw = place('New South Wales', 'Australia', 500);
    const england = place('England', 'United Kingdom', 200);

    beforeEach(() => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(
          Response.json({
            results: [place('Limpopo', 'South Africa'), nsw, england],
          }),
        ),
      );
    });

    it('picks the largest town, not the first result', async () => {
      const found = await service.findPlace('Newcastle', 'en');
      expect(found?.name).toBe('Newcastle, New South Wales, Australia');
    });

    it('narrows by the region or country typed after a comma', async () => {
      const found = await service.findPlace('Newcastle, england', 'en');
      expect(found?.name).toBe('Newcastle, England, United Kingdom');
      expect(String(fetchMock.mock.calls[0][0])).toContain('name=Newcastle&');
    });

    it.each([
      ['Newcastle, NSW', 'Newcastle, New South Wales, Australia'],
      ['newcastle nsw 2300', 'Newcastle, New South Wales, Australia'],
      ['Newcastle New South Wales', 'Newcastle, New South Wales, Australia'],
      ['Newcastle UK', 'Newcastle, England, United Kingdom'],
    ])('understands "%s"', async (typed, expected) => {
      // Like the real service, which only knows the town's own name
      fetchMock.mockImplementation((url: string) =>
        Promise.resolve(
          Response.json(
            new URL(url).searchParams.get('name')?.toLowerCase() === 'newcastle'
              ? { results: [nsw, england] }
              : {},
          ),
        ),
      );
      expect((await service.findPlace(typed, 'en'))?.name).toBe(expected);
    });

    it('does not guess a town from a postcode', async () => {
      expect(await service.findPlace('2300', 'en')).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns null when no town matches', async () => {
      expect(await service.findPlace('Newcastle, Peru', 'en')).toBeNull();
    });
  });

  it('works without a forecast, and does not ask again right away', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 429 }));
    const here = { latitude: 1, longitude: 2 };
    const busy = { weather: null, problem: 'busy' };
    expect(await service.today(here)).toEqual(busy);
    expect(await service.today(here)).toEqual(busy);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tells an unreachable service from one that answers badly', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await service.today({ latitude: 1, longitude: 2 })).toEqual({
      weather: null,
      problem: 'offline',
    });
  });
});
