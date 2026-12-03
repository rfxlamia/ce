/**
 * Experiment configuration, deterministic schedule, request and cost guard, Sample_Record writer.
 *
 * Live requests go through `sendFinalImage()` of `packages/ce/src/jev/probe.ts`, which builds the
 * Final_Image_Request with `finalImageQuestions()` unchanged. The `fetch` handed to it is wrapped
 * so that every network attempt must have been reserved against the approved request cap.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { finalImageQuestions } from '../../packages/ce/src/jev/catalog.js';
import type { JevGateway } from '../../packages/ce/src/jev/gateway.js';
import { JEV_IMAGE_MAX_SIDE } from '../../packages/ce/src/jev/limits.js';
import { sendFinalImage } from '../../packages/ce/src/jev/probe.js';
import type { JsonFetch } from '../../packages/ce/src/jev/transport-json.js';
import { REACHED_THRESHOLD } from '../../packages/ce/src/runtime/constants.js';
import { colorTypeOf, dimensionsOf, inspectImage, sha256Hex, type ImageInfo } from './inspect.js';
import { DEFAULT_JPEG_QUALITY, ENCODER_SETTINGS, variantExtension, type VariantId } from './variants.js';

export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

export type GroundTruth = 'expected_reached' | 'expected_not_reached';
export type Provider = 'openrouter' | 'typesafe';
export type Mode = 'live' | 'dry-run';

export interface ExperimentCase {
  id: string;
  claim: string;
  groundTruth: GroundTruth;
  source: string;
  kind: 'tall' | 'control';
  variants: VariantId[];
}

export interface ExperimentConfig {
  id: string;
  seed: number;
  samplesPerCell: number;
  jpegQuality: number;
  provider: Provider;
  model: string;
  requestCap: number;
  preflightMax: number;
  sources: Record<string, { path: string; sha256: string }>;
  cases: ExperimentCase[];
  preflight: Array<{ case: string; variant: VariantId }>;
}

const VARIANTS: readonly VariantId[] = ['A', 'A_prime', 'B', 'C', 'Control', 'A_identity'];

function fail(message: string): never {
  throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Resolves a repository-relative path. */
export function repoPath(relative: string): string {
  return resolve(REPO_ROOT, relative);
}

export function plannedMainRequests(config: ExperimentConfig): number {
  return config.cases.reduce((sum, c) => sum + c.variants.length * config.samplesPerCell, 0);
}

