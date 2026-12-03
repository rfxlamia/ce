import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { finalImageQuestions } from '../../packages/ce/src/jev/catalog.js';
import { FakeJevGateway, type Recording } from '../../packages/ce/src/jev/fake.js';
import { stateHash } from '../../packages/ce/src/jev/hash.js';
import { REACHED_THRESHOLD } from '../../packages/ce/src/runtime/constants.js';
import { analyze, renderReport } from './analyze.js';
import {
  Budget, BudgetStop, buildSchedule, cellsOf, dryRunFetch, finalStateOf, gatewaySender, guardedFetch, loadExperiment, parseApproval,
  parseExperiment, planLive, plannedMainRequests, probeSender, requestCostUsd, runExperiment, syntheticApproval, type ExperimentConfig,
  type Pricing, type Sender,
} from './run.js';
import { sha256Hex } from './inspect.js';
import { encodePng, type VariantId } from './variants.js';

const dirs: string[] = [];
const tmp = (): string => { const d = mkdtempSync(join(tmpdir(), 'ce91-')); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const ZERO_PRICING: Pricing = { inputPerMillionUsd: 0, outputPerMillionUsd: 0, perImageFeeUsd: 0, minimumChargeUsd: 0, source: 'test', readOn: 'test', unverifiedCharges: [] };

function configJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 't', seed: 1, samplesPerCell: 10, jpegQuality: 0.92, provider: 'openrouter', model: 'typesafe/jev-1.14', requestCap: 185, preflightMax: 5,
    sources: { S: { path: 'x.png', sha256: '0'.repeat(64) } },
    cases: [
      { id: 'P', claim: 'claim p', groundTruth: 'expected_reached', source: 'S', kind: 'tall', variants: ['A', 'B'] },
      { id: 'N', claim: 'claim n', groundTruth: 'expected_not_reached', source: 'S', kind: 'tall', variants: ['A', 'B'] },
    ],
    preflight: [],
    ...overrides,
  };
}

/** A small run configuration (fewer samples than the real minimum, which parseExperiment enforces). */
function smallConfig(samples = 3, preflight: ExperimentConfig['preflight'] = []): ExperimentConfig {
  const parsed = parseExperiment(JSON.stringify(configJson()));
  return { ...parsed, samplesPerCell: samples, preflight };
}

function imageOf(caseId: string, variant: VariantId): Uint8Array {
  const seed = `${caseId}${variant}`.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const px = new Uint8Array(4 * 4 * 3);
  for (let i = 0; i < px.length; i++) px[i] = (seed * 31 + i * 17) & 255;
  return encodePng({ width: 4, height: 4, channels: 3, pixels: px });
}

function recordingsFor(config: ExperimentConfig, p: (caseId: string, variant: VariantId) => number, failing: (caseId: string, variant: VariantId) => boolean = () => false): Recording[] {
  const out: Recording[] = [];
  for (const c of config.cases) {
    for (const v of c.variants) {
      const hash = stateHash(finalImageQuestions(c.claim, imageOf(c.id, v)).state);
      const usage = { input_tokens: 1000, output_tokens: 10 };
      out.push(
        { idVersion: 'runtime.state_reached@1', stateHash: hash, question: 'state_reached', answer: { type: 'noul', noul: p(c.id, v) } as never, model: 'typesafe/jev-1.14-fake', usage, ...(failing(c.id, v) ? { scriptedFailure: 'image-timeout' as const } : {}) },
        { idVersion: 'runtime.locate_subject@1', stateHash: hash, question: 'locate_subject', answer: { type: 'box', box: { top: 0.1, bottom: 0.9, left: 0.1, right: 0.9 }, confidence: 0.9 } as never, model: 'typesafe/jev-1.14-fake', usage },
      );
    }
  }
  return out;
}

const budgetOf = (maxRequests: number, maxTotal = 1000, bound = 1, pricing = ZERO_PRICING): Budget =>
  new Budget({ maxRequests, maxTotalCostUsd: maxTotal, maxRequestCostUsd: bound }, pricing);

