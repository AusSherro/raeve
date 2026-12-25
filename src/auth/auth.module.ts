import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthGuard } from './auth.guard';
import { ConditionalAuthGuard } from './conditional-auth.guard';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { User } from '../dal/entity/user.entity';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { EmailModule } from '../email/email.module';
import { ProfileModule } from '../profile/profile.module';
import { accessTokenTtlSeconds } from './access-token.config';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const ttl = configService.get<string>('ACCESS_TOKEN_TTL') ?? '7d';
        return {
          global: true,
          secret: configService.get<string>('ACCESS_TOKEN_SECRET'),
          signOptions: { expiresIn: accessTokenTtlSeconds(ttl) },
        };
      },
    }),
    MikroOrmModule.forFeature([PasswordReset, User]),
    EmailModule,
    ProfileModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, ConditionalAuthGuard],
  exports: [
    JwtModule,
    AuthService,
    AuthGuard,
    ConditionalAuthGuard,
    ProfileModule,
  ],
})
export class AuthModule {}
