import { InjectRepository } from '@mikro-orm/nestjs';
import { EntityManager, EntityRepository } from '@mikro-orm/core';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '../dal/entity/user.entity';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import webpush from 'web-push';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { PushNotificationDto } from './dto/pushNotification.dto';

/** Push services answer with these once a device has unsubscribed. */
const GONE_STATUS_CODES = [404, 410];

@Injectable()
export class NotificationService {
  private logger = new Logger(NotificationService.name);
  /** The public half of the keys in use, or undefined while web push is off. */
  readonly publicKey?: string;

  constructor(
    private configService: ConfigService,
    @InjectRepository(User)
    private userRepository: EntityRepository<User>,
    @InjectRepository(UserDevice)
    private userDeviceRepository: EntityRepository<UserDevice>,
    private readonly em: EntityManager,
  ) {
    this.publicKey = this.configureVapid();
  }

  /** Whether valid web push keys are set up. */
  isEnabled(): boolean {
    return !!this.publicKey;
  }

  /**
   * Remember a device. A device belongs to whoever subscribed on it last, and
   * to nobody when the app runs without accounts.
   */
  public async addUserWebPushNotificationSubscription(
    userId: number | undefined,
    subscription: webpush.PushSubscription,
    userAgent: string = '',
  ): Promise<void> {
    if (!this.isSubscription(subscription)) {
      throw new BadRequestException('Invalid push subscription');
    }
    const user =
      userId != null
        ? this.userRepository.getReference(userId, { wrapped: true })
        : undefined;
    const existing = await this.userDeviceRepository.findOne({
      pushEndpoint: subscription.endpoint,
    });
    if (existing) {
      existing.webPushSubscription = subscription;
      existing.userAgent = userAgent;
      existing.user = user;
      await this.em.flush();
      return;
    }
    await this.em.persistAndFlush(
      this.userDeviceRepository.create({
        user,
        pushEndpoint: subscription.endpoint,
        webPushSubscription: subscription,
        userAgent,
      }),
    );
  }

  /** Notify all of a person's devices. Returns how many accepted it. */
  async sendWebPushNotification(
    notification: PushNotificationDto,
    userId?: number,
  ): Promise<number> {
    if (!this.publicKey) {
      this.logger.warn('Web push is not configured.');
      return 0;
    }
    // Also called from a timer, outside any request, so use a fresh context.
    const em = this.em.fork();
    const devices = await em.find(UserDevice, {
      user: userId != null ? { id: userId } : null,
    });
    const payload = JSON.stringify({
      title: notification.title,
      options: {
        body: notification.body,
        icon: `/assets/${this.configService.getOrThrow<string>('ICON_NAME')}`,
        data: { url: notification.click_action },
      },
    });
    const results = await Promise.all(
      devices.map((device) => this.sendToDevice(em, device, payload)),
    );
    await em.flush();
    return results.filter(Boolean).length;
  }

  private async sendToDevice(
    em: EntityManager,
    device: UserDevice,
    payload: string,
  ): Promise<boolean> {
    if (!device.webPushSubscription) return false;
    try {
      await webpush.sendNotification(device.webPushSubscription, payload);
      return true;
    } catch (error) {
      if (
        error instanceof webpush.WebPushError &&
        GONE_STATUS_CODES.includes(error.statusCode)
      ) {
        em.remove(device);
      } else {
        this.logger.warn(error);
      }
      return false;
    }
  }

  private configureVapid(): string | undefined {
    const publicKey = this.configService.get<string>('PUBLIC_VAPID_KEY');
    const privateKey = this.configService.get<string>('PRIVATE_VAPID_KEY');
    if (publicKey && privateKey) {
      if (this.useKeys({ publicKey, privateKey })) return publicKey;
    }
    // Reminders only work in the installed app, so they come with it.
    if (!this.configService.get<boolean>('PWA_ENABLED')) return undefined;
    try {
      const keys = this.ownKeys();
      return this.useKeys(keys) ? keys.publicKey : undefined;
    } catch (error) {
      this.logger.warn(error);
      return undefined;
    }
  }

  /** Who sends the notifications. Push services only take https or mailto. */
  private contact(): string {
    const siteUrl = this.configService.get<string>('SITE_URL');
    return siteUrl?.startsWith('https://')
      ? siteUrl
      : 'https://github.com/AusSherro/raeve';
  }

  private useKeys(keys: webpush.VapidKeys): boolean {
    try {
      webpush.setVapidDetails(this.contact(), keys.publicKey, keys.privateKey);
      return true;
    } catch (error) {
      // For example the placeholder keys from .env.example.
      this.logger.warn(
        `Web push keys not usable: ${error instanceof Error ? error.message : 'invalid keys'}`,
      );
      return false;
    }
  }

  /**
   * Keys made on first use and kept from then on: devices are registered with
   * them, so new ones would silently cut off every phone.
   */
  private ownKeys(): webpush.VapidKeys {
    const folder = this.configService.getOrThrow<string>('DATA_PATH');
    const file = join(folder, 'push-keys.json');
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as webpush.VapidKeys;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const keys = webpush.generateVAPIDKeys();
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, JSON.stringify(keys, null, 2), { mode: 0o600 });
    return keys;
  }

  private isSubscription(value?: webpush.PushSubscription): boolean {
    return (
      typeof value?.endpoint === 'string' &&
      value.endpoint.startsWith('https://') &&
      typeof value.keys?.p256dh === 'string' &&
      typeof value.keys?.auth === 'string'
    );
  }
}
