import {
  problemForStatus,
  type ProviderConfig,
  ProviderError,
  type ProviderId,
} from './look-provider';

/** Services that can edit a photo, and the model each one uses for it. */
const PRESS_MODELS: Partial<Record<ProviderId, string>> = {
  openai: 'gpt-image-2.6-sunburst',
  gemini: 'gemini-3.1-flash-image',
};

const TIMEOUT_MS = 4 * 60_000;

const PRESS_PROMPT = `Edit this photo of one item of clothing so it looks freshly washed, ironed and laid perfectly flat, photographed straight from above in soft, even light.

The item may have been cut out of a photo of someone wearing it. Then show it as it looks off the body: laid flat, seen from the front, with an even neckline and hem. Leave out any skin, hair, hands or other clothes that are still visible, and complete parts that were hidden behind them in the plainest way that matches the rest.

Remove creases, wrinkles, fold lines, lint and shadows. Straighten the item and lay sleeves or legs neatly and symmetrically.

It must stay recognisable as the same item. Keep its exact colour, fabric, cut, length, proportions, print, logos, text, buttons, seams and pockets. Keep pleats, fading and distressing that are part of the design. Do not add, remove or invent anything.

Show only the item, whole, on a plain pure white background, with no hanger, person, mannequin or added text.`;

export const canPress = (provider: ProviderId): boolean =>
  provider in PRESS_MODELS;

/** Ask the chosen service for an ironed version of a garment photo (a JPEG). */
export async function pressPhoto(
  config: ProviderConfig,
  jpeg: Buffer,
): Promise<Buffer> {
  const model = PRESS_MODELS[config.provider];
  if (!model) {
    throw new ProviderError('model', 'This service cannot edit photos');
  }
  const image =
    config.provider === 'openai'
      ? await askOpenAi(model, config.apiKey, jpeg)
      : await askGemini(model, config.apiKey, jpeg);
  if (!image) throw new ProviderError('reply', 'The service sent no image');
  return Buffer.from(image, 'base64');
}

async function askOpenAi(
  model: string,
  apiKey: string | undefined,
  jpeg: Buffer,
): Promise<string | undefined> {
  const body = new FormData();
  body.append('model', model);
  body.append('prompt', PRESS_PROMPT);
  body.append('quality', 'high');
  body.append('output_format', 'png');
  body.append(
    'image[]',
    new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }),
    'garment.jpg',
  );
  const reply = await send<{ data?: { b64_json?: string }[] }>(
    'https://api.openai.com/v1/images/edits',
    { headers: { Authorization: `Bearer ${apiKey}` }, body },
  );
  return reply.data?.[0]?.b64_json;
}

interface GeminiReply {
  candidates?: {
    content?: {
      parts?: { thought?: boolean; inlineData?: { data?: string } }[];
    };
  }[];
}

async function askGemini(
  model: string,
  apiKey: string | undefined,
  jpeg: Buffer,
): Promise<string | undefined> {
  const reply = await send<GeminiReply>(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey ?? '',
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: PRESS_PROMPT },
              {
                inlineData: {
                  mimeType: 'image/jpeg',
                  data: jpeg.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: { responseModalities: ['IMAGE'] },
      }),
    },
  );
  return reply.candidates?.[0]?.content?.parts?.find(
    (part) => !part.thought && part.inlineData?.data,
  )?.inlineData?.data;
}

async function send<T>(
  url: string,
  request: { headers: Record<string, string>; body: string | FormData },
): Promise<T> {
  let status: number;
  let text: string;
  try {
    const response = await fetch(url, {
      method: 'POST',
      ...request,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    text = await response.text();
  } catch (err) {
    throw new ProviderError('unreachable', String(err));
  }
  if (status < 200 || status >= 300) {
    throw new ProviderError(
      // Gemini reports a wrong key as a bad request.
      text.includes('API_KEY_INVALID') ? 'key' : problemForStatus(status),
      `HTTP ${status}: ${text.slice(0, 300)}`,
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderError('reply', 'The reply could not be read');
  }
}