function readRecords(file: string): Array<Record<string, unknown>> {
  return readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe('parseExperiment', () => {
  it('accepts a valid configuration and counts planned requests', () => {
    const c = parseExperiment(JSON.stringify(configJson()));
    expect(plannedMainRequests(c)).toBe(2 * 2 * 10);
    expect(cellsOf(c)).toHaveLength(4);
  });

  it('rejects a case without a ground-truth label', () => {
    const cases = (configJson()['cases'] as Array<Record<string, unknown>>).map((c) => ({ ...c }));
    delete cases[0]!['groundTruth'];
    expect(() => parseExperiment(JSON.stringify(configJson({ cases })))).toThrow(/groundTruth/);
  });

  it('rejects fewer than 10 samples per cell, and plans above the request cap', () => {
    expect(() => parseExperiment(JSON.stringify(configJson({ samplesPerCell: 9 })))).toThrow(/samplesPerCell/);
    expect(() => parseExperiment(JSON.stringify(configJson({ requestCap: 30 })))).toThrow(/requestCap/);
  });

  it('rejects an unknown variant or source', () => {
    const bad = [{ id: 'P', claim: 'c', groundTruth: 'expected_reached', source: 'S', kind: 'tall', variants: ['Z'] }];
    expect(() => parseExperiment(JSON.stringify(configJson({ cases: bad })))).toThrow(/variants/);
    const bad2 = [{ id: 'P', claim: 'c', groundTruth: 'expected_reached', source: 'nope', kind: 'tall', variants: ['A'] }];
    expect(() => parseExperiment(JSON.stringify(configJson({ cases: bad2 })))).toThrow(/unknown source/);
  });

  it('fails the run when a source SHA-256 differs from the recorded one', () => {
    const dir = tmp();
    const png = encodePng({ width: 2, height: 2, channels: 3, pixels: new Uint8Array(12) });
    writeFileSync(join(dir, 'x.png'), png);
    const path = join(dir, 'experiment.json');
    writeFileSync(path, JSON.stringify(configJson({ sources: { S: { path: join(dir, 'x.png'), sha256: sha256Hex(png) } } })));
    expect(loadExperiment(path).sources.get('S')).toBeDefined();
    writeFileSync(path, JSON.stringify(configJson({ sources: { S: { path: join(dir, 'x.png'), sha256: 'a'.repeat(64) } } })));
    expect(() => loadExperiment(path)).toThrow(/SHA-256/);
  });
});

describe('buildSchedule', () => {
  const cells = [
    { caseId: 'P', variant: 'A' as VariantId }, { caseId: 'P', variant: 'B' as VariantId },
    { caseId: 'N', variant: 'A' as VariantId }, { caseId: 'N', variant: 'B' as VariantId },
  ];

  it('is deterministic for a seed and differs between seeds', () => {
    expect(buildSchedule(cells, 10, 7)).toEqual(buildSchedule(cells, 10, 7));
    expect(buildSchedule(cells, 10, 7)).not.toEqual(buildSchedule(cells, 10, 8));
  });

  it('holds each cell once per round and every cell exactly n times (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 1, max: 12 }), (seed, n) => {
        const s = buildSchedule(cells, n, seed);
        expect(s).toHaveLength(cells.length * n);
        for (let k = 1; k <= n; k++) {
          const round = s.filter((i) => i.sampleNumber === k).map((i) => `${i.caseId}|${i.variant}`).sort();
          expect(round).toEqual(cells.map((c) => `${c.caseId}|${c.variant}`).sort());
        }
        expect(s.map((i) => i.scheduleIndex)).toEqual(s.map((_, i) => i));
      }),
    );
  });
});

