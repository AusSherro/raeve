import {
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderConfig,
  readLook,
} from './look-provider';

const look = {
  slot: 'top',
  colors: ['#C81E1E'],
  pattern: 'solid',
  styles: ['casual'],
  formality: 2,
  warmth: 2,
  waterproof: false,
  description: 'red t-shirt',
};
const jpeg = Buffer.from('photo');

describe('readLook', () => {
  const fetchMock = jest.fn();
  const realFetch = global.fetch;

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  const config = (provider: ProviderConfig['provider']): ProviderConfig => ({
    provider,
    model: PROVIDERS[provider].defaultModel,
    apiKey: PROVIDERS[provider].needsKey ? 'secret-key' : undefined,
    localUrl: 'http://nas.local:11434/v1/',
  });
  const reply = (provider: string, text: string) =>
    Response.json(
      provider === 'anthropic'
        ? {
            type: 'message',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text }],
          }
        : { choices: [{ message: { content: text } }] },
    );
  const sentTo = () => String(fetchMock.mock.calls[0][0]);
  const sent = () =>
    fetchMock.mock.calls[0][1] as { body: string; headers: HeadersInit };

  it.each([
    ['anthropic', 'https://api.anthropic.com/v1/messages'],
    ['openai', 'https://api.openai.com/v1/chat/completions'],
    [
      'gemini',
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    ],
    ['local', 'http://nas.local:11434/v1/chat/completions'],
  ] as const)('asks %s at its own address', async (provider, url) => {
    fetchMock.mockResolvedValue(reply(provider, JSON.stringify(look)));
    const result = await readLook(config(provider), jpeg);
    expect(result).toEqual({ ...look, colors: ['#c81e1e'] });
    expect(sentTo()).toBe(url);
    expect(sent().body).toContain(jpeg.toString('base64'));
    expect(sent().body).toContain(PROVIDERS[provider].defaultModel);
  });

  it('sends no key to the local service', async () => {
    fetchMock.mockResolvedValue(reply('local', JSON.stringify(look)));
    await readLook({ ...config('local'), apiKey: 'secret-key' }, jpeg);
    expect(JSON.stringify(sent())).not.toContain('secret-key');
  });

  it.each(PROVIDER_IDS)('explains a rejected key from %s', async (provider) => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ error: {} }, { status: 401 })),
    );
    await expect(readLook(config(provider), jpeg)).rejects.toMatchObject({
      problem: 'key',
    });
  });

  it('explains a service that is switched off', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(readLook(config('local'), jpeg)).rejects.toMatchObject({
      problem: 'unreachable',
    });
  });

  it.each([
    ['text that is not JSON', 'A lovely shirt'],
    ['an unknown slot', JSON.stringify({ ...look, slot: 'hatstand' })],
    ['a colour name', JSON.stringify({ ...look, colors: ['red'] })],
    ['an impossible warmth', JSON.stringify({ ...look, warmth: 9 })],
  ])('rejects %s', async (_, text) => {
    fetchMock.mockResolvedValue(reply('openai', text));
    await expect(readLook(config('openai'), jpeg)).rejects.toMatchObject({
      problem: 'reply',
    });
  });
});
