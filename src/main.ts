import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import hbs from 'hbs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { join } from 'path';
import { AppModule } from './app.module';
import {
  assetUrl,
  keepForADay,
  keepForAYear,
  keepVersioned,
  scriptVersions,
} from './asset-version';
import { ValidationError } from '@nestjs/common';
import { ErrorViewFilter } from './error-view.filter';
import compression from 'compression';
import { Logger } from 'nestjs-pino';
import { I18nService } from 'nestjs-i18n';
import { GarmentCategory } from './wardrobe/garment-category.enum';
import type { NextFunction, Request, Response } from 'express';
import { categoryIconName, iconSvg } from './graphics/icons';
import { weatherArt } from './graphics/weather-art';
import { emptyArt, standIn } from './graphics/empty-art';
import type { DayWeather } from './wardrobe/suggest/weather.service';
import {
  hangKind,
  layerDepth,
  lookBody,
  lookSlot,
  lookTint,
  type Named,
  wornAs,
} from './wardrobe/garment-presentation';
import { timeAgo } from './wardrobe/time-ago';

interface BlockHelperOptions {
  fn(context: unknown): string;
  inverse(context: unknown): string;
}

interface HelperOptions {
  data: { root: { i18nLang?: string } };
}

/** Locale for dates; plain "en" keeps the US order the app has always used. */
function dateLocale(options: HelperOptions): string {
  const lang = options.data.root.i18nLang ?? 'en';
  return lang === 'en' ? 'en-US' : lang;
}

