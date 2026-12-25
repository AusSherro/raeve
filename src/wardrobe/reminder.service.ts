import { EntityManager } from '@mikro-orm/core';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { WardrobeSettings } from '../dal/entity/wardrobe-settings.entity';
import { NotificationService } from '../notification/notification.service';
import { localDateTime } from './local-date';

const CHECK_INTERVAL_MS = 60_000;
/** How late a reminder may still go out, for example after a restart. */
const MAX_DELAY_MINUTES = 180;

/** Sends each wardrobe its planned outfit at the chosen time every morning. */
@Injectable()
export class ReminderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReminderService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly em: EntityManager,
    private readonly notificationService: NotificationService,
    private readonly i18n: I18nService,
  ) {}

  onModuleInit(): void {
    if (!this.notificationService.isEnabled()) return;
    this.timer = setInterval(() => void this.tick(), CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.sendDue(new Date());
    } catch (error) {
      this.logger.error(error);
    } finally {
      this.running = false;
    }
  }

  /** Send every reminder that is due. Returns how many were sent. */
  async sendDue(now: Date): Promise<number> {
    const em = this.em.fork();
    const enabled = await em.find(WardrobeSettings, { reminderEnabled: true });
    let sent = 0;
    for (const settings of enabled) {
      const local = localDateTime(now, settings.reminderTimeZone);
      if (settings.lastReminderOn === local.date) continue;
      const delay =
        this.minutes(local.time) - this.minutes(settings.reminderTime);
      if (delay < 0 || delay > MAX_DELAY_MINUTES) continue;

      const entries = await this.findPlanned(em, local.date, settings);
      if (!entries.length) continue;
      // Saved first, so a failure can never repeat the notification.
      settings.lastReminderOn = local.date;
      await em.flush();
      await this.send(entries, settings);
      sent++;
    }
    return sent;
  }

  private findPlanned(
    em: EntityManager,
    date: string,
    settings: WardrobeSettings,
  ): Promise<OutfitCalendar[]> {
    const start = new Date(`${date}T00:00:00Z`);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);
    return em.find(
      OutfitCalendar,
      {
        owner: settings.owner ? { id: settings.owner.id } : null,
        date: { $gte: start, $lt: end },
        wornAt: null,
      },
      { populate: ['outfit', 'outfit.garments'], orderBy: { id: 'ASC' } },
    );
  }

  private async send(
    entries: OutfitCalendar[],
    settings: WardrobeSettings,
  ): Promise<void> {
    const lang = settings.reminderLocale;
    const lines = entries.map((entry) => {
      const outfit = entry.outfit.unwrap();
      const pieces = outfit.garments
        .getItems()
        .map((garment) => garment.name || garment.category)
        .join(', ');
      return [outfit.name, pieces].filter(Boolean).join(': ');
    });
    await this.notificationService.sendWebPushNotification(
      {
        title: this.i18n.t('lang.REMINDER_TITLE', { lang }),
        body: lines.filter(Boolean).join('\n'),
        click_action: '/calendar',
      },
      settings.owner?.id,
    );
  }

  private minutes(time: string): number {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  }
}