/** Parses and validates `experiment.json`. Does not read the source files. */
export function parseExperiment(text: string): ExperimentConfig {
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw)) fail('experiment.json must be an object');
  const str = (v: unknown, name: string): string => (typeof v === 'string' && v.length > 0 ? v : fail(`${name} must be a non-empty string`));
  const int = (v: unknown, name: string, min: number): number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min ? v : fail(`${name} must be an integer >= ${min}`);
  const provider = raw['provider'];
  if (provider !== 'openrouter' && provider !== 'typesafe') fail('provider must be openrouter or typesafe');
  const sourcesRaw = raw['sources'];
  if (!isRecord(sourcesRaw)) fail('sources must be an object');
  const sources: ExperimentConfig['sources'] = {};
  for (const [id, entry] of Object.entries(sourcesRaw)) {
    if (!isRecord(entry)) fail(`sources.${id} must be an object`);
    const sha = str(entry['sha256'], `sources.${id}.sha256`);
    if (!/^[0-9a-f]{64}$/.test(sha)) fail(`sources.${id}.sha256 must be 64 lowercase hex characters`);
    sources[id] = { path: str(entry['path'], `sources.${id}.path`), sha256: sha };
  }
  const casesRaw = raw['cases'];
  if (!Array.isArray(casesRaw) || casesRaw.length === 0) fail('cases must be a non-empty array');
  const ids = new Set<string>();
  const cases: ExperimentCase[] = casesRaw.map((c: unknown, i) => {
    if (!isRecord(c)) fail(`cases[${i}] must be an object`);
    const id = str(c['id'], `cases[${i}].id`);
    if (ids.has(id)) fail(`duplicate case id ${id}`);
    ids.add(id);
    const groundTruth = c['groundTruth'];
    if (groundTruth !== 'expected_reached' && groundTruth !== 'expected_not_reached') fail(`case ${id}: groundTruth is missing or invalid`);
    const kind = c['kind'];
    if (kind !== 'tall' && kind !== 'control') fail(`case ${id}: kind must be tall or control`);
    const source = str(c['source'], `case ${id}.source`);
    if (sources[source] === undefined) fail(`case ${id}: unknown source ${source}`);
    const variants = c['variants'];
    if (!Array.isArray(variants) || variants.length === 0 || !variants.every((v) => VARIANTS.includes(v as VariantId))) {
      fail(`case ${id}: variants must be a non-empty list of known variant ids`);
    }
    return { id, claim: str(c['claim'], `case ${id}.claim`), groundTruth, source, kind, variants: variants as VariantId[] };
  });
  const preflightRaw = raw['preflight'] ?? [];
  if (!Array.isArray(preflightRaw)) fail('preflight must be an array');
  const preflight = preflightRaw.map((p: unknown, i) => {
    if (!isRecord(p)) fail(`preflight[${i}] must be an object`);
    const caseId = str(p['case'], `preflight[${i}].case`);
    const variant = p['variant'] as VariantId;
    const found = cases.find((c) => c.id === caseId);
    if (found === undefined || !found.variants.includes(variant)) fail(`preflight[${i}] names a case or variant that is not planned`);
    return { case: caseId, variant };
  });
  const config: ExperimentConfig = {
    id: str(raw['id'], 'id'),
    seed: int(raw['seed'], 'seed', 0),
    samplesPerCell: int(raw['samplesPerCell'], 'samplesPerCell', 10),
    jpegQuality: typeof raw['jpegQuality'] === 'number' ? raw['jpegQuality'] : DEFAULT_JPEG_QUALITY,
    provider,
    model: str(raw['model'], 'model'),
    requestCap: int(raw['requestCap'], 'requestCap', 1),
    preflightMax: int(raw['preflightMax'], 'preflightMax', 0),
    sources,
    cases,
    preflight,
  };
  if (config.preflight.length > config.preflightMax) fail('preflight lists more requests than preflightMax');
  const planned = plannedMainRequests(config) + config.preflight.length;
  if (planned > config.requestCap) fail(`planned ${planned} attempts exceed requestCap ${config.requestCap}`);
  return config;
}

/** Loads `experiment.json` and checks every source file against its recorded SHA-256 (R3.3). */
export function loadExperiment(configPath: string): { config: ExperimentConfig; sources: Map<string, Uint8Array>; configSha256: string } {
  const text = readFileSync(configPath, 'utf8');
  const config = parseExperiment(text);
  const sources = new Map<string, Uint8Array>();
  for (const [id, entry] of Object.entries(config.sources)) {
    const bytes = new Uint8Array(readFileSync(repoPath(entry.path)));
    const actual = sha256Hex(bytes);
    if (actual !== entry.sha256) fail(`source ${id} SHA-256 is ${actual}, expected ${entry.sha256}`);
    sources.set(id, bytes);
  }
  return { config, sources, configSha256: sha256Hex(new Uint8Array(Buffer.from(text, 'utf8'))) };
}

// ---------------------------------------------------------------------------------------------
// Deterministic schedule
// ---------------------------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ScheduleItem {
  caseId: string;
  variant: VariantId;
  sampleNumber: number;
  scheduleIndex: number;
}

/** For each sample number, all cells in a seeded shuffled order. Every variant appears once per round. */
export function buildSchedule(cells: Array<{ caseId: string; variant: VariantId }>, samplesPerCell: number, seed: number): ScheduleItem[] {
  const rand = mulberry32(seed);
  const out: ScheduleItem[] = [];
  for (let k = 1; k <= samplesPerCell; k++) {
    const round = [...cells];
    for (let i = round.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [round[i], round[j]] = [round[j]!, round[i]!];
    }
    for (const cell of round) out.push({ ...cell, sampleNumber: k, scheduleIndex: out.length });
  }
  return out;
}