describe('requestCostUsd', () => {
  const pricing: Pricing = { ...ZERO_PRICING, inputPerMillionUsd: 0.04, outputPerMillionUsd: 0.1 };

  it('normalizes per-million prices to per-token prices', () => {
    expect(requestCostUsd({ input_tokens: 1_000_000, output_tokens: 0 }, pricing, 1).costUsd).toBeCloseTo(0.04, 12);
    expect(requestCostUsd({ input_tokens: 1000, output_tokens: 0 }, pricing, 1).costUsd).toBeCloseTo(0.00004, 12);
    expect(requestCostUsd({ input_tokens: 0, output_tokens: 1_000_000 }, pricing, 1).costUsd).toBeCloseTo(0.1, 12);
  });

  it('adds the per-image fee, applies the minimum charge, and charges the bound without usage', () => {
    expect(requestCostUsd({ input_tokens: 0, output_tokens: 0 }, { ...pricing, perImageFeeUsd: 0.003 }, 1).costUsd).toBeCloseTo(0.003, 12);
    expect(requestCostUsd({ input_tokens: 10, output_tokens: 0 }, { ...pricing, minimumChargeUsd: 0.01 }, 1).costUsd).toBe(0.01);
    expect(requestCostUsd(undefined, pricing, 0.5)).toEqual({ costUsd: 0.5, basis: 'bound' });
    expect(requestCostUsd({ input_tokens: null, output_tokens: 3 }, pricing, 0.5).basis).toBe('bound');
  });
});

describe('Budget and guardedFetch', () => {
  it('stops at the request cap', () => {
    const b = budgetOf(2);
    expect(b.reserve()).toBeUndefined();
    expect(b.reserve()).toBeUndefined();
    expect(b.reserve()).toMatch(/cap of 2/);
    expect(b.attempts).toBe(2);
  });

  it('stops before a request that could exceed the remaining budget', () => {
    const b = budgetOf(100, 0.05, 0.02, { ...ZERO_PRICING, minimumChargeUsd: 0.02 });
    expect(b.reserve()).toBeUndefined();
    b.charge({ input_tokens: 0, output_tokens: 0 });
    expect(b.reserve()).toBeUndefined();
    b.charge({ input_tokens: 0, output_tokens: 0 });
    expect(b.spentUsd).toBeCloseTo(0.04, 12);
    expect(b.reserve()).toMatch(/exceed the approved maximum cost/);
  });

  it('charges a failed request at the bound', () => {
    const b = budgetOf(10, 1, 0.3);
    b.reserve();
    expect(b.charge(undefined)).toEqual({ costUsd: 0.3, basis: 'bound' });
  });

  it('blocks a network attempt that was not reserved, including a hidden retry', async () => {
    const calls: string[] = [];
    const inner = async (): Promise<Response> => { calls.push('x'); return new Response('{}'); };
    const b = budgetOf(5);
    const fetchGuarded = guardedFetch(b, inner);
    await expect(fetchGuarded('u', {})).rejects.toBeInstanceOf(BudgetStop);
    expect(calls).toHaveLength(0);
    b.attempts = 0;
    b.httpCalls = 0;
    b.stopReason = undefined;
    b.reserve();
    await fetchGuarded('u', {});
    await expect(fetchGuarded('u', {})).rejects.toBeInstanceOf(BudgetStop);
    expect(calls).toHaveLength(1);
  });
});

describe('finalStateOf', () => {
  it('uses the production threshold with >=', () => {
    expect(REACHED_THRESHOLD).toBe(0.7);
    expect(finalStateOf(0.7)).toBe('reached');
    expect(finalStateOf(0.6999)).toBe('not_reached');
    expect(finalStateOf(null)).toBeNull();
  });
});

