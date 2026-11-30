import { VERCEL_BASE_URL } from './client.js';
import { sanitize } from './sanitize.js';

/**
 * JSON transport: sends `assets[].data_base64` directly, the form the OpenRouter spike showed
 * works where the SDK multipart upload does not. The key is read from the environment, used only
 * in the Authorization header, and never returned. Headers are never returned or serialized.
 */
export interface RawSystemOneInput {
  model: string;
  /** State text containing the placeholder. */
  state: string;
  questions: Record<string, { type: 'noul' | 'box'; instructions: string }>;
  placeholder: string;
  pngBase64: string;
  /** Candidate baseURL, with or without `/typesafe`. Defaults to the `/typesafe` form. */
  baseURL?: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}

export interface RawSystemOneResult {
  ok: boolean;
  status: number;
  /** The URL actually sent. */
  requestUrl: string;
  /** Parsed JSON body on success; undefined otherwise. */
  body?: unknown;
  /** Sanitized raw error text on failure; undefined on success. */
  errorText?: string;
}

export async function sendRaw(input: RawSystemOneInput): Promise<RawSystemOneResult> {
  const env = input.env ?? process.env;
  const doFetch = input.fetchFn ?? fetch;
  const base = (input.baseURL ?? VERCEL_BASE_URL).replace(/\/+$/, '');
  const requestUrl = `${base}/v1/systemone`;
  const res = await doFetch(requestUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.AI_GATEWAY_API_KEY ?? ''}`,
      // Required for image and box questions; every request through sendRaw carries an image.
      'TypeSafe-Danger-Zone-Images': 'true',
    },
    body: JSON.stringify({
      model: input.model,
      state: input.state,
      questions: input.questions,
      assets: { [input.placeholder]: { type: 'image', format: 'png', data_base64: input.pngBase64 } },
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, requestUrl, errorText: sanitize(text, env) };
  }
  try {
    return { ok: true, status: res.status, requestUrl, body: JSON.parse(text) };
  } catch {
    return { ok: false, status: res.status, requestUrl, errorText: sanitize(text, env) };
  }
}
