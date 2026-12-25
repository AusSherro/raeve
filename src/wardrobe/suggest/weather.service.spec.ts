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

    beforeEach(() => {
      fetchMock.mockResolvedValue(
        Response.json({
          results: [
            place('Limpopo', 'South Africa'),
            place('New South Wales', 'Australia', 500),
            place('England', 'United Kingdom', 200),
          ],
        }),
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

    it('returns null when no town matches', async () => {
      expect(await service.findPlace('Newcastle, Peru', 'en')).toBeNull();
    });
  });

  it('works without a forecast, and does not ask again right away', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 429 }));
    const here = { latitude: 1, longitude: 2 };
    expect(await service.today(here)).toBeNull();
    expect(await service.today(here)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