describe('planLive', () => {
  const approvalJson = (over: Record<string, unknown> = {}): string => JSON.stringify({
    gate: 2, approvedBy: 'a human', approvedAt: '2026-12-02', maxRequests: 185, maxTotalCostUsd: 5, maxRequestCostUsd: 0.02, providerKeyLimitUsd: null,
    pricing: { inputPerMillionUsd: 1, outputPerMillionUsd: 1, perImageFeeUsd: 0, minimumChargeUsd: 0, source: 'test', readOn: 'test', unverifiedCharges: ['test'] }, ...over,
  });
  const approvalFile = (text: string): string => { const p = join(tmp(), 'gate2-approval.json'); writeFileSync(p, text); return p; };
  const plan = (env: Record<string, string | undefined>, over: Partial<Parameters<typeof planLive>[0]> = {}) =>
    planLive({ env, allowCi: false, provider: 'openrouter', approvalPath: approvalFile(approvalJson()), requestCap: 185, ...over });

  it('refuses real requests in CI unless allowed', () => {
    expect(plan({ CI: 'true', OPENROUTER_API_KEY: 'k' })).toMatchObject({ ok: false, exitCode: 2 });
    expect(plan({ CI: 'true', OPENROUTER_API_KEY: 'k' }, { allowCi: true }).ok).toBe(true);
  });

  it('needs a usable approval file', () => {
    expect(plan({ OPENROUTER_API_KEY: 'k' }, { approvalPath: undefined })).toMatchObject({ ok: false, exitCode: 2 });
    expect(plan({ OPENROUTER_API_KEY: 'k' }, { approvalPath: approvalFile('{') })).toMatchObject({ ok: false, exitCode: 2 });
    expect(plan({ OPENROUTER_API_KEY: 'k' }, { approvalPath: approvalFile(approvalJson({ gate: 1 })) })).toMatchObject({ ok: false, exitCode: 2 });
  });

  it('refuses an approval above the planned cap', () => {
    expect(plan({ OPENROUTER_API_KEY: 'k' }, { approvalPath: approvalFile(approvalJson({ maxRequests: 500 })) })).toMatchObject({ ok: false, exitCode: 2 });
  });

  it('names the missing variable and never a value', () => {
    const r = plan({ OPENROUTER_API_KEY: '' });
    expect(r).toMatchObject({ ok: false, exitCode: 3 });
    expect(r.ok ? '' : r.message).toBe('OPENROUTER_API_KEY is not set');
    expect(plan({ TYPESAFE_API_KEY: undefined }, { provider: 'typesafe' })).toMatchObject({ ok: false, exitCode: 3, message: 'TYPESAFE_API_KEY is not set' });
  });

  it('returns the key only when every check passed', () => {
    const r = plan({ OPENROUTER_API_KEY: 'sk-test-value' });
    expect(r.ok && r.apiKey).toBe('sk-test-value');
    expect(parseApproval(approvalJson()).maxRequests).toBe(185);
  });
});

