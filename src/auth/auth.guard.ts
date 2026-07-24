import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { Payload } from './dto/payload.dto';
import { accessTokenFromRequest } from './access-token.config';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private jwtService: JwtService,
    private configService: ConfigService,
    private authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.configService.get<boolean>('AUTH_ENABLED')) {
      throw new NotFoundException();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = accessTokenFromRequest(request);
    if (!token) {
      throw new UnauthorizedException();
    }
    try {
      const payload = await this.jwtService.verifyAsync<Payload>(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });
      await this.authService.verifyPwf(payload);
      // 💡 We're assigning the payload to the request object here
      // so that we can access it with our the user decorator
      request.user = payload;
    } catch {
      throw new UnauthorizedException();
    }
    return true;
  }
}
