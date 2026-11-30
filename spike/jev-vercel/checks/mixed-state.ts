import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Image, box, noul } from '@typesafe-ai/sdk';
// Read only: the CE production limit the observation is compared against (R2.3).
import { JEV_IMAGE_MAX_SIDE, pngDimensions } from '../../../packages/ce/src/jev/limits.js';
import { buildClient, VERCEL_BASE_URL, VERCEL_JEV_MODEL } from '../lib/client.js';
import { sendRaw } from '../lib/raw.js';
import { sanitize } from '../lib/sanitize.js';

/**
 * Check 3: image requests through Vercel AI Gateway (R2.1 to R2.4, R1.8, R1.9).
 *  - JSON transport (data_base64): one image `noul`, one image `box`.
 *  - SDK multipart upload: one image request.
 * Question text is local to this file and is never moved to jev/catalog.ts.
 * Anything the samples do not show is recorded as `not determined` / `not tested`.
 */

export const PINNED_MODEL = VERCEL_JEV_MODEL;

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_FIXTURE = join(HERE, '..', 'fixtures', 'demo-app-screenshot.png');

const NOUL_QUESTION = 'Does the screenshot show a page with a visible heading?';
const BOX_QUESTION = 'The main heading of the page';
const STATE_TEXT = 'Claim: the demo page renders a main heading. A screenshot of the page is attached.';
const PLACEHOLDER = '<shot>';

export interface ImageAttempt {
  outcome: 'ok' | 'error';
  httpStatus?: number;
  /** Sanitized, contains no key value. */
  errorMessage?: string;
}

export interface ImageCheckResult {
  jsonTransport: { noul: ImageAttempt; box: ImageAttempt };
  /** R2.2 */
  sdkMultipart: ImageAttempt;
  /** Only a rejection at a known size can show a limit; acceptance shows a lower bound at most. */
  observedMaxSide: number | 'not determined';
  boxUsableForHighlight: boolean | 'not determined';
}

export interface BoxObservation {
  present: boolean;
  coordinates: { top: unknown; bottom: unknown; left: unknown; right: unknown } | null;
  /** All four edges are finite numbers in [0, 1]. */
  fractionsInUnitRange: boolean | 'not determined';
  /** top < bottom and left < right. */
  edgesOrdered: boolean | 'not determined';
}

export interface ImageCheckReport extends ImageCheckResult {
  status: 'ran' | 'not-run';
  notRunReason: string | null;
  fixturePath: string;
  modelRequested: string;
  requestUrl: string | 'not tested';
  /** Returned model ids per attempt, `not determined` when the response had none. */
  returnedModelIds: { noul: string | 'not determined'; box: string | 'not determined'; sdkMultipart: string | 'not determined' };
  sizeLimit: {
    ceMaxSide: number;
    fixtureWidth: number | 'not determined';
    fixtureHeight: number | 'not determined';
    fixtureLongestSide: number | 'not determined';
    fixtureWithinCeLimit: boolean | 'not determined';
    /** Larger-than-limit images are not sent by this check, so a rejection threshold is `not tested`. */
    oversizeProbe: 'not tested';
    note: string;
  };
  box: BoxObservation;
  /** Whether the box encloses the heading is a human judgment on the saved screenshot. */
  boxEnclosesSubject: 'UNJUDGED';
  boxNote: string;
}

