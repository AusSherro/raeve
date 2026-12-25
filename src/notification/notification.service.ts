import { InjectRepository } from '@mikro-orm/nestjs';
import { EntityManager, EntityRepository } from '@mikro-orm/core';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '../dal/entity/user.entity';
import webpush from 'web-push';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { PushNotificationDto } from './dto/pushNotification.dto';

/** Push services answer with these once a device has unsubscribed. */
const GONE_STATUS_CODES = [404, 410];

@Injectable()
export class NotificationService {
  private logger = new Logger(NotificationService.name);
  private readonly pushEnabled: boolean;

  constructor(
    private configService: ConfigService,
    @InjectRepository(User)
    private userRepository: EntityRepository<User>,
    @InjectRepository(UserDevice)
    private userDeviceRepository: EntityRepository<UserDevice>,
    private readonly em: EntityManager,
  ) {
    this.pushEnabled = this.configureVapid();
  }

  /** Whether valid web push keys are set up. */
  isEnabled(): boolean {
    return this.pushEnabled;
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
    if (!this.pushEnabled) {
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

  private configureVapid(): boolean {
    const publicKey = this.configService.get<string>('PUBLIC_VAPID_KEY');
    const privateKey = this.configService.get<string>('PRIVATE_VAPID_KEY');
    if (!publicKey || !privateKey) return false;
    try {
      webpush.setVapidDetails(
        this.configService.get<string>('SITE_URL') || '',
        publicKey,
        privateKey,
      );
      return true;
    } catch (error) {
      // For example the placeholder keys from .env.example.
      this.logger.warn(
        `Web push is off: ${error instanceof Error ? error.message : 'invalid keys'}`,
      );
      return false;
    }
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
