import { VERCEL_BASE_URL_WITHOUT_SUFFIX } from '../lib/client.js';
import { sanitize } from '../lib/sanitize.js';

/** Sample shape from design.md, plus an optional sanitized error for a failed request (R1.9). */
export interface ModelsCheckResult {
  requestedPath: '/typesafe/v1/models';
  status: number;
  jevModelPresent: boolean;
  modelIds: string[];
  hasDateSuffix: boolean;
  /** Present only when the request failed or the body was unusable. Sanitized; never contains the key. */
  error?: string;
  /** Present only when no ids were extracted: structure of the 200 body (keys and types, no values). */
  bodyShape?: string;
}

export interface CheckModelsOptions {
  /** Gateway origin without `/typesafe`; the requested path carries that segment. */
  origin?: string;
  fetchFn?: typeof fetch;
}

const REQUESTED_PATH = '/typesafe/v1/models' as const;
const JEV_ID = /jev/i;
// A trailing date after a separator: -20260115, -2026-01-15, @20260115, @2026-01-15.
const DATE_SUFFIX = /[-@]\d{4}-?\d{2}-?\d{2}$/;

function extractIds(body: unknown): string[] {
  const obj = body && typeof body === 'object' ? (body as { data?: unknown; models?: unknown }) : {};
  const list: unknown[] = Array.isArray(body)
    ? body
    : Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.models)
        ? obj.models
        : [];
  const ids: string[] = [];
  for (const item of list) {
    if (typeof item === 'string') ids.push(item);
    else if (item && typeof item === 'object') {
      // Observed Vercel shape: {models:[{name, description, release_date}]}; id-style objects also accepted.
      const { id, name } = item as { id?: unknown; name?: unknown };
      if (typeof id === 'string') ids.push(id);
      else if (typeof name === 'string') ids.push(name);
    }
  }
  return ids;
}

/** Structure only (type, top-level key names, array lengths); never values. */
function describeShape(body: unknown): string {
  if (Array.isArray(body)) return `array(length ${body.length})`;
  if (body && typeof body === 'object') {
    const parts = Object.entries(body).map(([k, v]) =>
      Array.isArray(v) ? `${k}: array(length ${v.length})` : `${k}: ${v === null ? 'null' : typeof v}`,
    );
    return `object{${parts.join(', ')}}`;
  }
  return body === null ? 'null' : typeof body;
}

function failed(status: number, error: string): ModelsCheckResult {
  return {
    requestedPath: REQUESTED_PATH,
    status,
    jevModelPresent: false,
    modelIds: [],
    hasDateSuffix: false,
    error,
  };
}

/**
 * GET /typesafe/v1/models on the Vercel gateway via raw fetch (the SDK has no method for it).
 * Never throws: a network or HTTP failure becomes an error entry so later checks still run.
 * The key is read from env, used only in the Authorization header, and never returned or logged.
 */
export async function checkModels(
  env: NodeJS.ProcessEnv = process.env,
  options: CheckModelsOptions = {},
): Promise<ModelsCheckResult> {
  const doFetch = options.fetchFn ?? fetch;
  const origin = (options.origin ?? VERCEL_BASE_URL_WITHOUT_SUFFIX).replace(/\/+$/, '');
  let status = 0;
  try {
    const res = await doFetch(`${origin}${REQUESTED_PATH}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${env.AI_GATEWAY_API_KEY ?? ''}` },
    });
    status = res.status;
    const text = await res.text();
    if (!res.ok) return failed(status, sanitize(text, env));
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return failed(status, sanitize(text, env));
    }
    const modelIds = extractIds(body);
    return {
      ...(modelIds.length === 0 ? { bodyShape: describeShape(body) } : {}),
      requestedPath: REQUESTED_PATH,
      status,
      jevModelPresent: modelIds.some((id) => JEV_ID.test(id)),
      modelIds,
      hasDateSuffix: modelIds.some((id) => DATE_SUFFIX.test(id)),
    };
  } catch (e) {
    return failed(status, sanitize(e, env));
  }
}
