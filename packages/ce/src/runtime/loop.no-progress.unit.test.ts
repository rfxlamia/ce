// Repeated no-progress stop (issue #66 item 1). Fakes only; no Jev call.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JevGateway, Jev_Response } from '../jev/gateway.js';
import { GatewayTestSupport, type FinalImageAnswer } from './gateway.testsupport.js';
import {
  LOOP_PAGE_ORIGIN,
  LOOP_PAGE_START,
  loopPage,
  type LoopPage,
  type LoopPageOptions,
} from './loop-page.testsupport.js';
import { runLoop, samePageContent, type LoopClock, type LoopResult } from './loop.js';
import type { Observation } from './observe.js';

interface ScriptedDecision {
  choice: number | 'done' | 'give_up';
  score?: number;
}

function virtualClock(): LoopClock {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  };
}

function probabilities(choice: ScriptedDecision['choice']): Record<string, number> {
  const out: Record<string, number> = { '0': 0.02, '1': 0.02, '2': 0.02, done: 0.02, give_up: 0.02 };
  out[typeof choice === 'number' ? String(choice) : choice] = 0.9;
  return out;
}

function gatewayFor(script: readonly ScriptedDecision[]): JevGateway {
  let asked = 0;
  return {
    async ask(): Promise<Jev_Response> {
      const index = asked++;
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

function executedClicks(result: LoopResult): number {
  return result.steps.filter((step) => step.action.kind === 'click' && step.executed === true).length;
}

function executedGotos(result: LoopResult): number {
  return result.steps.filter((step) => step.action.kind === 'goto' && step.executed === true).length;
}

function executedFills(result: LoopResult): number {
  return result.steps.filter((step) => step.action.kind === 'fill' && step.executed === true).length;
}

describe('samePageContent', () => {
  const page = (domDigest: string, textBlocks?: string[]): Pick<Observation, 'domDigest' | 'textBlocks'> =>
    textBlocks === undefined ? { domDigest } : { domDigest, textBlocks };

  it('is true when digest and textBlocks match', () => {
    expect(samePageContent(page('d1', ['Saved.']), page('d1', ['Saved.']))).toBe(true);
  });

  it('treats missing textBlocks as an empty list', () => {
    expect(samePageContent(page('d1'), page('d1', []))).toBe(true);
    expect(samePageContent(page('d1', []), page('d1'))).toBe(true);
  });

  it('is false when textBlocks differ element-wise', () => {
    expect(samePageContent(page('d1', ['a']), page('d1', ['b']))).toBe(false);
    expect(samePageContent(page('d1', ['a']), page('d1', ['a', 'b']))).toBe(false);
  });

  it('is false when the digest differs, even with identical textBlocks', () => {
    expect(samePageContent(page('d1', ['a']), page('d2', ['a']))).toBe(false);
  });
});

describe('runLoop no-progress stop', () => {
  let runDir: string;

  beforeEach(async () => {
    runDir = await mkdtemp(path.join(os.tmpdir(), 'ce-loop-no-progress-'));
  });
  afterEach(async () => {
    await rm(runDir, { recursive: true, force: true });
  });

  const drive = async (
    options: {
      script: readonly ScriptedDecision[];
      page?: LoopPageOptions;
      maxSteps?: number;
      routes?: readonly string[];
      fixtures?: Readonly<Record<string, string>>;
      finalImage?: FinalImageAnswer;
      /** Receives each Jev request, serialized, in call order. */
      requests?: string[];
    },
  ): Promise<{ result: LoopResult; fake: LoopPage; gateway: GatewayTestSupport }> => {
    const fake = loopPage(options.page);
    const scripted = gatewayFor(options.script);
    const gateway = new GatewayTestSupport({
      inner:
        options.requests === undefined
          ? scripted
          : {
              async ask(request, askOptions) {
                options.requests!.push(JSON.stringify(request));
                return scripted.ask(request, askOptions);
              },
            },
      ...(options.finalImage === undefined ? {} : { finalImage: options.finalImage }),
    });
    const result = await runLoop({
      page: fake.page,
      gateway,
      claim: 'the report shows the change',
      changeTerms: new Set(),
      targetOrigin: LOOP_PAGE_ORIGIN,
      routes: options.routes ?? [],
      fixtures: options.fixtures ?? {},
      maxSteps: options.maxSteps ?? 5,
      timeBudgetMs: 1_000_000,
      runDir,
      clock: virtualClock(),
    });
    return { result, fake, gateway };
  };

  it('stops after the second same-link click when only the URL nested deeper', async () => {
    const { result, gateway } = await drive({
      page: { nestUrlOnClick: true },
      script: [
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('no-progress');
    expect(executedClicks(result)).toBe(2);
    expect(result.observations[0]!.url).toBe(LOOP_PAGE_START);
    expect(result.observations[1]!.url).not.toBe(result.observations[0]!.url);
    expect(result.observations[2]!.url).not.toBe(result.observations[1]!.url);
    expect(result.finalScreenshot).toBeDefined();
    expect(gateway.finalImageRequests).toHaveLength(1);
  });

  it('does not stop when the second click of the same key changes the digest', async () => {
    const { result } = await drive({
      page: { digestChangeOnClick: 2 },
      script: [
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('done');
    expect(executedClicks(result)).toBe(2);
  });

  it('does not stop when two different elements each make no progress once', async () => {
    const { result } = await drive({
      page: { extraButtons: ['Other'] },
      script: [
        { choice: 0, score: 0.1 },
        { choice: 1, score: 0.1 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('done');
    expect(executedClicks(result)).toBe(2);
  });

  it('never counts fill, even when the page is unchanged', async () => {
    const { result } = await drive({
      page: { withField: true },
      fixtures: { password: 'secret' },
      script: [
        { choice: 1, score: 0.1 },
        { choice: 1, score: 0.1 },
        { choice: 1, score: 0.1 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('done');
    expect(executedFills(result)).toBe(3);
    expect(result.stopReason).not.toBe('no-progress');
  });

  it('stops on two successful same-URL gotos that leave the page unchanged', async () => {
    const { result } = await drive({
      routes: ['/nested'],
      script: [
        { choice: 1, score: 0.1 },
        { choice: 1, score: 0.1 },
        { choice: 1, score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('no-progress');
    expect(executedGotos(result)).toBe(2);
  });

  it('treats a textBlocks-only change as progress', async () => {
    const { result } = await drive({
      page: { progressOnClick: true },
      script: [
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('done');
    expect(executedClicks(result)).toBe(2);
  });

  describe('step changed decision (issue #76)', () => {
    const clickThenDone: readonly ScriptedDecision[] = [
      { choice: 0, score: 0.1 },
      { choice: 'done', score: 0.1 },
    ];
    /** The result label of step 0 in the history Jev sees in its second decision request. */
    const stepZeroResult = (requests: readonly string[]): string | undefined =>
      /step 0: click .*? -> (changed|unchanged)/.exec(requests[1] ?? '')?.[1];
    it('records changed and takes a step screenshot when only the text changes', async () => {
      const requests: string[] = [];
      const { fake } = await drive({ page: { progressOnClick: true }, script: clickThenDone, requests });
      expect(stepZeroResult(requests)).toBe('changed');
      expect(fake.screenshotPaths.some((p) => p.endsWith('step-1.png'))).toBe(true);
    });
    it('keeps unchanged and takes no step screenshot when nothing visible changes', async () => {
      const requests: string[] = [];
      const { fake } = await drive({ script: clickThenDone, requests });
      expect(stepZeroResult(requests)).toBe('unchanged');
      expect(fake.screenshotPaths.some((p) => p.endsWith('step-1.png'))).toBe(false);
    });
    it('still records changed when only the URL differs', async () => {
      const requests: string[] = [];
      const { result } = await drive({
        page: { urlAfterClick: 'http://t/a/next' },
        script: clickThenDone,
        requests,
      });
      const [before, after] = result.observations;
      expect(after!.url).not.toBe(before!.url);
      expect(samePageContent(before!, after!)).toBe(true);
      expect(stepZeroResult(requests)).toBe('changed');
    });
  });
  it('prefers no-progress when the second hit is also the maxSteps-th action', async () => {
    const { result } = await drive({
      maxSteps: 2,
      script: [
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('no-progress');
    expect(executedClicks(result)).toBe(2);
  });

  it('does not count a click that times out', async () => {
    const { result } = await drive({
      page: { timeoutEveryClick: true },
      script: [
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
        { choice: 'done', score: 0.1 },
      ],
    });
    expect(result.stopReason).toBe('done');
    expect(executedClicks(result)).toBe(0);
    expect(result.steps.filter((step) => step.action.kind === 'click')).toHaveLength(2);
  });

  it('uses text signals for finalState when the image request fails after no-progress', async () => {
    const { result } = await drive({
      script: [
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
      ],
      finalImage: { failure: 'timeout' },
    });
    expect(result.stopReason).toBe('no-progress');
    expect(result.finalImageError).toBe('timeout');
    expect(result.finalState).toBe('not_reached');
    expect(result.subjectBox).toBeUndefined();
  });

  it('uses the image signal for finalState when the image request succeeds after no-progress', async () => {
    const { result } = await drive({
      script: [
        { choice: 0, score: 0.1 },
        { choice: 0, score: 0.1 },
      ],
      finalImage: { stateReached: 0.9 },
    });
    expect(result.stopReason).toBe('no-progress');
    expect(result.finalState).toBe('reached');
    expect(result.finalSignals.stateReached).toBe(0.9);
    expect(result.subjectBox).toBeDefined();
  });
});
