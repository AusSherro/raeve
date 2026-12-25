import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { type PushSubscription } from 'web-push';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { NotificationService } from './notification.service';

@Controller('notification')
export class NotificationController {
  constructor(private notificationService: NotificationService) {}

  @Get('vapid-public-key')
  getVapidPublicKey() {
    if (!this.notificationService.isEnabled()) {
      throw new ServiceUnavailableException('Web push is not configured');
    }
    return this.notificationService.publicKey;
  }

  @UseGuards(ConditionalAuthGuard)
  @Post('subscribe')
  async postSubscribe(
    @Headers('user-agent') userAgent: string,
    @Req() req: Request,
    @Body() body: PushSubscription,
  ) {
    await this.notificationService.addUserWebPushNotificationSubscription(
      req.user?.userId,
      body,
      userAgent,
    );
  }

  @UseGuards(ConditionalAuthGuard)
  @Post('test')
  async postTest(@Req() req: Request) {
    await this.notificationService.sendWebPushNotification(
      {
        title: 'Test Web Push',
        body: 'body',
        click_action: '/',
      },
      req.user?.userId,
    );
  }
}
