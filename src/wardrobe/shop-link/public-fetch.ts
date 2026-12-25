import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { isPublicAddress } from './public-address';

export type FetchProblem =
  'invalid' | 'private' | 'unreachable' | 'slow' | 'tooLarge';

export class PublicFetchError extends Error {
  constructor(
    readonly problem: FetchProblem,
    message: string,
  ) {
    super(message);
  }
}

export interface PublicResponse {
  /** Where the answer came from, after any redirects. */
  url: URL;
  status: number;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

export interface PublicFetchOptions {
  accept: string;
  /** Largest body to read, counted after decompression. */
  maxBytes: number;
  /** For the whole request, redirects included. */
  timeoutMs: number;
}

/** What may be connected to. Only tests use anything but the default. */
export interface FetchRules {
  allowsAddress(address: string): boolean;
  allowsPort(port: string): boolean;
}

const PUBLIC_ONLY: FetchRules = {
  allowsAddress: (address) => isPublicAddress(address),
  allowsPort: (port) => port === '',
};

const MAX_REDIRECTS = 5;
/** Says openly what is asking, so that a shop can turn it away. */
const USER_AGENT = 'Mozilla/5.0 (compatible; Raeve; personal wardrobe app)';

/**
 * Fetch something from the internet that a person gave the address of.
 *
 * Raeve runs on a home network without a login, so this must not become a way
 * to reach the computer itself or its neighbours. Every address is checked at
 * the moment of connecting, which covers redirects and names that point to a
 * private address or change where they point.
 */
export async function fetchPublic(
  address: URL,
  options: PublicFetchOptions,
  rules: FetchRules = PUBLIC_ONLY,
): Promise<PublicResponse> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  let url = address;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      checkUrl(url, rules);
      const response = await send(url, options.accept, signal, rules);
      const { statusCode: status = 0, headers } = response;
      if (status >= 300 && status < 400 && headers.location) {
        response.destroy();
        url = nextUrl(headers.location, url);
        continue;
      }
      const body = await readBody(response, options.maxBytes, signal);
      return { url, status, headers, body };
    }
  } catch (err) {
    if (err instanceof PublicFetchError) throw err;
    throw signal.aborted
      ? new PublicFetchError('slow', `${url.host} took too long`)
      : new PublicFetchError('unreachable', `${url.host}: ${String(err)}`);
  }
  throw new PublicFetchError('unreachable', `${url.host} keeps redirecting`);
}

function nextUrl(location: string, from: URL): URL {
  if (!URL.canParse(location, from.href)) {
    throw new PublicFetchError('unreachable', 'Unreadable redirect');
  }
  return new URL(location, from);
}

function checkUrl(url: URL, rules: FetchRules): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PublicFetchError('invalid', `Not a web address: ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new PublicFetchError('invalid', 'Address with a sign-in');
  }
  if (!rules.allowsPort(url.port)) {
    throw new PublicFetchError('private', `Unusual port ${url.port}`);
  }
  // Node doesn't look up addresses that are already numbers.
  const host = hostOf(url);
  if (isIP(host) && !rules.allowsAddress(host)) throw privateAddress(host);
}

const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '');

const privateAddress = (host: string) =>
  new PublicFetchError('private', `${host} is not on the internet`);

function send(
  url: URL,
  accept: string,
  signal: AbortSignal,
  rules: FetchRules,
): Promise<IncomingMessage> {
  const lookup: LookupFunction = (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, '');
      if (
        !addresses.length ||
        !addresses.every(({ address }) => rules.allowsAddress(address))
      ) {
        return callback(privateAddress(hostname), '');
      }
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    request(
      url,
      {
        // A reused connection would skip the address check.
        agent: false,
        lookup,
        signal,
        headers: {
          Accept: accept,
          'Accept-Encoding': 'gzip, deflate, br',
          'Accept-Language': 'en',
          'User-Agent': USER_AGENT,
        },
      },
      resolve,
    )
      .on('error', reject)
      .end();
  });
}

function decompressed(response: IncomingMessage): Readable {
  const decoder = {
    gzip: createGunzip,
    'x-gzip': createGunzip,
    deflate: createInflate,
    br: createBrotliDecompress,
  }[response.headers['content-encoding']?.trim().toLowerCase() ?? ''];
  if (!decoder) return response;
  const output = decoder();
  response.on('error', (err) => output.destroy(err));
  return response.pipe(output);
}

async function readBody(
  response: IncomingMessage,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Buffer> {
  const stream = decompressed(response);
  const stop = () => stream.destroy(new Error('Took too long'));
  signal.addEventListener('abort', stop, { once: true });
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > maxBytes) {
        throw new PublicFetchError('tooLarge', `Over ${maxBytes} bytes`);
      }
      chunks.push(chunk);
    }
  } finally {
    signal.removeEventListener('abort', stop);
    response.destroy();
  }
  return Buffer.concat(chunks);
}