describe('runExperiment with the Fake_Gateway', () => {
  it('writes a header and one complete record per Sample, resolving finalState with the production rule', async () => {
    const config = smallConfig(3);
    const gateway = new FakeJevGateway(recordingsFor(config, (c, v) => (c === 'P' ? (v === 'A' ? 0.7 : 0.9) : 0.3)));
    const out = join(tmp(), 'samples.jsonl');
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(gateway), budget: budgetOf(100), outFile: out, secrets: [], header: {} });
    const lines = readRecords(out);
    expect(lines[0]).toMatchObject({ type: 'header', mode: 'dry-run', seed: 1, reachedThreshold: 0.7, requestCap: 100 });
    const samples = lines.slice(1);
    expect(samples).toHaveLength(12);
    expect(summary).toMatchObject({ records: 12, attempts: 12, stopReason: undefined });
    for (const r of samples) {
      expect(r).toMatchObject({ type: 'sample', phase: 'main', mode: 'dry-run', httpAttempts: 1, imageFormat: 'png', colorType: 2, bitDepth: 8, width: 4, height: 4 });
      expect(r['imageSha256']).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.keys(r)).toEqual(expect.arrayContaining(['claimId', 'groundTruth', 'screenshotId', 'variant', 'sampleNumber', 'fileBytes', 'modelRequested', 'modelReturned', 'stateReached', 'finalState', 'latencyMs', 'status', 'error', 'usage', 'costUsd', 'costBasis']));
    }
    const pa = samples.filter((r) => r['caseId'] === 'P' && r['variant'] === 'A');
    expect(pa.every((r) => r['stateReached'] === 0.7 && r['finalState'] === 'reached')).toBe(true);
    expect(samples.filter((r) => r['caseId'] === 'N').every((r) => r['finalState'] === 'not_reached')).toBe(true);
  });

  it('keeps a failed request as a record with a null probability and counts it', async () => {
    const config = smallConfig(2);
    const gateway = new FakeJevGateway(recordingsFor(config, () => 0.8, (c, v) => c === 'N' && v === 'B'));
    const out = join(tmp(), 'samples.jsonl');
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(gateway), budget: budgetOf(100, 1000, 0.5), outFile: out, secrets: [], header: {} });
    const failed = readRecords(out).slice(1).filter((r) => r['stateReached'] === null);
    expect(failed).toHaveLength(2);
    expect(failed[0]).toMatchObject({ caseId: 'N', variant: 'B', finalState: null, costBasis: 'bound', costUsd: 0.5 });
    expect(String(failed[0]!['error'])).toContain('JevImageError');
    expect(summary.records).toBe(8);
  });

  it('stops at the request cap and writes nothing beyond it', async () => {
    const config = smallConfig(3);
    const gateway = new FakeJevGateway(recordingsFor(config, () => 0.8));
    const out = join(tmp(), 'samples.jsonl');
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(gateway), budget: budgetOf(5), outFile: out, secrets: [], header: {} });
    expect(summary).toMatchObject({ records: 5, attempts: 5 });
    expect(summary.stopReason).toMatch(/cap of 5/);
    expect(readRecords(out)).toHaveLength(6);
  });

  it('stops before a request that could exceed the approved cost', async () => {
    const config = smallConfig(3);
    const gateway = new FakeJevGateway(recordingsFor(config, () => 0.8));
    const out = join(tmp(), 'samples.jsonl');
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(gateway), budget: budgetOf(100, 0.05, 0.02, { ...ZERO_PRICING, minimumChargeUsd: 0.02 }), outFile: out, secrets: [], header: {} });
    expect(summary.records).toBe(2);
    expect(summary.stopReason).toMatch(/exceed the approved maximum cost/);
  });

  it('stops at once when one request costs more than the per-request bound', async () => {
    const config = smallConfig(3);
    const gateway = new FakeJevGateway(recordingsFor(config, () => 0.8));
    const pricing = { ...ZERO_PRICING, inputPerMillionUsd: 1000 };
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(gateway), budget: budgetOf(100, 1000, 0.5, pricing), outFile: join(tmp(), 's.jsonl'), secrets: [], header: {} });
    expect(summary.records).toBe(1);
    expect(summary.stopReason).toMatch(/more than the per-request bound/);
  });

  it('does not start the main run after a failed preflight', async () => {
    const config = smallConfig(3, [{ case: 'P', variant: 'A' }]);
    const gateway = new FakeJevGateway(recordingsFor(config, () => 0.8, (c, v) => c === 'P' && v === 'A'));
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(gateway), budget: budgetOf(100, 1000, 0.5), outFile: join(tmp(), 's.jsonl'), secrets: [], header: {} });
    expect(summary).toMatchObject({ records: 0, preflightRecords: 1, stopReason: 'a preflight request failed' });
  });

  it('does not start the main run when the preflight shows no usage accounting', async () => {
    const config = smallConfig(3, [{ case: 'P', variant: 'A' }]);
    const recs = recordingsFor(config, () => 0.8).map((r) => (r.question === 'state_reached' ? { ...r, usage: { input_tokens: null, output_tokens: null } } : r));
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(new FakeJevGateway(recs)), budget: budgetOf(100, 1000, 0.5), outFile: join(tmp(), 's.jsonl'), secrets: [], header: {} });
    expect(summary).toMatchObject({ records: 0, preflightRecords: 1 });
    expect(summary.stopReason).toMatch(/usage accounting is unavailable/);
  });

  it('does not start the main run when the preflight shows a different model', async () => {
    const config = smallConfig(3, [{ case: 'P', variant: 'A' }]);
    const recs = recordingsFor(config, () => 0.8).map((r) => (r.question === 'state_reached' ? { ...r, model: 'other/model-1' } : r));
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(new FakeJevGateway(recs)), budget: budgetOf(100, 1000, 0.5), outFile: join(tmp(), 's.jsonl'), secrets: [], header: {} });
    expect(summary).toMatchObject({ records: 0, preflightRecords: 1 });
    expect(summary.stopReason).toMatch(/model identity differs/);
  });

  it('counts preflight attempts in the cap and excludes them from the main records', async () => {
    const config = smallConfig(2, [{ case: 'P', variant: 'A' }, { case: 'N', variant: 'B' }]);
    const gateway = new FakeJevGateway(recordingsFor(config, () => 0.8));
    const out = join(tmp(), 's.jsonl');
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send: gatewaySender(gateway), budget: budgetOf(100), outFile: out, secrets: [], header: {} });
    expect(summary).toMatchObject({ records: 8, preflightRecords: 2, attempts: 10 });
    expect(readRecords(out).slice(1, 3).map((r) => r['phase'])).toEqual(['preflight', 'preflight']);
  });

  it('refuses to write a line that contains the key, and the key never reaches the file', async () => {
    const config = smallConfig(2);
    const leak: Sender = async () => ({ ok: false, latencyMs: 1, errorText: 'boom SECRET-CANARY-123' });
    const out = join(tmp(), 's.jsonl');
    await expect(runExperiment({ config, mode: 'live', images: imageOf, send: leak, budget: budgetOf(100), outFile: out, secrets: ['SECRET-CANARY-123'], header: {} })).rejects.toThrow(/secret/);
    expect(readFileSync(out, 'utf8')).not.toContain('SECRET-CANARY-123');
  });

  it('refuses to append to an existing run file', async () => {
    const out = join(tmp(), 's.jsonl');
    writeFileSync(out, 'x');
    await expect(runExperiment({ config: smallConfig(1), mode: 'dry-run', images: imageOf, send: gatewaySender(new FakeJevGateway([])), budget: budgetOf(1), outFile: out, secrets: [], header: {} })).rejects.toThrow(/already exists/);
  });
});