export function cellsOf(config: ExperimentConfig): Array<{ caseId: string; variant: VariantId }> {
  return config.cases.flatMap((c) => c.variants.map((variant) => ({ caseId: c.id, variant })));
}

// ---------------------------------------------------------------------------------------------
// Approval, pricing, budget
// ---------------------------------------------------------------------------------------------

export interface Pricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  perImageFeeUsd: number;
  minimumChargeUsd: number;
  source: string;
  readOn: string;
  /** Charges the human could not verify from the provider. Required, and may be empty. Never read as zero cost. */
  unverifiedCharges: string[];
}

export interface Approval {
  gate: 2;
  approvedBy: string;
  approvedAt: string;
  maxRequests: number;
  maxTotalCostUsd: number;
  maxRequestCostUsd: number;
  /** Credit limit set on the dedicated provider API key, or null when none is set. Recorded, not enforced here. */
  providerKeyLimitUsd: number | null;
  pricing: Pricing;
}

export function parseApproval(text: string): Approval {
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw)) fail('approval must be an object');
  if (raw['gate'] !== 2) fail('approval.gate must be 2');
  const num = (v: unknown, name: string): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fail(`${name} must be a non-negative number`));
  const pos = (v: unknown, name: string): number => { const n = num(v, name); return n > 0 ? n : fail(`${name} must be greater than 0`); };
  const str = (v: unknown, name: string): string => (typeof v === 'string' && v.length > 0 ? v : fail(`${name} must be a non-empty string`));
  const strList = (v: unknown, name: string): string[] =>
    Array.isArray(v) && v.every((s) => typeof s === 'string' && s.trim().length > 0) ? (v as string[]) : fail(`${name} must be an array of non-empty strings (use [] only when every charge is verified)`);
  if (!('providerKeyLimitUsd' in raw)) fail('providerKeyLimitUsd must be present: a number, or null when no provider key limit is set');
  const pricing = raw['pricing'];
  if (!isRecord(pricing)) fail('approval.pricing must be an object');
  return {
    gate: 2,
    approvedBy: str(raw['approvedBy'], 'approvedBy'),
    approvedAt: str(raw['approvedAt'], 'approvedAt'),
    maxRequests: pos(raw['maxRequests'], 'maxRequests'),
    maxTotalCostUsd: pos(raw['maxTotalCostUsd'], 'maxTotalCostUsd'),
    maxRequestCostUsd: pos(raw['maxRequestCostUsd'], 'maxRequestCostUsd'),
    providerKeyLimitUsd: raw['providerKeyLimitUsd'] === null ? null : pos(raw['providerKeyLimitUsd'], 'providerKeyLimitUsd'),
    pricing: {
      inputPerMillionUsd: num(pricing['inputPerMillionUsd'], 'pricing.inputPerMillionUsd'),
      outputPerMillionUsd: num(pricing['outputPerMillionUsd'], 'pricing.outputPerMillionUsd'),
      perImageFeeUsd: num(pricing['perImageFeeUsd'], 'pricing.perImageFeeUsd'),
      minimumChargeUsd: num(pricing['minimumChargeUsd'], 'pricing.minimumChargeUsd'),
      source: str(pricing['source'], 'pricing.source'),
      readOn: str(pricing['readOn'], 'pricing.readOn'),
      unverifiedCharges: strList(pricing['unverifiedCharges'], 'pricing.unverifiedCharges'),
    },
  };
}

export interface Usage {
  input_tokens: number | null;
  output_tokens: number | null;
}

/**
 * Cost of one request in USD. Prices are per million tokens, so each is divided by 1,000,000 per
 * token. The result is never below the minimum charge. Without reported token counts the cost is
 * unknown, and the conservative per-request bound is charged instead.
 */
