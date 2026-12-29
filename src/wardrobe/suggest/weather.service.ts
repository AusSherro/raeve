import { Injectable, Logger } from '@nestjs/common';

export interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

export type Sky =
  | 'clear'
  | 'partly'
  | 'cloud'
  | 'fog'
  | 'rain'
  | 'snow'
  | 'storm';

/** One day's weather as it feels outside, in °C. */
export interface DayWeather {
  low: number;
  high: number;
  /** Highest chance of rain that day, 0 to 100. */
  rainChance: number;
  /** What the sky does, for the picture. Missing if the service didn't say. */
  sky?: Sky;
}

/** 'busy' is an error from the service, 'offline' is never reaching it. */
export type WeatherProblem = 'busy' | 'offline';

export interface Forecast {
  weather: DayWeather | null;
  /** Why there is no weather. */
  problem?: WeatherProblem;
}

export interface DailyForecast {
  /** By date at the place (YYYY-MM-DD), today first. Empty if unavailable. */
  days: Map<string, DayWeather>;
  problem?: WeatherProblem;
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
/** As far ahead as the service goes. */
const FORECAST_DAYS = 16;
const TIMEOUT_MS = 10_000;
const CACHE_MS = 30 * 60_000;
/** After a failure, wait before trying again so pages don't stall. */
const RETRY_MS = 60_000;
/** "Newcastle New South Wales Australia" is the longest usual form. */
const MAX_AREA_WORDS = 4;
/** Short names that are neither the start of a word nor its initials. */
const SHORT_NAMES: Record<string, string> = {
  qld: 'queensland',
  usa: 'us',
};

/** The service answered, but not with what was asked for. */
class ServiceError extends Error {}

/** Weather from Open-Meteo, which needs no account or key. */
@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);
  private readonly cache = new Map<
    string,
    { until: number; forecast: DailyForecast }
  >();

  /** Never fails: suggestions work without a forecast. */
  async today(place: Pick<Place, 'latitude' | 'longitude'>): Promise<Forecast> {
    const { days, problem } = await this.daily(place);
    const [weather = null] = days.values();
    return problem ? { weather, problem } : { weather };
  }

  /** The days ahead, for planning. Never fails either. */
  async daily(
    place: Pick<Place, 'latitude' | 'longitude'>,
  ): Promise<DailyForecast> {
    const key = `${place.latitude},${place.longitude}`;
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.forecast;

    let forecast: DailyForecast;
    try {
      forecast = { days: await this.fetchDays(place) };
    } catch (err) {
      forecast = { days: new Map(), problem: this.explain('Forecast', err) };
    }
    this.cache.set(key, {
      until: Date.now() + (forecast.problem ? RETRY_MS : CACHE_MS),
      forecast,
    });
    return forecast;
  }

  /** Logs the underlying reason, which fetch hides in `cause`. */
  explain(what: string, err: unknown): WeatherProblem {
    const cause = err instanceof Error ? err.cause : undefined;
    this.logger.warn(
      `${what} unavailable: ${String(err)}${cause ? ` (${describe(cause)})` : ''}`,
    );
    return err instanceof ServiceError ? 'busy' : 'offline';
  }

  private async fetchDays(
    place: Pick<Place, 'latitude' | 'longitude'>,
  ): Promise<Map<string, DayWeather>> {
    const query = new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      daily:
        'apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,weather_code',
      timezone: 'auto',
      forecast_days: String(FORECAST_DAYS),
    });
    const { daily } = (await this.getJson(`${FORECAST_URL}?${query}`)) as {
      daily?: { time?: string[] } & Record<string, (number | null)[]>;
    };
    const days = new Map<string, DayWeather>();
    for (const [i, date] of (daily?.time ?? []).entries()) {
      const high = daily?.apparent_temperature_max?.[i];
      const low = daily?.apparent_temperature_min?.[i];
      if (high == null || low == null) {
        if (i === 0) break;
        continue;
      }
      days.set(date, {
        low: Math.round(low),
        high: Math.round(high),
        rainChance: daily?.precipitation_probability_max?.[i] ?? 0,
        sky: skyFrom(daily?.weather_code?.[i]),
      });
    }
    if (!days.size) throw new ServiceError('No forecast for today');
    return days;
  }

  /**
   * Look up a town, such as "Newcastle", "Newcastle NSW" or "Newcastle,
   * England". Picks the most populated match, since the service's own order can
   * put a tiny place first. Null when there is no match.
   */
  async findPlace(input: string, language: string): Promise<Place | null> {
    const [first, ...areas] = input.split(',').map((part) => part.trim());
    const words = first.split(/\s+/);
    // The service only knows town names, so move words after the name, one at a
    // time, to what narrows the search.
    for (let moved = 0; moved <= MAX_AREA_WORDS; moved++) {
      const name = words.slice(0, words.length - moved).join(' ');
      // Postcodes repeat between countries, so they would find the wrong place.
      if (!/\p{L}/u.test(name)) return null;
      const area = [...words.slice(words.length - moved), ...areas].join(' ');
      const place = await this.searchPlace(name, area, language);
      if (place) return place;
    }
    return null;
  }

  private async searchPlace(
    name: string,
    area: string,
    language: string,
  ): Promise<Place | null> {
    const query = new URLSearchParams({ name, count: '50', language });
    const body = (await this.getJson(`${PLACE_URL}?${query}`)) as {
      results?: FoundPlace[];
    };
    const matches = (body.results ?? []).filter((place) => isIn(place, area));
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
    if (!response.ok) throw new ServiceError(`HTTP ${response.status}`);
    return response.json();
  }
}

/** WMO weather codes, https://open-meteo.com/en/docs#weather_variable_documentation */
function skyFrom(code?: number | null): Sky | undefined {
  if (code == null) return undefined;
  if (code <= 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code <= 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  return code >= 95 ? 'storm' : 'rain';
}

/** Whether every word of `area`, postcodes aside, fits the place's region. */
function isIn(place: FoundPlace, area: string): boolean {
  const regions = [place.admin1, place.country, place.country_code]
    .filter((part) => part != null)
    .map(plainWords);
  const known = regions.flatMap((words) => [
    ...words,
    words.map((word) => word[0]).join(''),
  ]);
  return plainWords(area)
    .filter((word) => !/\d/.test(word))
    .map((word) => SHORT_NAMES[word] ?? word)
    .every((word) => known.some((part) => part.startsWith(word)));
}

/** Lower-case words without accents or punctuation. */
function plainWords(text: string): string[] {
  return (
    text
      .normalize('NFD')
      .replace(/[\p{M}.]/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function describe(cause: unknown): string {
  if (cause instanceof AggregateError) {
    return cause.errors.map(describe).join('; ');
  }
  return String(cause);
}