describe('dry-run through the real transport', () => {
  it('sends every Sample through sendFinalImage with a synthetic fetch, no key and no network', async () => {
    const config = smallConfig(3);
    const approval = syntheticApproval(100);
    const budget = new Budget(approval, approval.pricing);
    const send = probeSender({ provider: 'openrouter', apiKey: 'dry-run', model: config.model, fetch: guardedFetch(budget, dryRunFetch()) });
    const out = join(tmp(), 's.jsonl');
    const summary = await runExperiment({ config, mode: 'dry-run', images: imageOf, send, budget, outFile: out, secrets: [], header: {} });
    expect(summary).toMatchObject({ records: 12, attempts: 12, httpCalls: 12, stopReason: undefined });
    const samples = readRecords(out).slice(1);
    expect(samples.every((r) => r['mode'] === 'dry-run' && r['modelReturned'] === 'typesafe/jev-1.14-dryrun' && r['costBasis'] === 'usage' && (r['costUsd'] as number) > 0)).toBe(true);
    expect(samples.every((r) => typeof r['stateReached'] === 'number')).toBe(true);
    const analysis = analyze(readFileSync(out, 'utf8'));
    expect(analysis.mode).toBe('dry-run');
    expect(renderReport(analysis)).toContain('SYNTHETIC DATA, NOT A MEASUREMENT');
  });

  it('is repeatable: the same schedule gives the same synthetic probabilities', async () => {
    const run = async (): Promise<unknown[]> => {
      const config = smallConfig(2);
      const approval = syntheticApproval(100);
      const budget = new Budget(approval, approval.pricing);
      const send = probeSender({ provider: 'openrouter', apiKey: 'dry-run', model: config.model, fetch: guardedFetch(budget, dryRunFetch()) });
      const out = join(tmp(), 's.jsonl');
      await runExperiment({ config, mode: 'dry-run', images: imageOf, send, budget, outFile: out, secrets: [], header: {} });
      return readRecords(out).slice(1).map((r) => [r['caseId'], r['variant'], r['sampleNumber'], r['stateReached']]);
    };
    expect(await run()).toEqual(await run());
  });
});
