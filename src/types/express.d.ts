import type { Payload } from '../auth/dto/payload.dto';

declare global {
  namespace Express {
    interface Request {
      user?: Payload;
    }
  }
}

export {};
