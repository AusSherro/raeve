import { EntityRepository } from '@mikro-orm/core';
import { InjectRepository } from '@mikro-orm/nestjs';
import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Request, Response, NextFunction } from 'express';
import { I18nContext } from 'nestjs-i18n';
import { User } from '../dal/entity/user.entity';
import { accessTokenFromRequest } from '../auth/access-token.config';
import { ProfileService } from '../profile/profile.service';
import { FileService } from '../file/file-service.abstract';
import { Payload } from '../auth/dto/payload.dto';

/** Pages that belong under another section's item in the navigation bar. */
const SECTION_OF: Record<string, string> = {
  'bulk-add': 'wardrobe',
  'shop-check': 'wardrobe',
  'shop-link': 'wardrobe',
  events: 'calendar',
  packing: 'collections',
  pile: 'wardrobe',
  recreate: 'outfits',
};

/** Pages painted differently from their section; see "rooms" in main.css. */
const ROOM_OF: Record<string, string> = { packing: 'packing' };

@Injectable()
export class ViewContextMiddleware implements NestMiddleware {
  private logger = new Logger(ViewContextMiddleware.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: EntityRepository<User>,
    private configService: ConfigService,
    private jwtService: JwtService,
    private profileService: ProfileService,
    private fileService: FileService,
  ) {}

  /**
   * Where to go from a plain http address to install the app. A new address
   * doesn't know whose device this is, so ask that on the way.
   */
  private secureUrl(res: Response): string | undefined {
    const siteUrl = this.configService.get<string>('SITE_URL');
    if (!siteUrl?.startsWith('https://')) return undefined;
    const { profiles } = res.locals as { profiles?: unknown[] };
    const path =
      profiles && profiles.length > 1
        ? '/profiles?next=/settings%23phone'
        : '/settings#phone';
    return new URL(path, siteUrl).href;
  }

  async use(req: Request, res: Response, next: NextFunction) {
    const appName = this.configService.get<string>('APP_NAME') ?? 'Raeve';
    res.locals.appName = appName;
    res.locals.siteUrl = req.get('host');
    res.locals.baseUrl = req.baseUrl;
    res.locals.authEnabled = this.configService.get<boolean>('AUTH_ENABLED');
    res.locals.pwaEnabled = this.configService.get<boolean>('PWA_ENABLED');
    // The browser cuts photos out only when this computer can't.
    res.locals.cutOutInBrowser = !this.fileService.cutsOutPhotos;
    // Assign locale for i18n language selection
    const lang = I18nContext.current()?.lang ?? 'en';
    res.locals.locale = lang;
    // req.path is always "/" here because the middleware is mounted on a wildcard
    const path = req.originalUrl.split('?')[0];
    const [, firstPart, secondPart] = path.split('/');
    // A look book belongs with the outfit or collection it shows.
    res.locals.section =
      firstPart === 'look-book'
        ? secondPart
        : (SECTION_OF[firstPart] ?? firstPart);
    res.locals.room = ROOM_OF[firstPart] ?? res.locals.section;
    // Canonical URL for SEO (protocol + host + path, no query string)
    const canonicalUrl = `${req.protocol}://${req.get('host')}${path}`;
    res.locals.canonicalUrl = canonicalUrl;
    // Default Open Graph tags -- controllers can override these via their @Render return value
    res.locals.ogUrl = canonicalUrl;
    res.locals.ogTitle = appName;
    res.locals.ogDescription =
      I18nContext.current()?.t('lang.APP_DESCRIPTION') ?? '';
    res.locals.ogImage = `${req.protocol}://${req.get('host')}/assets/raeve-icon.webp`;
    // og:locale uses underscore format (e.g. en_US)
    const ogLocaleMap: Record<string, string> = {
      en: 'en_US',
      it: 'it_IT',
      fr: 'fr_FR',
      de: 'de_DE',
      es: 'es_ES',
    };
    res.locals.ogLocale = ogLocaleMap[lang] ?? `${lang}_${lang.toUpperCase()}`;
    // Household profiles for the switcher; image requests never render a view.
    if (!res.locals.authEnabled && !req.originalUrl.startsWith('/file/')) {
      const { profiles, current } = await this.profileService.resolve(req);
      res.locals.profiles = profiles;
      res.locals.currentProfile = current;
    }
    res.locals.secureUrl = this.secureUrl(res);
    try {
      const token = accessTokenFromRequest(req);
      if (!token) throw new Error('Access token unavailable');
      const payload = await this.jwtService.verifyAsync<Payload>(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });
      // Assign user to gloabal view state
      const user = await this.userRepository.findOne({
        id: payload.userId,
      });
      res.locals.user = user;
    } catch {
      this.logger.debug('User payload not available');
    }
    next();
  }
}
