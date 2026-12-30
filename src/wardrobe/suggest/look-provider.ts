import Anthropic from '@anthropic-ai/sdk';
import {
  type GarmentLookData,
  LOOK_JSON_SCHEMA,
  LOOK_PROMPT,
  parseLook,
} from './garment-look';

export const PROVIDER_IDS = ['anthropic', 'openai', 'gemini', 'local'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

interface ProviderInfo {
  id: ProviderId;
  /** Company or program name, shown as is in every language. */
  name: string;
  defaultModel: string;
  models: string[];
  needsKey: boolean;
  keyUrl?: string;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    id: 'anthropic',
    name: 'Claude (Anthropic)',
    defaultModel: 'claude-opus-5-6',
    models: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'],
    needsKey: true,
    keyUrl: 'https://platform.claude.com/settings/keys',
  },
  openai: {
    id: 'openai',
    name: 'ChatGPT (OpenAI)',
    defaultModel: 'gpt-6.2-sol',
    models: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'],
    needsKey: true,
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini (Google)',
    defaultModel: 'gemini-3.8-flash',
    models: ['gemini-3.8-flash'],
    needsKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  local: {
    id: 'local',
    name: 'Ollama',
    // Plain qwen3-vl:8b thinks for minutes before it answers.
    defaultModel: 'qwen3-vl:8b-instruct',
    models: ['qwen3-vl:8b-instruct', 'gemma4'],
    needsKey: false,
  },
};

export const DEFAULT_LOCAL_URL = 'http://localhost:11434/v1';

/** Services that speak OpenAI's chat format, apart from the local one. */
const CHAT_URLS = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
};

const CLOUD_TIMEOUT_MS = 90_000;
/** A local model may need to load first, and may run without a GPU. */
const LOCAL_TIMEOUT_MS = 5 * 60_000;

export interface ProviderConfig {
  provider: ProviderId;
  model: string;
  apiKey?: string;
  /** Only used by the local provider. */
  localUrl?: string;
}

export type ProviderProblem =
  'key' | 'limit' | 'model' | 'unreachable' | 'reply';

export class ProviderError extends Error {
  constructor(
    readonly problem: ProviderProblem,
    detail: string,
  ) {
    super(detail);
  }
}

/** What to find out about a photo, and how to read the answer. */
export interface PhotoQuestion<T> {
  /** For services that want a name for the schema. */
  name: string;
  prompt: string;
  schema: Record<string, unknown>;
  /** Throws when the answer can't be used. */
  parse: (reply: string) => T;
}

const LOOK_QUESTION: PhotoQuestion<GarmentLookData> = {
  name: 'garment',
  prompt: LOOK_PROMPT,
  schema: LOOK_JSON_SCHEMA,
  parse: parseLook,
};

/** Ask the chosen service to describe one garment photo (a JPEG). */
export const readLook = (
  config: ProviderConfig,
  jpeg: Buffer,
): Promise<GarmentLookData> => askAboutPhoto(config, jpeg, LOOK_QUESTION);

/** Ask the chosen service something about a photo (a JPEG). */
export async function askAboutPhoto<T>(
  config: ProviderConfig,
  jpeg: Buffer,
  question: PhotoQuestion<T>,
): Promise<T> {
  const reply =
    config.provider === 'anthropic'
      ? await askAnthropic(config, jpeg, question)
      : await askChatService(config, jpeg, question);
  try {
    return question.parse(reply);
  } catch (err) {
    throw new ProviderError('reply', `Unusable reply: ${String(err)}`);
  }
}

async function askAnthropic(
  config: ProviderConfig,
  jpeg: Buffer,
  { prompt, schema }: PhotoQuestion<unknown>,
): Promise<string> {
  // Every setting is explicit so that ANTHROPIC_* variables meant for other
  // tools on this machine can't switch the account or the address.
  const client = new Anthropic({
    apiKey: config.apiKey,
    authToken: null,
    baseURL: 'https://api.anthropic.com',
    timeout: CLOUD_TIMEOUT_MS,
  });
  try {
    const response = await client.messages.create({
      model: config.model,
      max_tokens: 4000,
      output_config: {
        effort: 'low',
        format: { type: 'json_schema', schema },
      },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/jpeg',
                data: jpeg.toString('base64'),
              },
            },
            { type: 'text', text: prompt },
          ],
        },
      ],
    });
    if (response.stop_reason !== 'end_turn') {
      throw new ProviderError('reply', `Stopped: ${response.stop_reason}`);
    }
    return response.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('');
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionError) {
      throw new ProviderError('unreachable', err.message);
    }
    if (err instanceof Anthropic.APIError) {
      throw new ProviderError(
        problemForStatus(err.status as number | undefined),
        err.message,
      );
    }
    throw err;
  }
}

async function askChatService(
  config: ProviderConfig,
  jpeg: Buffer,
  { name, prompt, schema }: PhotoQuestion<unknown>,
): Promise<string> {
  const isLocal = config.provider === 'local';
  const baseUrl =
    CHAT_URLS[config.provider as keyof typeof CHAT_URLS] ??
    config.localUrl ??
    DEFAULT_LOCAL_URL;

  let status: number;
  let text: string;
  try {
    const response = await fetch(
      `${baseUrl.replace(/\/+$/, '')}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(isLocal ? {} : { Authorization: `Bearer ${config.apiKey}` }),
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
                  },
                },
              ],
            },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: {
              name,
              strict: true,
              schema,
            },
          },
        }),
        signal: AbortSignal.timeout(
          isLocal ? LOCAL_TIMEOUT_MS : CLOUD_TIMEOUT_MS,
        ),
      },
    );
    status = response.status;
    text = await response.text();
  } catch (err) {
    throw new ProviderError('unreachable', String(err));
  }
  if (status < 200 || status >= 300) {
    throw new ProviderError(
      problemForStatus(status),
      `HTTP ${status}: ${text.slice(0, 300)}`,
    );
  }
  return chatReplyText(text);
}

function chatReplyText(body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      choices?: { message?: { content?: string | null } }[];
    };
    const content = parsed.choices?.[0]?.message?.content;
    if (content) return content;
  } catch {
    // Reported below, together with an empty reply.
  }
  throw new ProviderError('reply', 'The service sent an empty reply');
}

export function problemForStatus(status?: number): ProviderProblem {
  if (status === 401 || status === 403) return 'key';
  if (status === 402 || status === 429) return 'limit';
  if (status === 404) return 'model';
  if (status != null && status >= 500) return 'unreachable';
  return 'reply';
}