export function requestCostUsd(usage: Usage | undefined, pricing: Pricing, maxRequestCostUsd: number): { costUsd: number; basis: 'usage' | 'bound' } {
  if (usage === undefined || usage.input_tokens === null || usage.output_tokens === null) {
    return { costUsd: maxRequestCostUsd, basis: 'bound' };
  }
  const tokens =
    usage.input_tokens * (pricing.inputPerMillionUsd / 1_000_000) +
    usage.output_tokens * (pricing.outputPerMillionUsd / 1_000_000);
  return { costUsd: Math.max(pricing.minimumChargeUsd, tokens + pricing.perImageFeeUsd), basis: 'usage' };
}

export class BudgetStop extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'BudgetStop';
  }
}

export class Budget {
  attempts = 0;
  httpCalls = 0;
  spentUsd = 0;
  stopReason: string | undefined;

  constructor(
    readonly limits: { maxRequests: number; maxTotalCostUsd: number; maxRequestCostUsd: number },
    readonly pricing: Pricing,
  ) {}

  /** Reserves one network attempt. Returns the reason when it must not be sent. */
  reserve(): string | undefined {
    if (this.stopReason !== undefined) return this.stopReason;
    if (this.attempts + 1 > this.limits.maxRequests) return (this.stopReason = `request cap of ${this.limits.maxRequests} reached`);
    if (this.spentUsd + this.limits.maxRequestCostUsd > this.limits.maxTotalCostUsd + 1e-12) {
      return (this.stopReason = 'the next request could exceed the approved maximum cost');
    }
    this.attempts += 1;
    return undefined;
  }

  charge(usage: Usage | undefined): { costUsd: number; basis: 'usage' | 'bound' } {
    const cost = requestCostUsd(usage, this.pricing, this.limits.maxRequestCostUsd);
    this.spentUsd += cost.costUsd;
    if (cost.costUsd > this.limits.maxRequestCostUsd + 1e-12) {
      this.stopReason ??= 'a request cost more than the per-request bound';
    }
    return cost;
  }
}

/** Every HTTP call must follow a reservation. A call without one is blocked. */
export function guardedFetch(budget: Budget, inner: JsonFetch): JsonFetch {
  return async (input, init) => {
    budget.httpCalls += 1;
    if (budget.httpCalls > budget.attempts) {
      budget.stopReason ??= 'a network attempt without a reservation was blocked';
      throw new BudgetStop(budget.stopReason);
    }
    return inner(input, init);
  };
}

// ---------------------------------------------------------------------------------------------
// Senders
// ---------------------------------------------------------------------------------------------

export interface SendResult {
  ok: boolean;
  latencyMs: number;
  model?: string;
  usage?: Usage;
  status?: number;
  errorText?: string;
  stateReached?: number;
}

export type Sender = (claim: string, bytes: Uint8Array) => Promise<SendResult>;

function noulOf(answers: Record<string, unknown> | undefined): number | undefined {
  const a = answers?.['state_reached'];
  return isRecord(a) && a['type'] === 'noul' && typeof a['noul'] === 'number' ? a['noul'] : undefined;
}

/** Live and dry-run sender: one `sendFinalImage()` call per Sample (rate-limit retries off). */
export function probeSender(options: { provider: Provider; apiKey: string; model: string; fetch: JsonFetch }): Sender {
  return async (claim, bytes) => {
    const r = await sendFinalImage({ ...options, imageBytes: bytes, claim });
    const stateReached = noulOf(r.answers);
    return {
      ok: r.ok,
      latencyMs: r.latencyMs,
      ...(r.model !== undefined ? { model: r.model } : {}),
      ...(r.usage !== undefined ? { usage: r.usage } : {}),
      ...(r.status !== undefined ? { status: r.status } : {}),
      ...(r.errorText !== undefined ? { errorText: r.errorText } : {}),
      ...(stateReached !== undefined ? { stateReached } : {}),
    };
  };
}

/** Sender backed by any JevGateway (tests use FakeJevGateway). */
export function gatewaySender(gateway: JevGateway): Sender {
  return async (claim, bytes) => {
    const started = performance.now();
    try {
      const r = await gateway.ask(finalImageQuestions(claim, bytes));
      const stateReached = noulOf(r.answers as Record<string, unknown>);
      return { ok: true, latencyMs: performance.now() - started, model: r.model, usage: r.usage, ...(stateReached !== undefined ? { stateReached } : {}) };
    } catch (error) {
      return { ok: false, latencyMs: performance.now() - started, errorText: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : 'unknown error' };
    }
  };
}

