import { EntityManager } from '@mikro-orm/core';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SuggestionSettings } from '../../dal/entity/suggestion-settings.entity';
import { User } from '../../dal/entity/user.entity';
import {
  DEFAULT_LOCAL_URL,
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderConfig,
  type ProviderId,
} from './look-provider';
import type { Place } from './weather.service';

export interface AiSettingsInput {
  aiEnabled: boolean;
  provider: string;
  model?: string;
  apiKey?: string;
  forgetKey?: boolean;
  localUrl?: string;
}

@Injectable()
export class SuggestionSettingsService {
  constructor(
    private readonly em: EntityManager,
    private readonly configService: ConfigService,
  ) {}

  /** The saved settings, or unsaved defaults with everything switched off. */
  async get(userId?: number): Promise<SuggestionSettings> {
    const ownerId = this.ownerId(userId);
    const saved = await this.em.findOne(SuggestionSettings, {
      owner: ownerId ?? null,
    });
    if (saved) return saved;
    const settings = new SuggestionSettings();
    if (ownerId != null) {
      settings.owner = this.em.getReference(User, ownerId, { wrapped: true });
    }
    return settings;
  }

  async saveAi(userId: number | undefined, input: AiSettingsInput) {
    const provider = PROVIDER_IDS.find((id) => id === input.provider);
    if (!provider) throw new BadRequestException('Unknown AI service');

    const settings = await this.get(userId);
    settings.aiEnabled = input.aiEnabled;
    settings.provider = provider;
    settings.models = withValue(
      settings.models,
      provider,
      input.model?.trim() === PROVIDERS[provider].defaultModel
        ? undefined
        : input.model?.trim().slice(0, 100),
    );
    if (input.forgetKey) {
      settings.apiKeys = withValue(settings.apiKeys, provider, undefined);
    } else if (input.apiKey?.trim()) {
      settings.apiKeys = withValue(
        settings.apiKeys,
        provider,
        input.apiKey.trim().slice(0, 500),
      );
    }
    if (provider === 'local') settings.localUrl = cleanUrl(input.localUrl);
    await this.em.persistAndFlush(settings);
  }

  async savePlace(userId: number | undefined, place: Place | null) {
    const settings = await this.get(userId);
    settings.placeName = place?.name.slice(0, 200);
    // One decimal is about 10 km: enough for weather, too vague for an address.
    settings.latitude = place ? roundDegrees(place.latitude) : undefined;
    settings.longitude = place ? roundDegrees(place.longitude) : undefined;
    await this.em.persistAndFlush(settings);
  }

  /** How to reach the chosen service. Null while off or missing a key. */
  providerConfig(settings: SuggestionSettings): ProviderConfig | null {
    if (!settings.aiEnabled) return null;
    const { provider } = settings;
    const apiKey = settings.apiKeys?.[provider];
    if (PROVIDERS[provider].needsKey && !apiKey) return null;
    return {
      provider,
      model: this.modelFor(settings, provider),
      apiKey,
      localUrl: settings.localUrl ?? DEFAULT_LOCAL_URL,
    };
  }

  modelFor(settings: SuggestionSettings, provider: ProviderId): string {
    return settings.models?.[provider] ?? PROVIDERS[provider].defaultModel;
  }

  /**
   * Without logins everyone in the house shares one set of settings. With
   * logins each account has its own, so nobody can spend another's key.
   */
  private ownerId(userId?: number): number | undefined {
    return this.configService.get<boolean>('AUTH_ENABLED') ? userId : undefined;
  }
}

function withValue(
  values: Partial<Record<ProviderId, string>> | null | undefined,
  provider: ProviderId,
  value: string | undefined,
): Partial<Record<ProviderId, string>> {
  const next = { ...values };
  if (value) next[provider] = value;
  else delete next[provider];
  return next;
}

function cleanUrl(value?: string): string | undefined {
  const text = value?.trim();
  if (!text || text === DEFAULT_LOCAL_URL) return undefined;
  const url = URL.canParse(text) ? new URL(text) : undefined;
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new BadRequestException('The address must start with http://');
  }
  return text.slice(0, 300);
}

function roundDegrees(value: number): number {
  return Math.round(value * 10) / 10;
}
