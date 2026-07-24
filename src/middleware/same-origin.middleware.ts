import {
  ForbiddenException,
  Injectable,
  type NestMiddleware,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class SameOriginMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    if (req.get('sec-fetch-site')?.toLowerCase() === 'cross-site') {
      throw new ForbiddenException('Cross-site request rejected');
    }

    const source = req.get('origin') ?? req.get('referer');
    if (source) {
      const expectedOrigin = `${req.protocol}://${req.get('host')}`;
      let sourceOrigin: string;
      try {
        sourceOrigin = new URL(source).origin;
      } catch {
        throw new ForbiddenException('Invalid request origin');
      }

      if (sourceOrigin !== expectedOrigin) {
        throw new ForbiddenException('Cross-site request rejected');
      }
    }

    next();
  }
}
