import type { TypeSafeClient } from '@typesafe-ai/sdk';
import { VERCEL_JEV_MODEL } from '../lib/client.js';
import { sanitize } from '../lib/sanitize.js';

/** Requirement 1.7: at least 30 sequential samples. */
export const MIN_SAMPLE_COUNT = 30;
export const NEXT_ACTION_OPTION_COUNT = 100;
export const NEXT_ACTION_MODEL = VERCEL_JEV_MODEL;

/**
 * OpenRouter Next_Action p95 reference, from docs/journal/v0.0/spike-jev-openrouter.md
 * section 3 (run 1: 957 ms, run 2: 864 ms; p50 785 ms / 767 ms). Run 2 is the later run.
 */
export const OPENROUTER_REFERENCE = {
  source: 'docs/journal/v0.0/spike-jev-openrouter.md section 3',
  run1: { p50Ms: 785, p95Ms: 957 },
  run2: { p50Ms: 767, p95Ms: 864 },
} as const;
export const OPENROUTER_P95_REFERENCE_MS = OPENROUTER_REFERENCE.run2.p95Ms;

export interface LatencyResult {
  sampleSize: number; // requested, >= 30
  p50Ms: number; // NaN when no sample succeeded
  p95Ms: number;
  failures: number;
}

export interface LatencyFailure {
  sampleIndex: number; // 1-based
  latencyMs: number;
  httpStatus?: number;
  errorMessage: string; // sanitized
}

export interface LatencyCheckResult extends LatencyResult {
  successes: number;
  minMs: number;
  maxMs: number;
  /** Successful latencies in send order. */
  latenciesMs: number[];
  failureDetails: LatencyFailure[];
  optionCount: number;
  modelRequested: string;
  openrouterP95ReferenceMs: number;
  openrouterReference: typeof OPENROUTER_REFERENCE;
  /** vercel p95 minus OpenRouter p95 reference; NaN when p95 is not determined. */
  p95DeltaMs: number;
}

export interface LatencyCheckOptions {
  /** Defaults to 30; values below 30 are raised to 30. */
  sampleCount?: number;
  /** Injectable for tests. */
  now?: () => number;
}

/** Nearest-rank percentile over an ascending-sorted, non-empty array (same as spike-jev-openrouter lib/stats.ts). */
export function percentile(sorted: number[], p: number): number {
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index];
}

/** Successful samples only; failures are counted separately. Empty input gives NaN. */
export function computeStats(samples: number[]): { p50: number; p95: number; min: number; max: number } {
  if (samples.length === 0) return { p50: NaN, p95: NaN, min: NaN, max: NaN };
  const sorted = [...samples].sort((a, b) => a - b);
  return { p50: percentile(sorted, 50), p95: percentile(sorted, 95), min: sorted[0], max: sorted[sorted.length - 1] };
}

/** Locally invented option labels. Question text stays in the harness (never catalog.ts). */
export function buildOptions(count: number): Record<string, string> {
  const verbs = ['click', 'focus', 'hover', 'scroll to', 'read', 'toggle', 'open', 'dismiss'];
  const targets = ['save button', 'search field', 'nav link', 'cart icon', 'filter chip', 'row menu', 'tab header', 'help link', 'theme switch', 'footer link', 'modal close', 'pager next', 'sort header'];
  const options: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const label = `opt_${String(i + 1).padStart(3, '0')}`;
    options[label] = `${verbs[i % verbs.length]} the ${targets[i % targets.length]} number ${i + 1}`;
  }
  return options;
}

function statusOf(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null) {
    const s = (err as { status?: unknown; statusCode?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode;
    if (typeof s === 'number') return s;
  }
  return undefined;
}

/**
 * Send `sampleCount` (>= 30) sequential next_action-shaped text requests (one `choice`
 * question, 100 options, no retries) and compute p50/p95 from successes only.
 * Never throws: every failure is recorded with a sanitized message.
 */
export async function checkLatency(client: TypeSafeClient, options: LatencyCheckOptions = {}): Promise<LatencyCheckResult> {
  const sampleSize = Math.max(MIN_SAMPLE_COUNT, Math.floor(options.sampleCount ?? MIN_SAMPLE_COUNT));
  const now = options.now ?? (() => performance.now());
  const choices = buildOptions(NEXT_ACTION_OPTION_COUNT);
  const body = {
    state: 'A web page is open with a form, a toolbar, a data table, a sidebar and a footer. The goal is to save the current draft.',
    questions: {
      next: {
        type: 'choice' as const,
        instructions: 'Which single action should be taken next to reach the goal?',
        criteria: choices,
      },
    },
    model: NEXT_ACTION_MODEL,
  };

  const latenciesMs: number[] = [];
  const failureDetails: LatencyFailure[] = [];
  for (let i = 0; i < sampleSize; i++) {
    const start = now();
    try {
      await client.systemOne(body);
      latenciesMs.push(now() - start);
    } catch (err) {
      const latencyMs = now() - start;
      const httpStatus = statusOf(err);
      let errorMessage: string;
      try {
        errorMessage = sanitize(err instanceof Error ? err.message : String(err));
      } catch {
        errorMessage = '[redacted: error text contained a credential value]';
      }
      failureDetails.push({ sampleIndex: i + 1, latencyMs, ...(httpStatus !== undefined ? { httpStatus } : {}), errorMessage });
    }
  }

  const stats = computeStats(latenciesMs);
  return {
    sampleSize,
    p50Ms: stats.p50,
    p95Ms: stats.p95,
    failures: failureDetails.length,
    successes: latenciesMs.length,
    minMs: stats.min,
    maxMs: stats.max,
    latenciesMs,
    failureDetails,
    optionCount: NEXT_ACTION_OPTION_COUNT,
    modelRequested: NEXT_ACTION_MODEL,
    openrouterP95ReferenceMs: OPENROUTER_P95_REFERENCE_MS,
    openrouterReference: OPENROUTER_REFERENCE,
    p95DeltaMs: stats.p95 - OPENROUTER_P95_REFERENCE_MS,
  };
}
