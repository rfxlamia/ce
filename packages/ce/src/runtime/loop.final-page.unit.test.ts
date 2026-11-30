// Final screenshot page (issue #66 item 2). The loop returns to step 0 only when that
// page scored strictly better than the last decided page. Fakes only; no Jev call.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Claim, Surface } from '../assessment/types.js';
import { ConfigDefaults } from '../config/defaults.js';
import type { RedactedConfig } from '../config/redact.js';
import type { ChangeContext } from '../context/types.js';
import { buildRunRecord } from '../evidence/build.js';
import { resolveOutcome } from '../outcome/resolve.js';
import type { RuntimeResult } from '../outcome/types.js';
import type { JevGateway, Jev_Response } from '../jev/gateway.js';
import { GatewayTestSupport } from './gateway.testsupport.js';
import {
  LOOP_PAGE_AWAY,
  LOOP_PAGE_OFF_ORIGIN,
  LOOP_PAGE_ORIGIN,
  LOOP_PAGE_START,
  loopPage,
  type LoopPage,
  type LoopPageOptions,
} from './loop-page.testsupport.js';
import { mapLoopResultToRuntimeResult } from './capability.js';
import { runLoop, type LoopClock, type LoopResult } from './loop.js';

const SECRET = 'hunter2';
const RAW_WITH_SECRET = `http://t/a?x=${SECRET}`;

interface ScriptedDecision {
  /** Option index, or a terminal choice. Indexes follow non-fixed key order. */
  choice: number | 'done' | 'give_up';
  /** Omit to leave `state_reached_dom` unanswered. */
  score?: number;
}

interface VirtualClock extends LoopClock {
  jump(to: number): void;
}

function virtualClock(): VirtualClock {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    jump: (to: number) => {
      t = to;
    },
  };
}

function probabilities(choice: ScriptedDecision['choice']): Record<string, number> {
  const out: Record<string, number> = { '0': 0.02, '1': 0.02, '2': 0.02, done: 0.02, give_up: 0.02 };
  out[typeof choice === 'number' ? String(choice) : choice] = 0.9;
  return out;
}

function gatewayFor(script: readonly ScriptedDecision[], onAsk?: (index: number) => void): JevGateway {
  let asked = 0;
  return {
    async ask(): Promise<Jev_Response> {
      const index = asked++;
      onAsk?.(index);
      const step = script[index];
      if (step === undefined) throw new Error(`unexpected decide call ${index}`);
      return {
        model: 'typesafe/jev-1.14-test',
        answers: {
          next_action: { type: 'choice', probabilities: probabilities(step.choice) },
          ...(step.score !== undefined ? { state_reached_dom: { type: 'noul', noul: step.score } } : {}),
        },
        usage: { input_tokens: 0, output_tokens: 0 },
      } as unknown as Jev_Response;
    },
  };
}

interface DriveOptions {
  script: readonly ScriptedDecision[];
  page?: LoopPageOptions;
  maxSteps?: number;
  timeBudgetMs?: number;
  signal?: AbortSignal;
  clock?: VirtualClock;
  fixtures?: Readonly<Record<string, string>>;
  onAsk?: (index: number) => void;
}

