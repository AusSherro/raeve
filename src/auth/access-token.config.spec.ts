import { ConfigService } from '@nestjs/config';
import {
  accessTokenClearCookieOptions,
  accessTokenCookieOptions,
  accessTokenTtlSeconds,
} from './access-token.config';

describe('access token configuration', () => {
  const config = (values: Record<string, unknown>) =>
    ({
      get: jest.fn((key: string) => values[key]),
    }) as unknown as ConfigService;

  it('converts supported TTL units to seconds', () => {
    expect(accessTokenTtlSeconds('15m')).toBe(900);
    expect(accessTokenTtlSeconds('12h')).toBe(43_200);
    expect(accessTokenTtlSeconds('7d')).toBe(604_800);
  });

  it('rejects invalid or non-positive TTL values', () => {
    expect(() => accessTokenTtlSeconds('forever')).toThrow();
    expect(() => accessTokenTtlSeconds('0d')).toThrow();
  });

  it('builds a same-site cookie from configuration', () => {
    expect(
      accessTokenCookieOptions(
        config({ ACCESS_TOKEN_TTL: '12h', ACCESS_TOKEN_COOKIE_SECURE: true }),
      ),
    ).toEqual({
      maxAge: 43_200_000,
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
    });
  });

  it('clears the cookie with the same scope but no lifetime', () => {
    expect(
      accessTokenClearCookieOptions(
        config({ ACCESS_TOKEN_TTL: '7d', ACCESS_TOKEN_COOKIE_SECURE: true }),
      ),
    ).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
    });
  });
});
