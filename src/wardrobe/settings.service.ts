import { EntityRepository } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import { Injectable } from '@nestjs/common';
import { User } from '../dal/entity/user.entity';
import { WardrobeSettings } from '../dal/entity/wardrobe-settings.entity';

/** Reads and writes one wardrobe's preferences. */
@Injectable()
export class SettingsService {
  constructor(
    @InjectRepository(WardrobeSettings)
    private readonly settingsRepository: EntityRepository<WardrobeSettings>,
    @InjectRepository(User)
    private readonly userRepository: EntityRepository<User>,
  ) {}

  find(userId?: number): Promise<WardrobeSettings | null> {
    return this.settingsRepository.findOne({
      owner: userId != null ? { id: userId } : null,
    });
  }

  async save(
    changes: Partial<
      Pick<
        WardrobeSettings,
        | 'laundryRules'
        | 'reminderEnabled'
        | 'reminderTime'
        | 'reminderTimeZone'
        | 'reminderLocale'
        | 'lastReminderOn'
      >
    >,
    userId?: number,
  ): Promise<WardrobeSettings> {
    const em = this.settingsRepository.getEntityManager();
    let settings = await this.find(userId);
    if (!settings) {
      settings = this.settingsRepository.create({});
      if (userId != null) {
        settings.owner = this.userRepository.getReference(userId, {
          wrapped: true,
        });
      }
      em.persist(settings);
    }
    Object.assign(settings, changes);
    await em.flush();
    return settings;
  }
}
