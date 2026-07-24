import { ForbiddenException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { SameOriginMiddleware } from './same-origin.middleware';

describe('SameOriginMiddleware', () => {
  const middleware = new SameOriginMiddleware();
  const response = {} as Response;

  const request = (
    method: string,
    headers: Record<string, string> = {},
  ): Request =>
    ({
      method,
      protocol: 'https',
      get: (name: string) => headers[name.toLowerCase()],
    }) as Request;

  it('allows safe methods regardless of origin', () => {
    const next = jest.fn() as NextFunction;

    middleware.use(
      request('GET', { origin: 'https://attacker.example' }),
      response,
      next,
    );

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('allows same-origin browser writes', () => {
    const next = jest.fn() as NextFunction;

    middleware.use(
      request('POST', {
        host: 'wardrobe.home',
        origin: 'https://wardrobe.home',
        'sec-fetch-site': 'same-origin',
      }),
      response,
      next,
    );

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('rejects a mismatched Origin header', () => {
    expect(() =>
      middleware.use(
        request('POST', {
          host: 'wardrobe.home',
          origin: 'https://attacker.example',
        }),
        response,
        jest.fn(),
      ),
    ).toThrow(ForbiddenException);
  });

  it('rejects browser writes marked as cross-site without Origin', () => {
    expect(() =>
      middleware.use(
        request('DELETE', {
          host: 'wardrobe.home',
          'sec-fetch-site': 'cross-site',
        }),
        response,
        jest.fn(),
      ),
    ).toThrow(ForbiddenException);
  });

  it('allows non-browser clients without origin metadata', () => {
    const next = jest.fn() as NextFunction;

    middleware.use(request('POST', { host: 'wardrobe.home' }), response, next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
