import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request } from 'express';

const DEFAULT_ACCESS_TOKEN_TTL = '7d';
const TTL_PATTERN = /^(\d+)([smhd])$/;
const UNIT_SECONDS = {
  s: 1,
  m: 60,
  h: 60 * 60,
  d: 24 * 60 * 60,
} as const;

export function accessTokenTtlSeconds(value: string): number {
  const match = TTL_PATTERN.exec(value);
  if (!match) {
    throw new Error('ACCESS_TOKEN_TTL must use s, m, h, or d units');
  }

  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('ACCESS_TOKEN_TTL must be greater than zero');
  }

  return amount * UNIT_SECONDS[match[2] as keyof typeof UNIT_SECONDS];
}

export function accessTokenCookieOptions(
  configService: ConfigService,
): CookieOptions {
  const ttl =
    configService.get<string>('ACCESS_TOKEN_TTL') ?? DEFAULT_ACCESS_TOKEN_TTL;

  return {
    maxAge: accessTokenTtlSeconds(ttl) * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: configService.get<boolean>('ACCESS_TOKEN_COOKIE_SECURE') ?? false,
    path: '/',
  };
}

export function accessTokenClearCookieOptions(
  configService: ConfigService,
): CookieOptions {
  const options = accessTokenCookieOptions(configService);
  return {
    httpOnly: options.httpOnly,
    sameSite: options.sameSite,
    secure: options.secure,
    path: options.path,
  };
}

export function accessTokenFromRequest(request: Request): string | undefined {
  const cookies: unknown = request.cookies;
  if (typeof cookies !== 'object' || cookies == null) return undefined;

  const token = (cookies as Record<string, unknown>)['access_token'];
  return typeof token === 'string' ? token : undefined;
}
