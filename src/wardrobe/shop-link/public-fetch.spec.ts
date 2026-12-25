import {
  createServer,
  type RequestListener,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { fetchPublic, type FetchRules } from './public-fetch';

const OPTIONS = { accept: 'text/html', maxBytes: 10_000, timeoutMs: 3000 };

describe('fetchPublic', () => {
  let server: Server;
  let base: string;
  let requests: string[];
  let answer: (url: string, res: ServerResponse) => void;

  beforeEach(async () => {
    requests = [];
    const listener: RequestListener = (req, res) => {
      requests.push(req.url!);
      answer(req.url!, res);
    };
    server = createServer(listener).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.closeAllConnections();
    server.close();
  });

  /** Lets the test's own server through as if it were on the internet. */
  const rules = (allowed = ['127.0.0.1']): FetchRules => ({
    allowsAddress: (address) => allowed.includes(address),
    allowsPort: () => true,
  });
  const get = (path: string, options = {}, allowed?: string[]) =>
    fetchPublic(
      new URL(path, base),
      { ...OPTIONS, ...options },
      rules(allowed),
    );

  it('follows redirects and unpacks the answer', async () => {
    answer = (url, res) => {
      if (url === '/old') return res.writeHead(302, { location: '/new' }).end();
      res.setHeader('content-encoding', 'gzip');
      res.end(gzipSync('hello'));
    };
    const response = await get('/old');
    expect(response.body.toString()).toBe('hello');
    expect(response.url.pathname).toBe('/new');
  });

  it.each([
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://192.168.68.122/',
    'http://localhost/',
    'http://104.16.1.1:3200/',
  ])('refuses %s', async (address) => {
    await expect(fetchPublic(new URL(address), OPTIONS)).rejects.toMatchObject({
      problem: 'private',
    });
  });

  it('never connects to the computer itself', async () => {
    answer = (_url, res) => res.end();
    await expect(fetchPublic(new URL(base), OPTIONS)).rejects.toMatchObject({
      problem: 'private',
    });
    expect(requests).toEqual([]);
  });

  it.each(['http://10.0.0.1/admin', '//192.168.1.1/'])(
    'refuses a redirect to %s',
    async (location) => {
      answer = (_url, res) => res.writeHead(302, { location }).end();
      await expect(get('/')).rejects.toMatchObject({ problem: 'private' });
      expect(requests).toEqual(['/']);
    },
  );

  it('refuses a redirect to a file or with a sign-in', async () => {
    answer = (url, res) =>
      res
        .writeHead(302, {
          location: url === '/' ? 'file:///etc/passwd' : 'http://a:b@shop.com',
        })
        .end();
    await expect(get('/')).rejects.toMatchObject({ problem: 'invalid' });
    await expect(get('/2')).rejects.toMatchObject({ problem: 'invalid' });
  });

  it('stops after a few redirects', async () => {
    answer = (_url, res) => res.writeHead(302, { location: '/' }).end();
    await expect(get('/')).rejects.toMatchObject({ problem: 'unreachable' });
    expect(requests.length).toBeLessThan(10);
  });

  it('stops reading answers that are too large once unpacked', async () => {
    answer = (_url, res) => {
      res.setHeader('content-encoding', 'gzip');
      res.end(gzipSync(Buffer.alloc(1_000_000)));
    };
    await expect(get('/')).rejects.toMatchObject({ problem: 'tooLarge' });
  });

  it.each([
    ['never answers', () => undefined],
    ['trickles', (res: ServerResponse) => void res.write('a')],
  ])('gives up on a server that %s', async (_name, respond) => {
    answer = (_url, res) => respond(res);
    await expect(get('/', { timeoutMs: 200 })).rejects.toMatchObject({
      problem: 'slow',
    });
  });
});
