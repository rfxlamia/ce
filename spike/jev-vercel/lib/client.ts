import { TypeSafeClient } from '@typesafe-ai/sdk';

/** Candidate baseURL forms the spike compares (R1.5). */
export const VERCEL_BASE_URL_WITH_SUFFIX = 'https://ai-gateway.vercel.sh/typesafe';
export const VERCEL_BASE_URL_WITHOUT_SUFFIX = 'https://ai-gateway.vercel.sh';
export const VERCEL_BASE_URL = VERCEL_BASE_URL_WITH_SUFFIX;

/** Vercel AI Gateway model id for Jev (requirements.md, Vercel TypeSafe docs). */
export const VERCEL_JEV_MODEL = 'typesafe-ai/jev';

export interface SpikeClientOptions {
  /** Candidate baseURL, with or without `/typesafe`. Defaults to the `/typesafe` form. */
  baseURL?: string;
  /** Injectable for tests. Defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Underlying fetch. Defaults to the global fetch. Injectable for tests. */
  fetchFn?: typeof fetch;
}

export interface SpikeClient {
  client: TypeSafeClient;
  baseURL: string;
  /** URLs the SDK actually requested, in order. Observation only; the request is passed through unchanged. */
  readonly requestedUrls: string[];
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * Sole place a TypeSafeClient is constructed. Never logs the key.
 * Retries are disabled so the spike measures raw behavior (rate limits, latency).
 * The fetch wrapper only records the URL actually sent; it does not alter the request.
 */
export function buildClient(options: SpikeClientOptions = {}): SpikeClient {
  const env = options.env ?? process.env;
  const baseURL = options.baseURL ?? VERCEL_BASE_URL;
  const inner = options.fetchFn ?? fetch;
  const requestedUrls: string[] = [];
  const recordingFetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    requestedUrls.push(urlOf(input));
    return inner(input, init);
  }) as typeof fetch;
  const client = new TypeSafeClient({
    apiKey: env.AI_GATEWAY_API_KEY,
    baseURL,
    retry: { maxRetries: 0 },
    logLevel: 'off',
    fetch: recordingFetch,
  });
  return { client, baseURL, requestedUrls };
}
