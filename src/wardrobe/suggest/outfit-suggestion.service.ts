import { Injectable } from '@nestjs/common';
import type { Garment } from '../../dal/entity/garment.entity';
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
import {
  type DayWeather,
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
}

@Injectable()
export class OutfitSuggestionService {
  constructor(
    private readonly garmentService: GarmentService,
    private readonly lookService: GarmentLookService,
    private readonly settingsService: SuggestionSettingsService,
    private readonly weatherService: WeatherService,
  ) {}

  async suggest(
    userId: number | undefined,
    options: Pick<SuggestOptions, 'dress' | 'keep' | 'avoid'>,
  ): Promise<OutfitSuggestion> {
    const settings = await this.settingsService.get(userId);
    const garments = await this.garmentService.findAll(userId, {
      status: GarmentStatus.AVAILABLE,
    });
    const looks = settings.aiEnabled
      ? await this.lookService.findLooks(garments)
      : new Map<number, never>();
    const { latitude, longitude } = settings;
    const [photoColors, lastWorn, forecast] = await Promise.all([
      this.lookService.findPhotoColors(
        garments.filter((g) => !looks.has(g.id)),
      ),
      this.garmentService.getLastWornMap(userId),
      latitude != null && longitude != null
        ? this.weatherService.today({ latitude, longitude })
        : null,
    ]);

    const weather = forecast?.weather ?? null;
    const now = Date.now();
    const pieces = garments.map((garment) => {
      const worn = lastWorn.get(garment.id);
      return describePiece(
        garment,
        {
          look: looks.get(garment.id),
          photoColors: photoColors.get(garment.id),
        },
        worn ? Math.max(0, Math.floor((now - worn.getTime()) / DAY_MS)) : null,
      );
    });
    const suggestion = suggestOutfit(pieces, { ...options, weather });
    const byId = new Map(garments.map((garment) => [garment.id, garment]));

    return {
      garments: (suggestion?.pieces ?? []).map(({ id }) => byId.get(id)!),
      reasons: suggestion?.reasons ?? [],
      weather,
      weatherProblem: forecast?.problem,
      placeName: settings.placeName,
      unread: this.settingsService.providerConfig(settings)
        ? garments.filter((g) => g.photo && !looks.has(g.id)).length
        : 0,
    };
  }
}
