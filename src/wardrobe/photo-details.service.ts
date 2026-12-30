import { Injectable, Logger } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { PhotoReader } from '../file/reading/photo-reader';
import type { GarmentCategory } from './garment-category.enum';
import { GarmentColor } from './garment-color.enum';
import { describePhoto, type PhotoDetails } from './photo-details';

export interface SuggestedDetails {
  category: GarmentCategory;
  color?: GarmentColor;
  name?: string;
}

/** Suggests a garment's details from its photo, without sending it anywhere. */
@Injectable()
export class PhotoDetailsService {
  private readonly logger = new Logger(PhotoDetailsService.name);

  constructor(
    private readonly reader: PhotoReader,
    private readonly i18n: I18nService,
  ) {}

  get enabled(): boolean {
    return this.reader.enabled;
  }

  /**
   * Null when there is nothing sensible to suggest. `piece` says that the
   * photo is already cut down to one garment.
   */
  async suggest(
    photo: Uint8Array,
    lang: string,
    piece = false,
  ): Promise<SuggestedDetails | null> {
    if (!this.enabled) return null;
    try {
      const details = describePhoto(await this.reader.read(photo, piece));
      if (!details) return null;
      const { category, color } = details;
      return { category, color, name: this.nameFor(details, lang) };
    } catch (err) {
      this.logger.warn(`Could not read a photo: ${String(err)}`);
      return null;
    }
  }

  /** Such as "Blue striped shirt", in the order the language wants. */
  nameFor(
    { type, color, pattern }: Omit<PhotoDetails, 'category'>,
    lang: string,
  ): string | undefined {
    if (!type) return undefined;
    const t = (key: string, args?: Record<string, string>) =>
      this.i18n.t(`lang.${key}`, { lang, args });
    const name = t('PHOTO_NAME', {
      type: t(`GARMENT_TYPE_${type.toUpperCase()}`),
      color:
        color && color !== GarmentColor.PATTERN
          ? t(`COLOR_${color.toUpperCase()}`)
          : '',
      pattern: pattern ? t(`PATTERN_NAME_${pattern.toUpperCase()}`) : '',
    })
      // Close the gaps left by whatever isn't known.
      .split(',')
      .map((part) => part.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
      .join(', ');
    return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
  }
}