/** Synthetic `fetch` for the dry-run. Its answers carry no information about Jev. */
export function dryRunFetch(): JsonFetch {
  const rand = mulberry32(20261202);
  return async (_input, init) => {
    const body = JSON.parse(String(init.body)) as { state?: unknown; assets?: Record<string, { data_base64?: string }> };
    const stateText = (typeof body.state === 'string' ? body.state : JSON.stringify(body.state)).replace(/<image:[0-9a-f]{32}>/g, '<image>');
    const image = Object.values(body.assets ?? {})[0]?.data_base64 ?? '';
    const digest = createHash('sha256').update(stateText).update(image).digest();
    const p = Math.min(1, Math.max(0, 0.05 + 0.9 * (digest.readUInt32BE(0) / 0xffffffff) + (rand() - 0.5) * 0.04));
    return new Response(
      JSON.stringify({
        model: 'typesafe/jev-1.14-dryrun',
        answers: {
          state_reached: { type: 'noul', noul: p },
          locate_subject: { type: 'box', box: { top: 0.25, bottom: 0.75, left: 0.25, right: 0.75 }, confidence: 0.9 },
        },
        usage: { input_tokens: 1000 + Math.floor(image.length / 100), output_tokens: 10 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
}

/** Synthetic approval for the dry-run. The prices are round test numbers, not Jev prices. */
export function syntheticApproval(maxRequests: number): Approval {
  return {
    gate: 2,
    approvedBy: 'dry-run',
    approvedAt: 'dry-run',
    maxRequests,
    maxTotalCostUsd: 1000,
    maxRequestCostUsd: 1,
    providerKeyLimitUsd: null,
    pricing: { inputPerMillionUsd: 1, outputPerMillionUsd: 1, perImageFeeUsd: 0, minimumChargeUsd: 0, source: 'synthetic', readOn: 'dry-run', unverifiedCharges: ['synthetic dry-run: no real price'] },
  };
}

/** Largest request the provider accepts, in tokens (context length, official OpenRouter catalog). */
export const JEV_CONTEXT_TOKENS = 262_144;

/**
 * Offline review of a Gate 2 approval file. Errors block a live run. Warnings do not.
 * It checks the file against the experiment and against the rules the runner enforces. It cannot
 * check that the prices are true: a human verifies them against the provider's own source.
 */
export function approvalProblems(approval: Approval, config: Pick<ExperimentConfig, 'requestCap'>): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (approval.maxRequests > config.requestCap) errors.push(`maxRequests ${approval.maxRequests} is above the planned cap ${config.requestCap}`);
  if (approval.maxRequestCostUsd > approval.maxTotalCostUsd) errors.push('maxRequestCostUsd is above maxTotalCostUsd, so no request could be sent');
  if (!/^https:\/\/\S+$/.test(approval.pricing.source)) errors.push('pricing.source must be an https URL of the provider source');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(approval.pricing.readOn) || Number.isNaN(Date.parse(approval.pricing.readOn))) errors.push('pricing.readOn must be a date, YYYY-MM-DD');
  if (Number.isNaN(Date.parse(approval.approvedAt))) errors.push('approvedAt must be a date');
  if (/[<>]/.test(approval.approvedBy) || /[<>]/.test(approval.pricing.source)) errors.push('a placeholder in angle brackets was left in the file');
  if (approval.pricing.inputPerMillionUsd <= 0) errors.push('pricing.inputPerMillionUsd must be greater than 0: a missing price is not a free price');
  const worst = approval.maxRequestCostUsd * approval.maxRequests;
  if (approval.maxTotalCostUsd < worst) warnings.push(`maxTotalCostUsd ${approval.maxTotalCostUsd} is below ${approval.maxRequests} x maxRequestCostUsd = ${worst}; the guard can stop the run early`);
  const contextBound = JEV_CONTEXT_TOKENS * (approval.pricing.inputPerMillionUsd / 1_000_000) + JEV_CONTEXT_TOKENS * (approval.pricing.outputPerMillionUsd / 1_000_000) + approval.pricing.perImageFeeUsd;
  if (approval.maxRequestCostUsd < contextBound) warnings.push(`maxRequestCostUsd ${approval.maxRequestCostUsd} is below the context-window upper bound ${contextBound.toFixed(8)} (${JEV_CONTEXT_TOKENS} tokens at the listed prices); a request with more tokens than the bound stops the run`);
  if (approval.pricing.perImageFeeUsd === 0 && approval.pricing.minimumChargeUsd === 0) warnings.push('no image fee and no minimum charge are assumed; confirm both from the provider source');
  if (approval.pricing.unverifiedCharges.length === 0) warnings.push('unverifiedCharges is empty: the file claims every charge is verified from the provider');
  if (approval.providerKeyLimitUsd === null) warnings.push('no provider-side key credit limit is recorded; the local guard is then the only spending control, and it counts tokens and cannot see an unlisted charge');
  else if (approval.providerKeyLimitUsd > approval.maxTotalCostUsd) warnings.push(`providerKeyLimitUsd ${approval.providerKeyLimitUsd} is above maxTotalCostUsd ${approval.maxTotalCostUsd}; the key limit then adds little control`);
  else if (approval.providerKeyLimitUsd < approval.maxTotalCostUsd) warnings.push(`providerKeyLimitUsd ${approval.providerKeyLimitUsd} is below maxTotalCostUsd ${approval.maxTotalCostUsd}; the provider can stop the run before the local budget does`);
  return { errors, warnings };
}

// ---------------------------------------------------------------------------------------------
// Live gate
// ---------------------------------------------------------------------------------------------

export function keyVariable(provider: Provider): string {
  return provider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'TYPESAFE_API_KEY';
}

export type LivePlan =
  | { ok: true; apiKey: string; approval: Approval }
  | { ok: false; exitCode: 2 | 3; message: string };

/**
 * Checks, in this order, before any request: the CI refusal, the Gate 2 approval file, the key.
 * The key is read last and only when everything else passed. Messages never contain a key value.
 */
export function planLive(options: {
  env: Record<string, string | undefined>;
  allowCi: boolean;
  provider: Provider;
  approvalPath: string | undefined;
  requestCap: number;
}): LivePlan {
  const { env, provider } = options;
  if (env['CI'] !== undefined && env['CI'] !== '' && !options.allowCi) {
    return { ok: false, exitCode: 2, message: 'refusing to send real requests while CI is set (pass --allow-ci to override)' };
  }
  if (options.approvalPath === undefined) {
    return { ok: false, exitCode: 2, message: 'live mode needs --approval <gate2-approval.json> written by a human' };
  }
  let approval: Approval;
  try {
    approval = parseApproval(readFileSync(options.approvalPath, 'utf8'));
  } catch (error) {
    return { ok: false, exitCode: 2, message: `approval file is not usable: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (approval.maxRequests > options.requestCap) {
    return { ok: false, exitCode: 2, message: `approval allows ${approval.maxRequests} requests, more than the planned cap ${options.requestCap}` };
  }
  const variable = keyVariable(provider);
  const apiKey = env[variable];
  if (apiKey === undefined || apiKey === '') {
    return { ok: false, exitCode: 3, message: `${variable} is not set` };
  }
  return { ok: true, apiKey, approval };
}

// ---------------------------------------------------------------------------------------------
// Records and the run loop
// ---------------------------------------------------------------------------------------------

export interface SampleRecord {
  type: 'sample';
  phase: 'preflight' | 'main';
  mode: Mode;
  caseId: string;
  claimId: string;
  groundTruth: GroundTruth;
  screenshotId: string;
  variant: VariantId;
  sampleNumber: number;
  scheduleIndex: number;
  imageFormat: 'png' | 'jpeg' | 'unknown';
  colorType: number | 'jpeg' | null;
  bitDepth: number | null;
  width: number | null;
  height: number | null;
  fileBytes: number;
  imageSha256: string;
  modelRequested: string;
  modelReturned: string | null;
  stateReached: number | null;
  finalState: 'reached' | 'not_reached' | null;
  latencyMs: number;
  httpAttempts: 1;
  status: number | null;
  error: string | null;
  usage: { inputTokens: number | null; outputTokens: number | null };
  costUsd: number;
  costBasis: 'usage' | 'bound';
}

export function finalStateOf(p: number | null): 'reached' | 'not_reached' | null {
  // Same rule as `finish()` in runtime/loop.ts: `stateReached >= REACHED_THRESHOLD`.
  return p === null ? null : p >= REACHED_THRESHOLD ? 'reached' : 'not_reached';
}

export type ImageStore = (caseId: string, variant: VariantId) => Uint8Array;

export function assertNoSecret(line: string, secrets: readonly string[]): void {
  for (const secret of secrets) {
    if (secret.length > 0 && line.includes(secret)) throw new Error('refusing to write a line that contains a secret');
  }
}

export interface RunOptions {
  config: ExperimentConfig;
  mode: Mode;
  images: ImageStore;
  send: Sender;
  budget: Budget;
  outFile: string;
  secrets: readonly string[];
  header: Record<string, unknown>;
}

export interface RunSummary {
  records: number;
  preflightRecords: number;
  attempts: number;
  httpCalls: number;
  spentUsd: number;
  stopReason: string | undefined;
  plannedMain: number;
}

function gitHead(): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

export function environmentInfo(): Record<string, unknown> {
  return { platform: process.platform, arch: process.arch, node: process.version, gitCommit: gitHead() };
}

export async function runExperiment(options: RunOptions): Promise<RunSummary> {
  const { config, mode, images, send, budget, outFile, secrets } = options;
  if (existsSync(outFile)) throw new Error(`${outFile} already exists; refusing to append to an old run`);
  mkdirSync(dirname(outFile), { recursive: true });

  const cases = new Map(config.cases.map((c) => [c.id, c]));
  const infoCache = new Map<string, { bytes: Uint8Array; info: ImageInfo }>();
  const imageOf = (caseId: string, variant: VariantId): { bytes: Uint8Array; info: ImageInfo } => {
    const key = `${caseId}|${variant}`;
    let hit = infoCache.get(key);
    if (hit === undefined) {
      const bytes = images(caseId, variant);
      hit = { bytes, info: inspectImage(bytes) };
      infoCache.set(key, hit);
    }
    return hit;
  };

  const schedule = buildSchedule(cellsOf(config), config.samplesPerCell, config.seed);
  const plannedMain = plannedMainRequests(config);
  const headerLine = JSON.stringify({
    type: 'header',
    experimentId: config.id,
    mode,
    provider: config.provider,
    modelRequested: config.model,
    requestOptions: { transport: 'json', rateLimitRetries: 0, concurrency: 1, timeoutMs: 30000 },
    seed: config.seed,
    samplesPerCell: config.samplesPerCell,
    jpegQuality: config.jpegQuality,
    encoder: ENCODER_SETTINGS,
    jevImageMaxSide: JEV_IMAGE_MAX_SIDE,
    reachedThreshold: REACHED_THRESHOLD,
    requestCap: budget.limits.maxRequests,
    maxTotalCostUsd: budget.limits.maxTotalCostUsd,
    maxRequestCostUsd: budget.limits.maxRequestCostUsd,
    pricing: budget.pricing,
    plannedMain,
    preflight: config.preflight,
    cases: config.cases.map((c) => ({ id: c.id, claim: c.claim, groundTruth: c.groundTruth, source: c.source, variants: c.variants })),
    schedule: schedule.map((s) => [s.scheduleIndex, s.caseId, s.variant, s.sampleNumber]),
    ...environmentInfo(),
    ...options.header,
  });
  assertNoSecret(headerLine, secrets);
  writeFileSync(outFile, `${headerLine}\n`);

  let records = 0;
  let preflightRecords = 0;
  let preflightFailed = false;
  const preflightProblems = new Set<string>();
  let preflightCost = 0;
  let stopReason: string | undefined;

  const step = async (phase: 'preflight' | 'main', item: ScheduleItem): Promise<boolean> => {
    const reason = budget.reserve();
    if (reason !== undefined) { stopReason = reason; return false; }
    const c = cases.get(item.caseId)!;
    const { bytes, info } = imageOf(item.caseId, item.variant);
    const result = await send(c.claim, bytes);
    if (budget.stopReason !== undefined && !result.ok && result.stateReached === undefined && budget.httpCalls > budget.attempts) {
      stopReason = budget.stopReason;
      return false;
    }
    const cost = budget.charge(result.usage);
    const dims = dimensionsOf(info);
    const stateReached = result.ok && result.stateReached !== undefined ? result.stateReached : null;
    const record: SampleRecord = {
      type: 'sample',
      phase,
      mode,
      caseId: c.id,
      claimId: c.id,
      groundTruth: c.groundTruth,
      screenshotId: c.source,
      variant: item.variant,
      sampleNumber: item.sampleNumber,
      scheduleIndex: item.scheduleIndex,
      imageFormat: info.format,
      colorType: colorTypeOf(info),
      bitDepth: info.format === 'png' ? info.bitDepth : null,
      width: dims?.width ?? null,
      height: dims?.height ?? null,
      fileBytes: info.fileBytes,
      imageSha256: info.sha256,
      modelRequested: config.model,
      modelReturned: result.model ?? null,
      stateReached,
      finalState: finalStateOf(stateReached),
      latencyMs: Math.round(result.latencyMs),
      httpAttempts: 1,
      status: result.status ?? (result.ok ? 200 : null),
      error: result.ok ? null : (result.errorText ?? 'request failed'),
      usage: { inputTokens: result.usage?.input_tokens ?? null, outputTokens: result.usage?.output_tokens ?? null },
      costUsd: cost.costUsd,
      costBasis: cost.basis,
    };
    const line = JSON.stringify(record);
    assertNoSecret(line, secrets);
    appendFileSync(outFile, `${line}\n`);
    if (phase === 'preflight') {
      preflightRecords += 1;
      preflightCost += cost.costUsd;
      if (!result.ok || stateReached === null) preflightFailed = true;
      if (result.ok && (result.usage === undefined || result.usage.input_tokens === null || result.usage.output_tokens === null)) {
        preflightProblems.add('usage accounting is unavailable: the response carries no token counts');
      }
      if (result.ok && result.model !== undefined && !result.model.startsWith(config.model)) {
        preflightProblems.add(`model identity differs: requested ${config.model}, the response says ${result.model}`);
      }
    } else records += 1;
    if (budget.stopReason !== undefined) { stopReason = budget.stopReason; return false; }
    return true;
  };

  let proceed = true;
  for (const [i, p] of config.preflight.entries()) {
    proceed = await step('preflight', { caseId: p.case, variant: p.variant, sampleNumber: 0, scheduleIndex: i });
    if (!proceed) break;
  }
  if (proceed && config.preflight.length > 0) {
    if (preflightFailed) {
      stopReason = 'a preflight request failed';
      proceed = false;
    } else if (preflightProblems.size > 0) {
      stopReason = `preflight check failed: ${[...preflightProblems].join('; ')}`;
      proceed = false;
    } else {
      const projected = budget.spentUsd + (preflightCost / config.preflight.length) * plannedMain;
      if (projected > budget.limits.maxTotalCostUsd) {
        stopReason = `projected cost ${projected} exceeds the approved maximum ${budget.limits.maxTotalCostUsd}`;
        proceed = false;
      }
    }
  }
  if (proceed) {
    for (const item of schedule) {
      if (!(await step('main', item))) break;
    }
  }
  return { records, preflightRecords, attempts: budget.attempts, httpCalls: budget.httpCalls, spentUsd: budget.spentUsd, stopReason, plannedMain };
}

export function variantFile(caseId: string, variant: VariantId): string {
  return `${caseId}-${variant}.${variantExtension(variant)}`;
}
