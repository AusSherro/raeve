import { Injectable, Logger } from '@nestjs/common';

export interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

/** Today's weather as it feels outside, in °C. */
export interface DayWeather {
  low: number;
  high: number;
  /** Highest chance of rain today, 0 to 100. */
  rainChance: number;
}

interface FoundPlace {
  name: string;
  admin1?: string;
  country?: string;
  country_code?: string;
  population?: number;
  latitude: number;
  longitude: number;
}

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const PLACE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const TIMEOUT_MS = 4000;
const CACHE_MS = 30 * 60_000;
/** After a failure, wait before trying again so pages don't stall. */
const RETRY_MS = 60_000;

/** Weather from Open-Meteo, which needs no account or key. */
@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);
  private readonly cache = new Map<
    string,
    { until: number; weather: DayWeather | null }
  >();

  /** Null when the forecast can't be fetched; suggestions work without it. */
  async today(
    place: Pick<Place, 'latitude' | 'longitude'>,
  ): Promise<DayWeather | null> {
    const key = `${place.latitude},${place.longitude}`;
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.weather;

    let weather: DayWeather | null = null;
    try {
      weather = await this.fetchToday(place);
    } catch (err) {
      this.logger.warn(`Forecast unavailable: ${String(err)}`);
    }
    this.cache.set(key, {
      until: Date.now() + (weather ? CACHE_MS : RETRY_MS),
      weather,
    });
    return weather;
  }

  private async fetchToday(
    place: Pick<Place, 'latitude' | 'longitude'>,
  ): Promise<DayWeather> {
    const query = new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      daily:
        'apparent_temperature_max,apparent_temperature_min,precipitation_probability_max',
      timezone: 'auto',
      forecast_days: '1',
    });
    const body = (await this.getJson(`${FORECAST_URL}?${query}`)) as {
      daily?: Record<string, (number | null)[]>;
    };
    const high = body.daily?.apparent_temperature_max?.[0];
    const low = body.daily?.apparent_temperature_min?.[0];
    if (high == null || low == null) throw new Error('No forecast for today');
    return {
      low: Math.round(low),
      high: Math.round(high),
      rainChance: body.daily?.precipitation_probability_max?.[0] ?? 0,
    };
  }

  /**
   * Look up a town, such as "Newcastle" or "Newcastle, England". Picks the
   * most populated match, since the service's own order can put a tiny place
   * first. Null when there is no match.
   */
  async findPlace(input: string, language: string): Promise<Place | null> {
    const [name, ...areas] = input.split(',').map((part) => part.trim());
    const query = new URLSearchParams({ name, count: '50', language });
    const body = (await this.getJson(`${PLACE_URL}?${query}`)) as {
      results?: FoundPlace[];
    };
    const matches = (body.results ?? []).filter((place) =>
      areas.every((area) => isIn(place, area)),
    );
    if (!matches.length) return null;
    const match = matches.reduce((a, b) =>
      (b.population ?? 0) > (a.population ?? 0) ? b : a,
    );
    return {
      name: [match.name, match.admin1, match.country]
        .filter(Boolean)
        .join(', '),
      latitude: match.latitude,
      longitude: match.longitude,
    };
  }

  private async getJson(url: string): Promise<unknown> {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }
}

function isIn(place: FoundPlace, area: string): boolean {
  const wanted = area.toLowerCase();
  return [place.admin1, place.country, place.country_code].some((part) =>
    part?.toLowerCase().startsWith(wanted),
  );
}