export interface MixedStateOptions {
  fixturePath?: string;
  env?: NodeJS.ProcessEnv;
  baseURL?: string;
  model?: string;
  fetchFn?: typeof fetch;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const isEdge = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function observeBox(response: unknown): BoxObservation {
  const answers = isRecord(response) && isRecord(response.answers) ? response.answers : {};
  const boxAnswer = answers.box;
  const raw = isRecord(boxAnswer) && isRecord(boxAnswer.box) ? boxAnswer.box : null;
  if (raw === null) {
    return { present: false, coordinates: null, fractionsInUnitRange: 'not determined', edgesOrdered: 'not determined' };
  }
  const coordinates = { top: raw.top, bottom: raw.bottom, left: raw.left, right: raw.right };
  const allNumbers = Object.values(coordinates).every(isEdge);
  return {
    present: true,
    coordinates,
    fractionsInUnitRange: allNumbers ? Object.values(coordinates).every((v) => (v as number) >= 0 && (v as number) <= 1) : false,
    edgesOrdered: allNumbers
      ? (coordinates.top as number) < (coordinates.bottom as number) &&
        (coordinates.left as number) < (coordinates.right as number)
      : 'not determined',
  };
}

function returnedModel(body: unknown): string | 'not determined' {
  return isRecord(body) && typeof body.model === 'string' ? body.model : 'not determined';
}

function statusOf(err: unknown): number | undefined {
  if (isRecord(err) || err instanceof Error) {
    const s = (err as { status?: unknown }).status;
    if (typeof s === 'number') return s;
  }
  return undefined;
}

function failure(err: unknown, env: NodeJS.ProcessEnv): ImageAttempt {
  const status = statusOf(err);
  const message = err instanceof Error ? err.message : String(err);
  return {
    outcome: 'error',
    ...(status !== undefined ? { httpStatus: status } : {}),
    errorMessage: sanitize(message, env).slice(0, 2000),
  };
}

function notRun(fixturePath: string, reason: string, model: string): ImageCheckReport {
  const attempt: ImageAttempt = { outcome: 'error', errorMessage: 'not tested' };
  return {
    status: 'not-run',
    notRunReason: reason,
    fixturePath,
    modelRequested: model,
    requestUrl: 'not tested',
    jsonTransport: { noul: attempt, box: attempt },
    sdkMultipart: attempt,
    observedMaxSide: 'not determined',
    boxUsableForHighlight: 'not determined',
    returnedModelIds: { noul: 'not determined', box: 'not determined', sdkMultipart: 'not determined' },
    sizeLimit: {
      ceMaxSide: JEV_IMAGE_MAX_SIDE,
      fixtureWidth: 'not determined',
      fixtureHeight: 'not determined',
      fixtureLongestSide: 'not determined',
      fixtureWithinCeLimit: 'not determined',
      oversizeProbe: 'not tested',
      note: 'not tested: the check did not run',
    },
    box: { present: false, coordinates: null, fractionsInUnitRange: 'not determined', edgesOrdered: 'not determined' },
    boxEnclosesSubject: 'UNJUDGED',
    boxNote: 'not determined: the check did not run',
  };
}

export async function checkMixedState(options: MixedStateOptions = {}): Promise<ImageCheckReport> {
  const fixturePath = options.fixturePath ?? DEFAULT_FIXTURE;
  const env = options.env ?? process.env;
  const model = options.model ?? PINNED_MODEL;
  const baseURL = options.baseURL ?? VERCEL_BASE_URL;

  if (!existsSync(fixturePath)) return notRun(fixturePath, `fixture not found: ${fixturePath}`, model);
  const bytes = readFileSync(fixturePath);
  const pngBase64 = bytes.toString('base64');
  const dims = pngDimensions(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));

  const rawCommon = {
    model,
    state: `${STATE_TEXT} Screenshot: ${PLACEHOLDER}`,
    placeholder: PLACEHOLDER,
    pngBase64,
    baseURL,
    env,
    ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
  };

  // 1. JSON transport, image noul.
  let noulAttempt: ImageAttempt;
  let noulModel: string | 'not determined' = 'not determined';
  let requestUrl: string | 'not tested' = 'not tested';
  try {
    const r = await sendRaw({ ...rawCommon, questions: { noul: { type: 'noul', instructions: NOUL_QUESTION } } });
    requestUrl = r.requestUrl;
    if (r.ok) {
      noulAttempt = { outcome: 'ok', httpStatus: r.status };
      noulModel = returnedModel(r.body);
    } else {
      noulAttempt = { outcome: 'error', httpStatus: r.status, errorMessage: r.errorText ?? 'not determined' };
    }
  } catch (err) {
    noulAttempt = failure(err, env);
  }