describe('final image page', () => {
  let runDir: string;

  beforeEach(async () => {
    runDir = await mkdtemp(path.join(os.tmpdir(), 'ce-loop-final-page-'));
  });
  afterEach(async () => {
    await rm(runDir, { recursive: true, force: true });
  });

  const drive = async (
    options: DriveOptions,
  ): Promise<{ result: LoopResult; fake: LoopPage; gateway: GatewayTestSupport }> => {
    const fake = loopPage(options.page);
    const clock = options.clock ?? virtualClock();
    const gateway = new GatewayTestSupport({ inner: gatewayFor(options.script, options.onAsk) });
    const result = await runLoop({
      page: fake.page,
      gateway,
      claim: 'the report shows the change',
      changeTerms: new Set(),
      targetOrigin: LOOP_PAGE_ORIGIN,
      routes: [],
      fixtures: options.fixtures ?? {},
      maxSteps: options.maxSteps ?? 5,
      timeBudgetMs: options.timeBudgetMs ?? 1_000_000,
      runDir,
      clock,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    return { result, fake, gateway };
  };

  const lastStep = (result: LoopResult): number => result.observations.at(-1)!.step;

  it('(a) reloads step 0 when it scored better, then takes one final image there', async () => {
    const { result, fake, gateway } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY },
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score: 0.1 },
      ],
    });

    expect(fake.gotos).toEqual([LOOP_PAGE_START]);
    const gotoAt = fake.trace.indexOf(`goto:${LOOP_PAGE_START}`);
    const finalAt = fake.trace.findIndex((entry) => entry.endsWith('-final.png'));
    expect(gotoAt).toBeGreaterThanOrEqual(0);
    expect(finalAt).toBeGreaterThan(gotoAt);
    expect(fake.screenshotUrls.at(-1)).toBe(LOOP_PAGE_START);
    expect(gateway.finalImageRequests).toHaveLength(1);
    expect(gateway.finalImageRequests[0]!.questionNames.sort()).toEqual(['locate_subject', 'state_reached']);
    expect(result.finalScreenshot).toBe(`step-${lastStep(result)}-final.png`);
    expect(result.finalPage).toEqual({ step: 0, reason: 'start-page' });
  });

  it.each([
    { score: 0.4, label: 'tie' },
    { score: 0.5, label: 'higher' },
  ])('(b) stays on the last page when its score is a $label with step 0', async ({ score }) => {
    const { result, fake, gateway } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY },
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score },
      ],
    });
    expect(fake.gotos).toEqual([]);
    expect(gateway.finalImageRequests).toHaveLength(1);
    expect(result.finalPage).toEqual({ step: lastStep(result), reason: 'last' });
    expect(fake.screenshotUrls.at(-1)).toBe(LOOP_PAGE_AWAY);
  });

  it('(c) records return-failed when the reload times out and still screenshots', async () => {
    const { result, fake, gateway } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY, withField: true, goto: 'timeout', locatorMissAfterGoto: true },
      fixtures: { password: SECRET },
      script: [
        { choice: 1, score: 0.4 },
        { choice: 2, score: 0.3 },
        { choice: 'done', score: 0.1 },
      ],
    });
    const step = lastStep(result);
    expect(result.finalPage).toEqual({ step, reason: 'return-failed' });
    expect(result.finalScreenshot).toBe(`step-${step}-final.png`);
    expect(gateway.finalImageRequests).toHaveLength(1);
    expect(result.eventLog.filter((entry) => entry.kind === 'refusal')).toEqual([
      { step, kind: 'refusal', detail: 'final page: return to step 0 failed' },
    ]);
    expect(fake.screenshotUrls.at(-1)).toBe(LOOP_PAGE_AWAY);
    expect(fake.gotos).toEqual([LOOP_PAGE_START]);
  });

  it('(c) records return-failed when the guarded reload redirects off-origin', async () => {
    const { result, fake, gateway } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY, withField: true, goto: 'off-origin', locatorMissAfterGoto: true },
      fixtures: { password: SECRET },
      script: [
        { choice: 1, score: 0.4 },
        { choice: 2, score: 0.3 },
        { choice: 'done', score: 0.1 },
      ],
    });
    const step = lastStep(result);
    expect(result.finalPage).toEqual({ step, reason: 'return-failed' });
    expect(result.finalScreenshot).toBe(`step-${step}-final.png`);
    expect(gateway.finalImageRequests).toHaveLength(1);
    expect(result.eventLog.filter((entry) => entry.kind === 'refusal')).toEqual([
      { step, kind: 'refusal', detail: 'final page: return to step 0 failed' },
    ]);
    expect(fake.gotos).toEqual([LOOP_PAGE_START]);
    expect(JSON.stringify(result)).not.toContain('evil.example');
  });

  it('(d) screenshots the reload and records return-mismatch when the digest differs', async () => {
    const { result, fake, gateway } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY, digestMismatch: true },
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(fake.gotos).toEqual([LOOP_PAGE_START]);
    expect(fake.screenshotUrls.at(-1)).toBe(LOOP_PAGE_START);
    expect(result.finalScreenshot).toBe(`step-${lastStep(result)}-final.png`);
    expect(gateway.finalImageRequests).toHaveLength(1);
    expect(result.finalPage).toEqual({ step: 0, reason: 'return-mismatch' });
  });

  it('(e) does not reload when step 0 was never scored', async () => {
    const { result, fake } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY },
      script: [{ choice: 0 }, { choice: 'done', score: 0.1 }],
    });
    expect(fake.gotos).toEqual([]);
    expect(result.finalPage).toEqual({ step: lastStep(result), reason: 'last' });
  });

  it('(e) does not reload when the stop reason is reached', async () => {
    const { result, fake } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY },
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score: 0.95 },
      ],
    });
    expect(result.stopReason).toBe('reached');
    expect(fake.gotos).toEqual([]);
    expect(result.finalPage).toEqual({ step: lastStep(result), reason: 'last' });
  });

  it('(e) does not reload when the loop was aborted', async () => {
    const controller = new AbortController();
    const { result, fake } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY, abortOnClick: { controller, at: 2 } },
      signal: controller.signal,
      script: [
        { choice: 0, score: 0.4 },
        { choice: 0, score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('aborted');
    expect(fake.gotos).toEqual([]);
    expect(result.finalPage).toEqual({ step: lastStep(result), reason: 'last' });
  });

  it('(e) does not reload when the time budget is already spent', async () => {
    const clock = virtualClock();
    const budget = 1_000_000;
    const { result, fake } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY },
      clock,
      timeBudgetMs: budget,
      onAsk: (index) => {
        if (index === 1) clock.jump(budget + 1);
      },
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('done');
    expect(fake.gotos).toEqual([]);
    expect(result.finalScreenshot).toBeUndefined();
    expect(result.finalPage).toEqual({ step: lastStep(result), reason: 'last' });
  });

  it('(e) does not reload when the page is already on step 0', async () => {
    const { result, fake } = await drive({
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(fake.gotos).toEqual([]);
    expect(result.finalPage).toEqual({ step: lastStep(result), reason: 'last' });
  });

  it('(f) does not reload when the last observation was never decided', async () => {
    const { result, fake } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY, progressOnClick: true },
      maxSteps: 2,
      script: [
        { choice: 0, score: 0.4 },
        { choice: 0, score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('max-steps');
    expect(result.observations.at(-1)!.step).toBe(2);
    expect(fake.gotos).toEqual([]);
    expect(result.finalPage).toEqual({ step: 2, reason: 'last' });
  });

  it('(g) does not publish the raw start URL beyond the redacted Observation.url', async () => {
    const { result } = await drive({
      page: { startUrl: RAW_WITH_SECRET, urlAfterClick: LOOP_PAGE_AWAY },
      fixtures: { token: SECRET },
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.finalPage).toEqual({ step: 0, reason: 'start-page' });
    expect(result.observations[0]!.url).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain(RAW_WITH_SECRET);

    const runtime = mapLoopResultToRuntimeResult({
      loopResult: result,
      selectedClaim: { status: 'not_identified', text: 'the report shows the change' },
      change: { files: [], commits: [], claims: [], provenance: [] },
      baseUrl: LOOP_PAGE_START,
      runDir,
      fixtureValues: [SECRET],
    });
    const record = buildRunRecord(runRecordInput(runtime));
    const json = JSON.stringify(record);
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain(RAW_WITH_SECRET);
    expect(json).not.toContain('rawUrl');
    expect(record.runtime?.finalPage).toEqual({ step: 0, reason: 'start-page' });
  });

  it('(h) does not reload or capture when give_up follows leaving the origin', async () => {
    const { result, fake, gateway } = await drive({
      page: { urlAfterClick: LOOP_PAGE_OFF_ORIGIN },
      script: [{ choice: 0, score: 0.4 }],
    });
    expect(result.stopReason).toBe('give_up');
    expect(fake.gotos).toEqual([]);
    expect(result.finalScreenshot).toBeUndefined();
    expect(gateway.finalImageRequests).toHaveLength(0);
    expect(gateway.imageRequests).toHaveLength(0);
    expect(result.eventLog.some((entry) => entry.detail === 'page left the target origin')).toBe(true);
    expect(result.eventLog.some((entry) => entry.detail === 'final page: return to step 0 failed')).toBe(false);
    expect(result.finalPage).toEqual({ step: 0, reason: 'last' });
  });

  it('(i) skips the capture when the run is aborted during the reload', async () => {
    const controller = new AbortController();
    const { result, fake, gateway } = await drive({
      page: { urlAfterClick: LOOP_PAGE_AWAY, goto: 'abort', abortOnGoto: controller },
      signal: controller.signal,
      script: [
        { choice: 0, score: 0.4 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('done');
    expect(fake.gotos).toEqual([LOOP_PAGE_START]);
    expect(result.finalScreenshot).toBeUndefined();
    expect(gateway.finalImageRequests).toHaveLength(0);
    expect(fake.trace.some((entry) => entry.endsWith('-final.png'))).toBe(false);
    expect(result.eventLog.some((entry) => entry.detail === 'final page: return to step 0 failed')).toBe(false);
    expect(result.finalPage).toEqual({ step: lastStep(result), reason: 'last' });
  });
});

function runRecordInput(runtime: RuntimeResult) {
  const provenance = { provider: 'cli' as const };
  const claim: Claim = {
    id: 'c1',
    text: 'the report shows the change',
    probability: 0.9,
    declared: true,
    provenance,
  };
  const surface: Surface = 'browser_ui';
  const assessment = {
    claimStatus: 'identified' as const,
    subjects: [{ id: 'c1', kind: 'claim' as const, text: claim.text, provenance }],
    perClaim: [
      {
        claimId: 'c1',
        runtimeObservable: 0.9,
        checksAdequate: 0.1,
        surface,
        surfaceConfidence: 0.9,
        needed: true,
        uncertain: false,
      },
    ],
    required: true,
    decidedBy: 'classifier' as const,
    surface,
    record: {
      questions: [{ idVersion: 'q@1', subjectId: 'c1', probability: 0.9 }],
      candidates: [],
      modelIds: ['typesafe/jev-1.14-test'],
      settings: {
        claimThreshold: 0.6,
        observableThreshold: 0.6,
        adequateThreshold: 0.7,
        uncertaintyBand: 0.1,
        onUncertain: 'evidence' as const,
      },
      cuts: [],
    },
  };
  const config: RedactedConfig = {
    config: ConfigDefaults,
    meta: { fileRead: null, fileIgnored: null, ignoredEnvNames: [], sources: {} },
    credentials: { provider: 'openrouter', envVar: 'OPENROUTER_API_KEY' },
  };
  const context: ChangeContext = {
    change: { files: [], commits: [], claims: [], provenance: [] },
    candidates: [],
    checks: [],
    truncated: [],
    providers: [],
    redactions: [],
  };
  return {
    resolution: resolveOutcome({ assessment, runtime }),
    config,
    context,
    claims: [claim],
    assessment,
    runtime,
    error: null,
    artifacts: [],
    timings: {
      startedAt: '2026-01-01T00:00:00.000Z',
      durationMs: 10,
      stages: { config: 1, context: 1, assessment: 1, runtime: 1 },
    },
  };
}
