import { choice, noul, score } from '@typesafe-ai/sdk';
import type { SystemOneRequest } from '@typesafe-ai/sdk';
import { VERCEL_JEV_MODEL, type SpikeClient } from '../lib/client.js';
import { sanitize } from '../lib/sanitize.js';

/**
 * Model requested on the Vercel route: the documented Vercel id `typesafe-ai/jev`.
 * The returned (possibly versioned) id is recorded per sample.
 */
export const REQUESTED_MODEL = VERCEL_JEV_MODEL;

/** Synthetic state. Question text is local to the spike and must not be copied into packages/ce. */
const SYNTHETIC_STATE = {
  page: 'Checkout',
  elements: [
    { id: 'e1', role: 'button', name: 'Place order', enabled: true },
    { id: 'e2', role: 'link', name: 'Back to cart', enabled: true },
    { id: 'e3', role: 'textbox', name: 'Coupon code', enabled: true },
  ],
  lastAction: 'none',
};

export type PrimitiveKind = 'choice' | 'noul' | 'score';

interface Probe {
  kind: PrimitiveKind;
  questionName: string;
  questions: SystemOneRequest['questions'];
}

const PROBES: Probe[] = [
  {
    kind: 'choice',
    questionName: 'next',
    questions: {
      next: choice('Which element should be activated to complete the purchase?', {
        e1: 'Place order button',
        e2: 'Back to cart link',
        e3: 'Coupon code textbox',
      }),
    },
  },
  {
    kind: 'noul',
    questionName: 'has_button',
    questions: { has_button: noul('Does the page contain a button named "Place order"?') },
  },
  {
    kind: 'score',
    questionName: 'readiness',
    questions: {
      readiness: score('How ready is this page for the user to finish checkout?', [
        'Not ready: nothing actionable',
        'Partly ready: some actions available',
        'Ready: the primary action is available',
      ]),
    },
  },
];

/** The two failure-body shapes the requirements name (R1.8). */
export type ErrorShape =
  | { message: string; error_type: string }
  | { error: { message: string; type: string } };

/** `unrecognized` means a body was present but matched neither shape; `none` means no body at all. */
export type ErrorShapeKind = 'typesafe' | 'gateway' | 'unrecognized' | 'none';

export interface PrimitiveSample {
  kind: PrimitiveKind;
  outcome: 'ok' | 'error';
  latencyMs: number;
  matchesSdkTypes: boolean;
  /** Field-level mismatches against the SDK answer types. Empty when conformant. */
  typeMismatches: string[];
  returnedModelId: string | null;
  /** Observed URL the SDK requested, or 'not determined' when none was observed. */
  requestUrl: string;
  /** requestUrl === `<baseURL>/v1/systemone`. */
  requestUrlMatchesExpected: boolean;
  expectedUrl: string;
  httpStatus?: number;
  errorClass?: string;
  errorShapeKind?: ErrorShapeKind;
  errorShape?: ErrorShape;
  /** Sanitized, bounded. Never contains the key. */
  errorMessage?: string;
}

export interface BaseUrlFormResult {
  baseURL: string;
  /** 'accepted' when a probe succeeded, 'rejected' when every probe failed. */
  verdict: 'accepted' | 'rejected' | 'not tested';
  expectedUrl: string;
  observedUrls: string[];
}

export interface PrimitiveCheckResult {
  requestedModel: string;
  samples: PrimitiveSample[];
  /** Per-baseURL-form outcome (R1.5). The primary form is listed first. */
  baseUrlForms: BaseUrlFormResult[];
  /** Samples from the alternate baseURL form, when one was supplied (choice probe only). */
  alternateSamples: PrimitiveSample[];
}

/** Performs one request. Injectable for tests. */
export type SystemOneCallFn = (request: SystemOneRequest) => Promise<unknown>;

const MAX_MESSAGE = 2000;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
const isNumMap = (v: unknown): boolean => isRecord(v) && Object.values(v).every(isNum);