  // 2. JSON transport, image box.
  let boxAttempt: ImageAttempt;
  let boxModel: string | 'not determined' = 'not determined';
  let boxBody: unknown;
  try {
    const r = await sendRaw({ ...rawCommon, questions: { box: { type: 'box', instructions: BOX_QUESTION } } });
    requestUrl = r.requestUrl;
    if (r.ok) {
      boxAttempt = { outcome: 'ok', httpStatus: r.status };
      boxModel = returnedModel(r.body);
      boxBody = r.body;
    } else {
      boxAttempt = { outcome: 'error', httpStatus: r.status, errorMessage: r.errorText ?? 'not determined' };
    }
  } catch (err) {
    boxAttempt = failure(err, env);
  }

  // 3. SDK multipart upload, one image request.
  let sdkAttempt: ImageAttempt;
  let sdkModel: string | 'not determined' = 'not determined';
  try {
    const { client } = buildClient({ baseURL, env, ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}) });
    const res = await client.systemOne(
      {
        state: { text: STATE_TEXT, screenshot: Image.fromBase64(pngBase64) },
        questions: { noul: noul(NOUL_QUESTION), box: box(BOX_QUESTION) },
        model,
      },
      { headers: { 'TypeSafe-Danger-Zone-Images': 'true' } },
    );
    sdkAttempt = { outcome: 'ok' };
    sdkModel = returnedModel(res);
  } catch (err) {
    sdkAttempt = failure(err, env);
  }

  // Box usability (R2.4): structure only. Enclosing the heading needs a human look.
  const boxObs = observeBox(boxBody);
  let boxUsable: boolean | 'not determined';
  if (boxAttempt.outcome === 'error') boxUsable = 'not determined';
  else if (!boxObs.present) boxUsable = false;
  else boxUsable = boxObs.fractionsInUnitRange === true && boxObs.edgesOrdered === true;

  // Size limit (R2.3): a rejection at a known size is the only evidence of a limit.
  const longest = dims ? Math.max(dims.width, dims.height) : 'not determined';
  const withinCe = dims ? longest !== 'not determined' && longest <= JEV_IMAGE_MAX_SIDE : 'not determined';
  const anyOk = [noulAttempt, boxAttempt, sdkAttempt].some((a) => a.outcome === 'ok');
  const sizeNote =
    dims === undefined
      ? 'not determined: fixture is not a readable PNG'
      : `fixture ${dims.width}x${dims.height} (longest ${longest}) vs CE limit ${JEV_IMAGE_MAX_SIDE}. ` +
        (anyOk
          ? `Accepted at ${longest}px, so the gateway limit is at least that for this fixture; the upper limit is not determined (no oversize image sent).`
          : 'No request accepted; whether the size caused a rejection is not determined.');

  return {
    status: 'ran',
    notRunReason: null,
    fixturePath,
    modelRequested: model,
    requestUrl,
    jsonTransport: { noul: noulAttempt, box: boxAttempt },
    sdkMultipart: sdkAttempt,
    observedMaxSide: 'not determined',
    boxUsableForHighlight: boxUsable,
    returnedModelIds: { noul: noulModel, box: boxModel, sdkMultipart: sdkModel },
    sizeLimit: {
      ceMaxSide: JEV_IMAGE_MAX_SIDE,
      fixtureWidth: dims?.width ?? 'not determined',
      fixtureHeight: dims?.height ?? 'not determined',
      fixtureLongestSide: longest,
      fixtureWithinCeLimit: withinCe,
      oversizeProbe: 'not tested',
      note: sizeNote,
    },
    box: boxObs,
    boxEnclosesSubject: 'UNJUDGED',
    boxNote:
      boxUsable === true
        ? 'Box has four finite fractions in [0, 1] with ordered edges. Whether it encloses the heading is not judged by this check.'
        : boxUsable === false
          ? 'Box missing or malformed in the response.'
          : 'not determined: the box request did not succeed.',
  };
}