async function bootstrap() {
  // Node gives each address of a server 250 ms to connect, which distant ones
  // miss: from Australia, the town search needs about 330 ms.
  setDefaultAutoSelectFamilyAttemptTimeout(2500);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  // https://docs.nestjs.com/security/rate-limiting#proxies
  app.set('trust proxy', 'loopback'); // Trust requests from the loopback address

  app.use(cookieParser());

  // Enable cross-origin isolation so the browser grants access to SharedArrayBuffer,
  // which is required for WebAssembly multi-threading (used by onnxruntime-web).
  // https://web.dev/cross-origin-isolation-guide/
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    next();
  });

  // Backups of a real wardrobe are far larger than the default 100kb limit.
  app.useBodyParser('json', {
    limit: '50mb',
    type: (req) =>
      req.url?.split('?')[0] === '/wardrobe/import' &&
      /^application\/json\b/i.test(req.headers['content-type'] ?? ''),
  });
  app.useBodyParser('json');

  // https://docs.nestjs.com/techniques/compression
  app.use(compression());

  // Setup MVC https://docs.nestjs.com/techniques/mvc
  app.useStaticAssets(join(__dirname, '..', 'public'), {
    setHeaders: keepVersioned,
  });
  app.setBaseViewsDir(join(__dirname, '..', 'views'));
  app.setViewEngine('hbs');
  app.set('view cache', process.env.NODE_ENV === 'production');
  hbs.registerPartials(join(__dirname, '..', 'views', 'partials'));
  hbs.registerHelper(
    'filterErrors',
    function (errors: ValidationError[], property: string) {
      // Check if errors exists and is an array
      if (!errors || !Array.isArray(errors)) {
        return;
      }
      return errors
        ?.filter((error) => error.property === property)
        .flatMap((e) => Object.values(e.constraints || {}));
    },
  );
  // Unescaped, since "=" would be written in a way connection.js can't match
  hbs.registerHelper(
    'asset',
    (path: string) => new hbs.handlebars.SafeString(assetUrl(path)),
  );
  // JSON for the page's import map; the names come from our own folder
  hbs.registerHelper('importMap', () => {
    const ort = '/modules/onnxruntime-web/dist/ort.webgpu.bundle.min.mjs';
    const imports = {
      'onnxruntime-web': ort,
      'onnxruntime-web/webgpu': ort,
      ...scriptVersions(),
    };
    return new hbs.handlebars.SafeString(JSON.stringify({ imports }));
  });
  hbs.registerHelper('uri', (str: string) =>
    encodeURIComponent(String(str ?? '')),
  );
  hbs.registerHelper(
    'ifEquals',
    function (
      this: unknown,
      arg1: unknown,
      arg2: unknown,
      options: BlockHelperOptions,
    ) {
      return arg1 == arg2 ? options.fn(this) : options.inverse(this);
    },
  );
  hbs.registerHelper(
    'formatPrice',
    function (value: number, options: HelperOptions) {
      if (value == null) return '';
      return Number(value).toLocaleString(dateLocale(options), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    },
  );
  hbs.registerHelper(
    'formatDate',
    function (value: unknown, options: HelperOptions) {
      if (!value) return '';
      const date = value instanceof Date ? value : new Date(value as string);
      if (Number.isNaN(date.getTime())) return '';
      return date.toLocaleDateString(dateLocale(options), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    },
  );
  // "3 days ago", for things that happened on a day
  hbs.registerHelper('timeAgo', function (date: Date, options: HelperOptions) {
    if (!date) return '';
    return timeAgo(date, dateLocale(options));
  });
  // For whole days stored as YYYY-MM-DD, which must not shift with time zones
  hbs.registerHelper(
    'formatDay',
    function (day: string, options: HelperOptions) {
      if (!day) return '';
      return new Date(`${day}T00:00:00Z`).toLocaleDateString(
        dateLocale(options),
        {
          timeZone: 'UTC',
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        },
      );
    },
  );
  hbs.registerHelper(
    'formatLongDay',
    function (day: string, options: HelperOptions) {
      if (!day) return '';
      return new Date(`${day}T00:00:00Z`).toLocaleDateString(
        dateLocale(options),
        {
          timeZone: 'UTC',
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        },
      );
    },
  );
  // "in 12 days", "tomorrow" or "3 weeks ago"
  hbs.registerHelper(
    'countdown',
    function (day: string, options: HelperOptions) {
      if (!day) return '';
      return timeAgo(new Date(`${day}T00:00:00`), dateLocale(options));
    },
  );
  hbs.registerHelper(
    'shortMonth',
    function (day: string, options: HelperOptions) {
      return new Date(`${day}T00:00:00Z`).toLocaleDateString(
        dateLocale(options),
        { timeZone: 'UTC', month: 'short' },
      );
    },
  );
  hbs.registerHelper(
    'hasTag',
    function (
      tags: Record<string, string[]> | undefined,
      category: string,
      value: string,
      options: BlockHelperOptions,
    ) {
      const arr = tags?.[category];
      return Array.isArray(arr) && arr.includes(value)
        ? options.fn(this)
        : options.inverse(this);
    },
  );
  hbs.registerHelper(
    'allTags',
    function (tags: Record<string, string[]> | undefined) {
      if (!tags) return [];
      return Object.values(tags).flat();
    },
  );
  hbs.registerHelper('concat', function (...args: unknown[]) {
    // Last arg is the Handlebars options object
    return args.slice(0, -1).join('');
  });
  hbs.registerHelper('toUpper', function (str: string) {
    return String(str ?? '').toUpperCase();
  });
  hbs.registerHelper('initial', function (str: string) {
    return String(str ?? '')
      .trim()
      .charAt(0)
      .toUpperCase();
  });
  // Categories are free text; only the built-in ones have translations
  const i18n = app.get<I18nService<Record<string, unknown>>>(I18nService);
  const builtInCategories = Object.values(GarmentCategory) as string[];
  hbs.registerHelper(
    'categoryName',
    function (category: string, options: HelperOptions) {
      const key = String(category ?? '').toLowerCase();
      if (!builtInCategories.includes(key)) return category;
      return i18n.t(`lang.CATEGORY_${key.toUpperCase()}`, {
        lang: options.data.root.i18nLang,
      });
    },
  );
  // A garment without a name goes by its category
  hbs.registerHelper(
    'garmentName',
    (
      garment: { name?: string; category?: string } | undefined,
      options: HelperOptions,
    ) =>
      garment?.name ||
      (
        hbs.handlebars.helpers.categoryName as (
          category: string | undefined,
          options: HelperOptions,
        ) => string
      )(garment?.category, options),
  );
  // Pictures, drawn in src/graphics: {{icon 'heart' class='size-6'}}
  hbs.registerHelper(
    'icon',
    (name: string, options: { hash: { class?: string } }) =>
      new hbs.handlebars.SafeString(iconSvg(name, options.hash.class)),
  );
  hbs.registerHelper(
    'categoryIcon',
    (category: string, options: { hash: { class?: string } }) =>
      new hbs.handlebars.SafeString(
        iconSvg(categoryIconName(category), options.hash.class),
      ),
  );
  hbs.registerHelper(
    'weatherArt',
    (weather: DayWeather | null, options: { hash: { class?: string } }) =>
      new hbs.handlebars.SafeString(weatherArt(weather, options.hash.class)),
  );
  hbs.registerHelper(
    'emptyArt',
    (name: string) => new hbs.handlebars.SafeString(emptyArt(name)),
  );
  hbs.registerHelper(
    'standIn',
    (category: string) => new hbs.handlebars.SafeString(standIn(category)),
  );
  hbs.registerHelper('hangKind', (category: string) => hangKind(category));
  hbs.registerHelper('lookTint', (garments: Parameters<typeof lookTint>[0]) =>
    lookTint(garments),
  );
  hbs.registerHelper(
    'first',
    (items: Iterable<unknown> | undefined, count: number) =>
      [...(items ?? [])].slice(0, count),
  );
  hbs.registerHelper('wornAs', (garment: Named) => wornAs(garment));
  hbs.registerHelper('layerDepth', (garment: Named) => layerDepth(garment));
  hbs.registerHelper('lookBody', (garments?: Iterable<Named>) =>
    lookBody(garments),
  );
  hbs.registerHelper(
    'inSlot',
    function (
      this: unknown,
      garment: Named,
      slot: string,
      options: BlockHelperOptions,
    ) {
      return lookSlot(garment) === slot
        ? options.fn(this)
        : options.inverse(this);
    },
  );
  hbs.registerHelper(
    'ifContains',
    function (
      this: unknown,
      arr: unknown[],
      value: unknown,
      options: BlockHelperOptions,
    ) {
      if (!Array.isArray(arr)) return options.inverse(this);
      return arr.includes(value) ? options.fn(this) : options.inverse(this);
    },
  );

  /** Serve htmx and other libraries from node_modules
   * https://htmx.org/docs/#installing
   * https://blog.wesleyac.com/posts/why-not-javascript-cdn */
  app.useStaticAssets(join(__dirname, '..', 'node_modules/htmx.org/dist'), {
    prefix: '/modules/',
    setHeaders: keepForADay,
  });
  app.useStaticAssets(
    join(__dirname, '..', 'node_modules/hyperscript.org/dist'),
    {
      prefix: '/modules/',
      setHeaders: keepForADay,
    },
  );
  app.useStaticAssets(
    join(__dirname, '..', 'node_modules/@khmyznikov/pwa-install/dist'),
    {
      prefix: '/modules/',
      setHeaders: keepForADay,
    },
  );
  app.useStaticAssets(
    join(__dirname, '..', 'node_modules/workbox-window/build'),
    {
      prefix: '/modules/',
      setHeaders: keepForADay,
    },
  );
  app.useStaticAssets(join(__dirname, '..', 'node_modules/sortablejs'), {
    prefix: '/modules/',
    setHeaders: keepForADay,
  });
  app.useStaticAssets(
    join(__dirname, '..', 'node_modules/pulltorefreshjs/dist'),
    {
      prefix: '/modules/pulltorefresh',
      setHeaders: keepForADay,
    },
  );
  app.useStaticAssets(
    join(__dirname, '..', 'node_modules/@imgly/background-removal/dist'),
    { prefix: '/modules/background-removal' },
  );
  app.useStaticAssets(join(__dirname, '..', 'node_modules/onnxruntime-web'), {
    prefix: '/modules/onnxruntime-web',
  });
  app.useStaticAssets(
    join(__dirname, '..', 'node_modules/@imgly/background-removal-data/dist'),
    { prefix: '/bg-removal-models' },
  );
  app.useStaticAssets(
    join(__dirname, '..', 'node_modules/@fontsource-variable/onest/files'),
    { prefix: '/fonts/onest', setHeaders: keepForAYear },
  );
  app.useStaticAssets(
    join(
      __dirname,
      '..',
      'node_modules/@fontsource-variable/sofia-sans-extra-condensed/files',
    ),
    { prefix: '/fonts/sofia-sans-extra-condensed', setHeaders: keepForAYear },
  );

  app.useGlobalFilters(new ErrorViewFilter());
  await app.listen(process.env.PORT ?? 3000);

  // Node gives an upload five minutes by default, which can be too short for a
  // backup full of photos over a slow connection.
  app.getHttpServer().requestTimeout = 60 * 60 * 1000;
}
// eslint-disable-next-line @typescript-eslint/no-floating-promises
bootstrap();
