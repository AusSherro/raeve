import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { STORED_PHOTO_SIZE } from '../../file/file-service.abstract';
import {
  fetchPublic,
  type FetchProblem,
  type PublicFetchOptions,
  PublicFetchError,
  type PublicResponse,
} from './public-fetch';
import { readPage } from './page-data';
import { readProduct, type ShopProduct } from './read-product';
import { unpackSentPage } from './sent-page';
import { shopifyDataUrl } from './shopify';

export type ShopLinkProblem =
  FetchProblem | 'blocked' | 'notFound' | 'emptyPage' | 'noProduct' | 'noPhoto';

export class ShopLinkError extends Error {
  constructor(
    readonly problem: ShopLinkProblem,
    message: string = problem,
  ) {
    super(message);
  }
}

export interface ShopLinkResult extends ShopProduct {
  shop: string;
}

const PAGE: PublicFetchOptions = {
  accept: 'text/html,application/xhtml+xml',
  maxBytes: 10 * 1024 * 1024,
  timeoutMs: 15_000,
};
const SHOPIFY_DATA: PublicFetchOptions = {
  accept: 'application/json,text/javascript',
  maxBytes: 5 * 1024 * 1024,
  timeoutMs: 8_000,
};
const PHOTO: PublicFetchOptions = {
  accept: 'image/webp,image/jpeg,image/png',
  maxBytes: 25 * 1024 * 1024,
  timeoutMs: 20_000,
};
const PHOTO_FORMATS = ['jpeg', 'png', 'webp', 'gif', 'avif', 'heif'];
/** Longest side of the smallest image that can be a product photo. */
const MIN_PHOTO_SIZE = 200;
const MAX_PIXELS = 100_000_000;

const BLOCKED_STATUSES = [401, 403, 407, 429, 451, 503];
/** What bot checks put in the page they show instead of the product. */
const BOT_CHECK =
  /captcha-delivery|px-captcha|_Incapsula_|cf-challenge|_cf_chl_|\/errors\/validateCaptcha|<title>\s*(?:Access Denied|Just a moment|Robot or human|Attention Required|Pardon Our Interruption)/i;

/** The title and a line or two are not a page yet. */
const MIN_PAGE_TEXT = 200;

/** Reads a garment's details from the page of a shop that sells it. */
@Injectable()
export class ShopLinkService {
  private readonly logger = new Logger(ShopLinkService.name);

  /** `input` is what the person pasted: a link, maybe with text around it. */
  async read(input: string): Promise<ShopLinkResult> {
    const page = await this.fetch(findLink(input), PAGE);
    const html = decodeHtml(page);
    const product =
      page.status < 400
        ? readProduct(html, page.url, await this.readShopifyData(html, page))
        : null;
    if (!product) {
      // The shop's name says enough to find out why, without the link itself.
      this.logger.log(`No product found on a page of ${page.url.hostname}`);
      if (isEmptyPage(html)) throw new ShopLinkError('emptyPage');
      throw new ShopLinkError(BOT_CHECK.test(html) ? 'blocked' : 'noProduct');
    }
    return { ...product, shop: shopOf(page.url) };
  }

  /** The same from a page someone sent from their browser. Asks no shop. */
  async readSent(packed: Buffer): Promise<ShopLinkResult & { link: string }> {
    const sent = await unpackSentPage(packed);
    if (!sent) throw new ShopLinkError('invalid');
    const product = readProduct(sent.html, sent.url, undefined, sent);
    if (!product) throw new ShopLinkError('noProduct');
    return { ...product, shop: shopOf(sent.url), link: sent.url.href };
  }

  /** Shopify pages leave out most photos, but the shop publishes them. */
  private async readShopifyData(
    html: string,
    { url }: PublicResponse,
  ): Promise<unknown> {
    const address = shopifyDataUrl(html, url);
    if (!address) return undefined;
    try {
      const { status, body } = await this.fetch(address, SHOPIFY_DATA);
      return status === 200 ? JSON.parse(body.toString('utf8')) : undefined;
    } catch (err) {
      this.logger.debug(`Only the page of ${url.host} is read: ${String(err)}`);
      return undefined;
    }
  }

  /** A photo from a shop, in a form the browser can add to the garment. */
  async readPhoto(address: string): Promise<Buffer> {
    const { body } = await this.fetch(findLink(address), PHOTO);
    try {
      const image = sharp(body, { limitInputPixels: MAX_PIXELS });
      const { format, width, height } = await image.metadata();
      if (!PHOTO_FORMATS.includes(format)) throw new Error(`It is ${format}`);
      if (Math.max(width, height) < MIN_PHOTO_SIZE) {
        throw new Error('It is an icon or colour sample');
      }
      return await image
        .autoOrient()
        .resize(STORED_PHOTO_SIZE, STORED_PHOTO_SIZE, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 95 })
        .toBuffer();
    } catch (err) {
      throw new ShopLinkError('noPhoto', String(err));
    }
  }

  private async fetch(
    url: URL,
    options: PublicFetchOptions,
  ): Promise<PublicResponse> {
    let response: PublicResponse;
    try {
      response = await this.fetchPublic(url, options);
    } catch (err) {
      if (!(err instanceof PublicFetchError)) throw err;
      this.logger.warn(`Could not read a shop link: ${err.message}`);
      throw new ShopLinkError(err.problem, err.message);
    }
    const { status, headers } = response;
    if (BLOCKED_STATUSES.includes(status) || headers['cf-mitigated']) {
      this.logger.warn(`${response.url.host} refused with status ${status}`);
      throw new ShopLinkError('blocked');
    }
    if (status === 404 || status === 410) throw new ShopLinkError('notFound');
    if (status >= 500) throw new ShopLinkError('unreachable');
    return response;
  }

  /** Replaced in tests, which have no internet. */
  protected fetchPublic(
    url: URL,
    options: PublicFetchOptions,
  ): Promise<PublicResponse> {
    return fetchPublic(url, options);
  }
}

/** The first link in what was pasted; share buttons add text around it. */
export function findLink(input: string): URL {
  const [link = input.trim()] = /https?:\/\/[^\s<>"]+/i.exec(input) ?? [];
  const isAddress = /^[a-z][a-z\d+.-]*:\/\//i.test(link);
  const address = isAddress ? link : `https://${link}`;
  if (!link || /\s/.test(link) || !URL.canParse(address)) {
    throw new ShopLinkError('invalid');
  }
  const url = new URL(address);
  if (!isAddress && !url.hostname.includes('.'))
    throw new ShopLinkError('invalid');
  return url;
}

const shopOf = (url: URL) => url.hostname.replace(/^www\./, '');

/** Some shops send a page without words, which scripts in a browser fill. */
const isEmptyPage = (html: string) =>
  /<script\b[^>]*\ssrc=/i.test(html) &&
  !BOT_CHECK.test(html) &&
  readPage(html).lines.join('').length < MIN_PAGE_TEXT;

function decodeHtml({ body, headers }: PublicResponse): string {
  const charset = /charset\s*=\s*["']?([\w-]+)/i;
  const label =
    charset.exec(headers['content-type'] ?? '')?.[1] ??
    charset.exec(body.toString('latin1', 0, 2048))?.[1] ??
    'utf-8';
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return body.toString('utf8');
  }
}