/** Shape check against @typesafe-ai/sdk answer types. Returns mismatching field names. */
function diffAnswer(kind: PrimitiveKind, answer: unknown): string[] {
  if (!isRecord(answer)) return ['(answer): expected object'];
  const out: string[] = [];
  if (answer.type !== kind) out.push(`type: expected "${kind}"`);
  const need = (field: string, ok: boolean, expected: string): void => {
    if (!ok) out.push(`${field}: expected ${expected}`);
  };
  if (kind === 'noul') need('noul', isNum(answer.noul), 'number');
  if (kind === 'choice') {
    need('choice', typeof answer.choice === 'string', 'string');
    need('confidence', isNum(answer.confidence), 'number');
    need('probabilities', isNumMap(answer.probabilities), 'Record<string, number>');
  }
  if (kind === 'score') {
    need('score', isNum(answer.score), 'number');
    need('confidence', isNum(answer.confidence), 'number');
    need('legend', isRecord(answer.legend), 'Record');
    need('probabilities', isNumMap(answer.probabilities), 'Record<string, number>');
  }
  return out;
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Classify a failure body as `{message, error_type}` or `{error:{message,type}}` (R1.8). */
export function classifyErrorBody(body: unknown): { kind: ErrorShapeKind; shape?: ErrorShape } {
  let b = body;
  if (typeof b === 'string') b = tryParse(b);
  if (!isRecord(b)) return { kind: b === undefined || b === null ? 'none' : 'unrecognized' };
  if (typeof b.message === 'string' && typeof b.error_type === 'string') {
    return { kind: 'typesafe', shape: { message: b.message, error_type: b.error_type } };
  }
  if (isRecord(b.error) && typeof b.error.message === 'string' && typeof b.error.type === 'string') {
    return { kind: 'gateway', shape: { error: { message: b.error.message, type: b.error.type } } };
  }
  return { kind: 'unrecognized' };
}

/** Find a parseable body on an SDK error: `body`, `error`, then JSON embedded in the message. */
function extractBody(err: unknown, message: string): unknown {
  if (isRecord(err)) {
    if (err.body !== undefined) return err.body;
    if (err.error !== undefined) return err.error;
  }
  const start = message.indexOf('{');
  return start >= 0 ? tryParse(message.slice(start)) : undefined;
}

function sanitizeShape(shape: ErrorShape, env: NodeJS.ProcessEnv): ErrorShape {
  if ('error' in shape) {
    return {
      error: { message: sanitize(shape.error.message, env), type: sanitize(shape.error.type, env) },
    };
  }
  return { message: sanitize(shape.message, env), error_type: sanitize(shape.error_type, env) };
}

async function runProbe(
  probe: Probe,
  spike: SpikeClient,
  call: SystemOneCallFn,
  env: NodeJS.ProcessEnv,
  now: () => number,
): Promise<PrimitiveSample> {
  const request: SystemOneRequest = {
    state: SYNTHETIC_STATE,
    questions: probe.questions,
    model: REQUESTED_MODEL,
  };
  const expectedUrl = `${spike.baseURL.replace(/\/+$/, '')}/v1/systemone`;
  const before = spike.requestedUrls.length;
  const start = now();

  let base: Pick<PrimitiveSample, 'kind' | 'latencyMs' | 'expectedUrl'>;
  let result: Omit<PrimitiveSample, 'kind' | 'latencyMs' | 'expectedUrl' | 'requestUrl' | 'requestUrlMatchesExpected'>;
  try {
    const response = await call(request);
    base = { kind: probe.kind, latencyMs: now() - start, expectedUrl };
    const r = isRecord(response) ? response : {};
    const answers = isRecord(r.answers) ? r.answers : undefined;
    const typeMismatches = diffAnswer(probe.kind, answers?.[probe.questionName]);
    result = {
      outcome: 'ok',
      matchesSdkTypes: typeMismatches.length === 0,
      typeMismatches,
      returnedModelId: typeof r.model === 'string' ? sanitize(r.model, env) : null,
    };
  } catch (err) {
    base = { kind: probe.kind, latencyMs: now() - start, expectedUrl };
    const isObj = isRecord(err);
    const message = err instanceof Error ? err.message : isObj && typeof err.message === 'string' ? err.message : String(err);
    const status = isObj ? (typeof err.status === 'number' ? err.status : typeof err.statusCode === 'number' ? err.statusCode : undefined) : undefined;
    const { kind, shape } = classifyErrorBody(extractBody(err, message));
    result = {
      outcome: 'error',
      matchesSdkTypes: false,
      typeMismatches: [],
      returnedModelId: null,
      ...(status !== undefined ? { httpStatus: status } : {}),
      errorClass: err instanceof Error ? err.constructor.name : 'NonError',
      errorShapeKind: kind,
      ...(shape ? { errorShape: sanitizeShape(shape, env) } : {}),
      errorMessage: sanitize(message.slice(0, MAX_MESSAGE), env),
    };
  }

  const observed = spike.requestedUrls.slice(before);
  const requestUrl = observed.length > 0 ? observed[observed.length - 1]! : 'not determined';
  return { ...base, ...result, requestUrl, requestUrlMatchesExpected: requestUrl === expectedUrl };
}

function formResult(spike: SpikeClient, samples: PrimitiveSample[]): BaseUrlFormResult {
  const expectedUrl = `${spike.baseURL.replace(/\/+$/, '')}/v1/systemone`;
  const verdict = samples.length === 0 ? 'not tested' : samples.some((s) => s.outcome === 'ok') ? 'accepted' : 'rejected';
  return { baseURL: spike.baseURL, verdict, expectedUrl, observedUrls: [...spike.requestedUrls] };
}

export interface CheckPrimitivesOptions {
  /** Second client built with the other baseURL form; only the choice probe is sent through it. */
  alternate?: SpikeClient;
  env?: NodeJS.ProcessEnv;
  /** Injectable for tests. Defaults to `spike.client.systemOne`. */
  call?: SystemOneCallFn;
  alternateCall?: SystemOneCallFn;
  now?: () => number;
}

/**
 * Send one choice, one noul and one score through the SDK transport, then one choice through
 * the alternate baseURL form. A failed call is recorded and does not stop the others. No retries.
 */
export async function checkPrimitives(
  primary: SpikeClient,
  options: CheckPrimitivesOptions = {},
): Promise<PrimitiveCheckResult> {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => performance.now());
  const call: SystemOneCallFn = options.call ?? ((r) => primary.client.systemOne(r));

  const samples: PrimitiveSample[] = [];
  for (const probe of PROBES) samples.push(await runProbe(probe, primary, call, env, now));

  const alternateSamples: PrimitiveSample[] = [];
  const baseUrlForms: BaseUrlFormResult[] = [formResult(primary, samples)];
  if (options.alternate) {
    const alt = options.alternate;
    const altCall: SystemOneCallFn = options.alternateCall ?? ((r) => alt.client.systemOne(r));
    alternateSamples.push(await runProbe(PROBES[0]!, alt, altCall, env, now));
    baseUrlForms.push(formResult(alt, alternateSamples));
  }

  return { requestedModel: REQUESTED_MODEL, samples, baseUrlForms, alternateSamples };
}
