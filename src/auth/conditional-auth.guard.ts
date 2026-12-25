import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { CanActivate, ExecutionContext } from '@nestjs/common';
import { AuthService } from './auth.service';
import type { Request, Response } from 'express';
import { Payload } from './dto/payload.dto';
import { accessTokenFromRequest } from './access-token.config';
import { ProfileService } from '../profile/profile.service';

/**
 * When AUTH_ENABLED=false: no login is needed.
 *   - No household profiles yet: passes through with no user (ownerless data).
 *   - Profiles exist: request.user is the chosen profile, or the visitor is
 *     redirected to /profiles to pick one.
 * When AUTH_ENABLED=true: parses the JWT cookie and populates request.user.
 *   - Authenticated: passes through.
 *   - Unauthenticated: redirects to /auth/login instead of returning 401/403.
 */
@Injectable()
export class ConditionalAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
    private readonly profileService: ProfileService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.configService.get<boolean>('AUTH_ENABLED')) {
      return this.activateProfile(context);
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = accessTokenFromRequest(request);

    if (token) {
      try {
        const payload = await this.jwtService.verifyAsync<Payload>(token, {
          secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
        });
        await this.authService.verifyPwf(payload);
        request.user = payload;
        return true;
      } catch {
        // invalid/expired token or fingerprint mismatch — fall through to redirect
      }
    }

    const response = context.switchToHttp().getResponse<Response>();
    response.redirect('/auth/login');
    return false;
  }

  private async activateProfile(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const { profiles, current } = await this.profileService.resolve(request);
    if (current) {
      request.user = { userId: current.id };
      return true;
    }
    if (!profiles.length) return true;

    const response = context.switchToHttp().getResponse<Response>();
    const next =
      request.method === 'GET'
        ? `?next=${encodeURIComponent(request.originalUrl)}`
        : '';
    response.redirect(303, `/profiles${next}`);
    return false;
  }
}
