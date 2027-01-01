import { shuffle } from 'lodash';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { Garment } from '../../dal/entity/garment.entity';
import type { SearchGarmentDto } from '../dto/search-garment.dto';
import { GarmentStatus } from '../garment-status.enum';
import { GarmentService } from '../garment.service';
import { describePiece } from './describe-piece';
import { GarmentLookService } from './garment-look.service';
import {
  type Reason,
  suggestOutfit,
  type SuggestOptions,
} from './outfit-engine';
import { SuggestionSettingsService } from './suggestion-settings.service';
import { isSameOutfit, learnTaste, toRatedPiece } from './taste';
import { TasteService } from './taste.service';
import {
  type DayWeather,
  type Forecast,
  type Place,
  type WeatherProblem,
  WeatherService,
} from './weather.service';

const DAY_MS = 24 * 60 * 60_000;

export interface OutfitSuggestion {
  garments: Garment[];
  reasons: Reason[];
  weather: DayWeather | null;
  weatherProblem?: WeatherProblem;
  placeName?: string;
  /** Photos the switched-on AI service hasn't described. 0 while it's off. */
  unread: number;
  /** Photos of other clothes like each piece, to spin past it. By garment id. */
  passing: Map<number, string[]>;
  /** This person's earlier opinion of the same outfit. */
  liked?: boolean;
}

/** Enough for a spin to look full, and few enough to load in a blink. */
const MOST_PASSING = 4;

function passingBy(garment: Garment, all: Garment[]): string[] {
  return shuffle(
    all.filter((g) => g !== garment && g.category === garment.category),
  )
    .flatMap(({ photo }) => (photo ? [photo.fileName] : []))
    .slice(0, MOST_PASSING);
}

@Injectable()
export class OutfitSuggestionService {
  constructor(
    private readonly garmentService: GarmentService,
    private readonly lookService: GarmentLookService,
    private readonly settingsService: SuggestionSettingsService,
    private readonly weatherService: WeatherService,
    private readonly tasteService: TasteService,
  ) {}

  async suggest(
    userId: number | undefined,
    {
      date,
      ...options
    }: Pick<SuggestOptions, 'dress' | 'keep' | 'avoid'> & {
      /** The day to dress for (YYYY-MM-DD), if it isn't today. */
      date?: string;
    },
  ): Promise<OutfitSuggestion> {
    const {
      garments,
      lastWorn,
      settings,
      looks,
      describe,
      taste,
      likedBefore,
    } = await this.loadWardrobe(userId);
    const { latitude, longitude } = settings;
    const forecast =
      latitude != null && longitude != null
        ? await this.forecast({ latitude, longitude }, date)
        : null;

    const weather = forecast?.weather ?? null;
    const now = Date.now();
    const pieces = garments.map((garment) => {
      const worn = lastWorn.get(garment.id);
      return describe(
        garment,
        worn ? Math.max(0, Math.floor((now - worn.getTime()) / DAY_MS)) : null,
      );
    });
    const suggestion = suggestOutfit(pieces, { ...options, weather, taste });
    const byId = new Map(garments.map((garment) => [garment.id, garment]));

    const chosen = (suggestion?.pieces ?? []).map(({ id }) => byId.get(id)!);

    return {
      garments: chosen,
      passing: new Map(chosen.map((g) => [g.id, passingBy(g, garments)])),
      reasons: suggestion?.reasons ?? [],
      weather,
      weatherProblem: forecast?.problem,
      placeName: settings.placeName,
      unread: this.settingsService.providerConfig(settings)
        ? garments.filter((g) => g.photo && !looks.has(g.id)).length
        : 0,
      liked: likedBefore((suggestion?.pieces ?? []).map(({ id }) => id)),
    };
  }

  /** A day too far ahead has no weather, which isn't a problem. */
  private async forecast(
    place: Pick<Place, 'latitude' | 'longitude'>,
    date?: string,
  ): Promise<Forecast> {
    if (!date) return this.weatherService.today(place);
    const { days, problem } = await this.weatherService.daily(place);
    return { weather: days.get(date) ?? null, problem };
  }

  /** Remember an opinion of an outfit. Undefined takes an earlier one back. */
  async rate(
    userId: number | undefined,
    garmentIds: number[],
    liked: boolean | undefined,
  ): Promise<void> {
    const { garments, describe } = await this.loadWardrobe(userId);
    const pieces = garments
      .filter(({ id }) => garmentIds.includes(id))
      .map((garment) => toRatedPiece(describe(garment, null)));
    if (pieces.length < new Set(garmentIds).size) {
      throw new BadRequestException('Some of these clothes are not available');
    }
    await this.tasteService.rate(userId, pieces, liked);
  }

  /** The clothes to choose from, with everything known about them and their owner. */
  async loadWardrobe(
    userId: number | undefined,
    search: SearchGarmentDto = { status: GarmentStatus.AVAILABLE },
  ) {
    const settings = await this.settingsService.get(userId);
    // Clothes on their way out are still in the wardrobe, but not worth
    // building on.
    const garments = (await this.garmentService.findAll(userId, search)).filter(
      (garment) => !garment.pile,
    );
    const looks = settings.aiEnabled
      ? await this.lookService.findLooks(garments)
      : new Map<number, never>();
    const [photoColors, lastWorn, ratings] = await Promise.all([
      this.lookService.findPhotoColors(
        garments.filter((g) => !looks.has(g.id)),
      ),
      this.garmentService.getLastWornMap(userId),
      this.tasteService.findRatings(userId),
    ]);
    const describe = (garment: Garment, daysSinceWorn: number | null) =>
      describePiece(
        garment,
        {
          look: looks.get(garment.id),
          photoColors: photoColors.get(garment.id),
        },
        daysSinceWorn,
      );
    const likedBefore = (ids: number[]) =>
      ratings.find(({ pieces }) =>
        isSameOutfit(
          pieces,
          ids.map((garmentId) => ({ garmentId })),
        ),
      )?.liked;
    return {
      garments,
      lastWorn,
      settings,
      looks,
      describe,
      taste: learnTaste(ratings),
      likedBefore,
    };
  }
}
