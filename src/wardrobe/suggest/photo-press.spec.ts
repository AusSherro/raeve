import type { ProviderConfig } from './look-provider';
import { canPress, pressPhoto } from './photo-press';

const jpeg = Buffer.from('photo');
const pressed = Buffer.from('pressed');

describe('pressPhoto', () => {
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
    model: 'a-model-for-reading',
    apiKey: 'secret-key',
  });

  it('is offered by the services that can edit photos', () => {
    expect(canPress('openai')).toBe(true);
    expect(canPress('gemini')).toBe(true);
    expect(canPress('anthropic')).toBe(false);
    expect(canPress('local')).toBe(false);
  });

  it('sends the photo to ChatGPT', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ data: [{ b64_json: pressed.toString('base64') }] }),
    );

    expect(await pressPhoto(config('openai'), jpeg)).toEqual(pressed);
    const [url, request] = fetchMock.mock.calls[0] as [
      string,
      { body: FormData; headers: Record<string, string> },
    ];
    expect(url).toBe('https://api.openai.com/v1/images/edits');
    expect(request.headers.Authorization).toBe('Bearer secret-key');
    const image = request.body.get('image[]') as Blob;
    expect(Buffer.from(await image.arrayBuffer())).toEqual(jpeg);
  });

  it('sends the photo to Gemini and skips its drafts', async () => {
    const part = (data: Buffer, thought: boolean) => ({
      thought,
      inlineData: { data: data.toString('base64') },
    });
    fetchMock.mockResolvedValue(
      Response.json({
        candidates: [
          { content: { parts: [part(jpeg, true), part(pressed, false)] } },
        ],
      }),
    );

    expect(await pressPhoto(config('gemini'), jpeg)).toEqual(pressed);
    const [url, request] = fetchMock.mock.calls[0] as [
      string,
      { body: string; headers: Record<string, string> },
    ];
    expect(url).toMatch(/generativelanguage\.googleapis\.com.*-image:generate/);
    expect(request.headers['x-goog-api-key']).toBe('secret-key');
    expect(request.body).toContain(jpeg.toString('base64'));
  });

  it.each([
    ['key', Response.json({ reason: 'API_KEY_INVALID' }, { status: 400 })],
    ['limit', Response.json({}, { status: 429 })],
    ['reply', Response.json({ candidates: [] })],
  ])('reports a problem with the %s', async (problem, response) => {
    fetchMock.mockResolvedValue(response);
    await expect(pressPhoto(config('gemini'), jpeg)).rejects.toMatchObject({
      problem,
    });
  });
});
