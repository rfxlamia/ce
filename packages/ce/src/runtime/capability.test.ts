import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assessment, Claim, PerClaimAssessment, Surface } from '../assessment/index.js';
import type { EffectiveConfig } from '../config/schema.js';
import type { ChangeContext } from '../context/types.js';
import { SURFACE_LABELS } from '../jev/catalog.js';
import type { AskOptions, JevGateway, Jev_Response } from '../jev/gateway.js';
import type { Jev_Request } from '../jev/types.js';
import { satisfiesMinimumEvidence } from '../outcome/evidence.js';
import { createCapabilityRegistry } from '../run/capabilities.js';
import { run } from '../run/pipeline.js';
import type { RuntimeHookInput } from '../run/types.js';
import {
  createBrowserCapability,
  mapLoopResultToRuntimeResult,
  selectClaim,
  type BrowserLike,
} from './capability.js';
import { GatewayTestSupport } from './gateway.testsupport.js';
import type { LoopResult } from './loop.js';
import type { ActionableElementSnapshot, Observation, ObservedElement } from './observe.js';
import type { PlaywrightPage } from './playwright-types.js';
import { JEV_IMAGE_MAX_SIDE } from '../jev/limits.js';
import { pngHeader } from '../jev/limits.testsupport.js';
import type { TargetHandle, TargetOptions } from './target.js';

// Unit tests for the Browser_Capability (task 10.6).
// Requirements: 13.1, 13.3, 13.4, 13.5, 13.6, 13.8, 13.9, 13.11, 13.12, 13.13, 13.14

const BASE_URL = 'http://localhost:4000';

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

const snapshots: ActionableElementSnapshot[] = [
  { tag: 'button', role: 'button', name: 'Alpha', visible: true, enabled: true, cssPath: 'html > body > button:nth-of-type(1)', id: 'alpha' },
];

function fakePage(finalPng?: Uint8Array, options: { texts?: readonly string[] } = {}): PlaywrightPage {
  const texts = options.texts ?? [];
  const locator = {
    count: async () => 1,
    click: async () => undefined,
    fill: async () => undefined,
    isVisible: async () => true,
    isEnabled: async () => true,
    first: () => locator,
    locator: () => locator,
  };
  const page = {
    url: () => `${BASE_URL}/`,
    title: async () => 'Fake',
    locator: () => locator,
    goto: async () => undefined,
    evaluate: async (script: unknown) => {
      // Screenshot masking asks for CSS paths of nodes that contain a fixture value.
      // The snapshot script is the one that carries page text.
      if (typeof script === 'string' && script.includes('values.some')) return [];
      return { elements: snapshots, texts: [...texts] };
    },
    screenshot: async (opts?: { path?: string }) => {
      const isFinal = (opts?.path ?? '').endsWith('-final.png');
      const bytes = isFinal && finalPng !== undefined ? finalPng : new Uint8Array([137, 80, 78, 71]);
      if (opts?.path !== undefined) {
        const { writeFile } = await import('node:fs/promises');
        await writeFile(opts.path, bytes);
      }
      return bytes;
    },
    route: async () => undefined,
    unroute: async () => undefined,
    on: () => undefined,
    off: () => undefined,
    close: async () => undefined,
    isClosed: () => false,
  };
  return page as unknown as PlaywrightPage;
}

function fakeBrowser() {
  const browser = {
    closed: 0,
    newPage: async () => fakePage(),
    close: async () => {
      browser.closed += 1;
    },
  };
  return browser satisfies BrowserLike & { closed: number };
}

function fakeTarget() {
  const handle = {
    stopped: 0,
    baseUrl: BASE_URL,
    mode: 'attach',
    lastStatus: 200,
    logs: '',
    warnings: [] as string[],
    stop: async () => {
      handle.stopped += 1;
    },
  };
  return handle as unknown as TargetHandle & { stopped: number };
}

/** Records `request.state` of text requests, then delegates to the scripted gateway. */
function stateCapturingGateway(answer: 'done' | 'click' | 'throw' = 'done'): JevGateway & { states: string[] } {
  const inner = scriptedGateway(answer);
  const states: string[] = [];
  return {
    states,
    async ask(request, options) {
      if (typeof request.state === 'string') states.push(request.state);
      return inner.ask(request, options);
    },
  };
}

/** Scripted text gateway: always answers option 0 for `next_action` or the given terminal answer. */
function scriptedGateway(answer: 'done' | 'click' | 'throw' = 'done'): JevGateway {
  return {
    async ask(_request: Jev_Request, _options?: AskOptions): Promise<Jev_Response> {
      if (answer === 'throw') throw new Error('gateway exploded');
      const probabilities =
        answer === 'done'
          ? { '0': 0.05, done: 0.9, give_up: 0.02 }
          : { '0': 0.9, done: 0.02, give_up: 0.02 };
      return {
        model: 'typesafe/jev-1.14-test',
        answers: {
          next_action: { type: 'choice', probabilities },
          state_reached_dom: { type: 'noul', noul: 0.05 },
        },
        usage: { input_tokens: 0, output_tokens: 0 },
      } as unknown as Jev_Response;
    },
  };
}

function claim(id: string, text: string, probability: number | null = 0.9): Claim {
  return {
    id,
    text,
    probability,
    declared: probability === null,
    provenance: { provider: 'cli' },
  } as unknown as Claim;
}

function perClaim(claimId: string, surface: Surface, needed: boolean, observable: number): PerClaimAssessment {
  return {
    claimId,
    runtimeObservable: observable,
    checksAdequate: 0,
    surface,
    surfaceConfidence: 1,
    needed,
    uncertain: false,
  };
}

function assessmentOf(rows: PerClaimAssessment[], changeText = 'change subject text'): Assessment {
  return {
    claimStatus: rows.length > 0 ? 'identified' : 'not_identified',
    subjects: [{ id: 'change', kind: 'change', text: changeText, provenance: { source: 'title' } }],
    perClaim: rows,
    required: true,
    decidedBy: 'classifier',
    surface: 'browser_ui',
    record: {},
  } as unknown as Assessment;
}

const context: ChangeContext = {
  change: {
    title: 'Add settings modal',
    files: [{ path: 'src/settings.ts', status: 'modified', patch: '+const settingsModal = 1;', provenance: { provider: 'git' } }],
    commits: [],
    claims: [],
    provenance: [],
  },
} as unknown as ChangeContext;

const config = { target: { url: BASE_URL } } as unknown as EffectiveConfig;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('createBrowserCapability', () => {
  let runDir: string;
  let target: ReturnType<typeof fakeTarget>;
  let browser: ReturnType<typeof fakeBrowser>;
  let openTarget: ReturnType<typeof vi.fn<(o: TargetOptions) => Promise<TargetHandle>>>;
  let launchBrowser: ReturnType<typeof vi.fn<() => Promise<BrowserLike>>>;

  beforeEach(async () => {
    runDir = await mkdtemp(path.join(os.tmpdir(), 'ce-capability-'));
    target = fakeTarget();
    browser = fakeBrowser();
    openTarget = vi.fn(async () => target);
    launchBrowser = vi.fn(async () => browser);
  });
  afterEach(async () => {
    await rm(runDir, { recursive: true, force: true });
  });

  const capability = (onLoopResult?: (i: { loopResult: LoopResult; selectedClaim: unknown; runDir: string }) => void) =>
    createBrowserCapability({
      cwd: runDir,
      env: {},
      openTarget,
      launchBrowser,
      ...(onLoopResult === undefined ? {} : { onLoopResult }),
    });

  const input = (extra: Partial<RuntimeHookInput> = {}): RuntimeHookInput => {
    const claims = [claim('c1', 'the settings modal opens')];
    return {
      context,
      claims,
      assessment: assessmentOf([perClaim('c1', 'browser_ui', true, 0.9)]),
      config,
      gateway: new GatewayTestSupport({ inner: scriptedGateway('done') }),
      runDir,
      ...extra,
    };
  };

  it('has the structural shape of a browser_ui CapabilityEntry', () => {
    const entry = capability();
    expect(entry.name).toBe('browser_ui');
    expect(entry.surfaces).toEqual(['browser_ui']);
    expect(typeof entry.run).toBe('function');
  });

  it('stops the target and closes the browser on success, and maps to minimum evidence', async () => {
    const result = await capability().run(input());
    expect(target.stopped).toBe(1);
    expect(browser.closed).toBe(1);
    expect(openTarget).toHaveBeenCalledTimes(1);
    expect(openTarget.mock.calls[0]![0].runDir).toBe(runDir);
    expect(result.evidence.subject.url).toBe(BASE_URL);
    expect(result.evidence.claim).toMatchObject({ status: 'identified', id: 'c1', text: 'the settings modal opens' });
    expect(result.evidence.artifacts).toEqual({ runDir, reportPath: path.join(runDir, 'report.html') });
    expect(result.evidence.observations.length).toBeGreaterThanOrEqual(1);
    expect(satisfiesMinimumEvidence(result.evidence)).toBe(true);
  });

  it('stops the target and closes the browser when the loop raises, and propagates the error', async () => {
    const error = await capability()
      .run(input({ gateway: new GatewayTestSupport({ inner: scriptedGateway('throw') }) }))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as { stage?: string }).stage).toBe('runtime');
    expect(target.stopped).toBe(1);
    expect(browser.closed).toBe(1);
  });

  it('stops the target and closes the browser when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await capability()
      .run(input({ signal: controller.signal }))
      .catch(() => undefined);
    expect(target.stopped).toBe(1);
    expect(browser.closed).toBe(1);
  });

  it('passes the browser resizer to the loop, which downscales an oversized final image (issue #64)', async () => {
    const calls: Array<{ maxSide: number; size: number }> = [];
    const withResizer = {
      ...fakeBrowser(),
      newPage: async () => fakePage(pngHeader(1280, 1967)),
      resizePng: async (png: Uint8Array, maxSide: number) => {
        calls.push({ maxSide, size: png.length });
        return pngHeader(999, maxSide);
      },
    } satisfies BrowserLike;
    launchBrowser.mockResolvedValueOnce(withResizer);
    await capability().run(input());
    expect(calls).toEqual([{ maxSide: JEV_IMAGE_MAX_SIDE, size: 33 }]);
  });

  it('stops the target when the browser fails to launch', async () => {
    launchBrowser.mockRejectedValueOnce(new Error('no chromium'));
    await expect(capability().run(input())).rejects.toThrow('no chromium');
    expect(target.stopped).toBe(1);
    expect(browser.closed).toBe(0);
  });

  it('invokes the Loop_Sink with the raw LoopResult, the Selected_Claim and the Run_Dir', async () => {
    const sink = vi.fn();
    await capability(sink).run(input());
    expect(sink).toHaveBeenCalledTimes(1);
    const arg = sink.mock.calls[0]![0] as { loopResult: LoopResult; selectedClaim: { status: string }; runDir: string };
    expect(arg.runDir).toBe(runDir);
    expect(arg.selectedClaim.status).toBe('identified');
    const loopResult = arg.loopResult;
    expect(loopResult.stopReason).toBe('done');
    expect(loopResult.observations.length).toBeGreaterThanOrEqual(1);
  });

  it('works on the Claim chosen by selectClaim and passes its text to the loop', async () => {
    const seen: string[] = [];
    const inner = scriptedGateway('done');
    const gateway: JevGateway = {
      ask: async (request, options) => {
        seen.push(JSON.stringify(request));
        return inner.ask(request, options);
      },
    };
    await capability().run(
      input({
        claims: [claim('c1', 'first claim text'), claim('c2', 'second claim text')],
        assessment: assessmentOf([perClaim('c1', 'browser_ui', false, 0.5), perClaim('c2', 'browser_ui', true, 0.6)]),
        gateway,
      }),
    );
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((s) => s.includes('second claim text'))).toBe(true);
    expect(seen.some((s) => s.includes('first claim text'))).toBe(false);
  });

  it('calls makeRedactText once per run and puts its output in the decision state', async () => {
    const makeRedactText = vi.fn(
      (_config: EffectiveConfig, _env: Record<string, string | undefined>) => (text: string) =>
        text.replace('SECRET', '[redacted]'),
    );
    const gateway = stateCapturingGateway('done');
    await createBrowserCapability({
      cwd: runDir,
      env: {},
      openTarget,
      launchBrowser: async () => ({
        newPage: async () => fakePage(undefined, { texts: ['Value SECRET here.'] }),
        close: async () => undefined,
      }),
      makeRedactText,
    }).run(input({ gateway }));

    expect(makeRedactText).toHaveBeenCalledTimes(1);
    expect(makeRedactText.mock.calls[0]![0]).toBe(config);
    expect(gateway.states.length).toBeGreaterThan(0);
    for (const state of gateway.states) {
      expect(state).toContain('- "Value [redacted] here."');
      expect(state).not.toContain('SECRET');
    }
  });

  it('with no factory, redacts only fixture values and the run still resolves', async () => {
    const gateway = stateCapturingGateway('done');
    const runConfig = {
      target: { url: BASE_URL },
      runtime: { fixtures: { pw: 'hunter2' } },
    } as EffectiveConfig;
    const result = await createBrowserCapability({
      cwd: runDir,
      env: {},
      openTarget,
      launchBrowser: async () => ({
        newPage: async () => fakePage(undefined, { texts: ['Value SECRET hunter2.'] }),
        close: async () => undefined,
      }),
    }).run(input({ gateway, config: runConfig }));

    expect(result.finalState).toBe('reached');
    expect(gateway.states.length).toBeGreaterThan(0);
    for (const state of gateway.states) {
      expect(state).toContain('SECRET');
      expect(state).toContain('[redacted]');
      expect(state).not.toContain('hunter2');
    }
  });
});

describe('mapLoopResultToRuntimeResult firstObservationBlank', () => {
  const element: ObservedElement = {
    ref: 'e1',
    role: 'button',
    name: 'Go',
    locator: 'css=#e1',
    visible: true,
    enabled: true,
    fixtureKeys: [],
  };

  function observation(step: number, elements: ObservedElement[]): Observation {
    return {
      step,
      url: `${BASE_URL}/`,
      title: 'T',
      domDigest: `d${step}`,
      elements,
      navigation: [],
      screenshot: `screenshots/${step}.png`,
    };
  }

  function map(observations: Observation[]) {
    const [first] = observations;
    return mapLoopResultToRuntimeResult({
      loopResult: {
        finalState: 'not_reached',
        observations,
        steps:
          first === undefined
            ? []
            : [{ observation: first, action: { kind: 'done' }, probabilities: {}, alternatives: [] }],
        eventLog: [],
        finalSignals: {},
        stopReason: 'done',
        modelIds: [],
      },
      selectedClaim: { status: 'not_identified', text: 'x' },
      change: { title: 'x', files: [], commits: [], claims: [], provenance: [] },
      baseUrl: BASE_URL,
      runDir: '/tmp/run',
    });
  }

  it('sets firstObservationBlank when step 0 is blank', () => {
    const result = map([observation(0, [])]);
    expect(result.evidence.firstObservationBlank).toBe(true);
  });

  it('omits the key when only a later step is blank', () => {
    const result = map([observation(0, [element]), observation(1, [])]);
    expect(result.evidence).not.toHaveProperty('firstObservationBlank');
  });
});

describe('selectClaim', () => {
  const claims = [claim('a', 'claim a'), claim('b', 'claim b'), claim('c', 'claim c')];

  it('prefers a needed browser_ui Claim over a higher-scoring one that is not needed', () => {
    // a scores 0.99 * 0.99. b scores 0.5 * 0.4. The needed pool still wins.
    const ranked = [
      claim('a', 'claim a', 0.99),
      claim('b', 'claim b', 0.5),
      claim('c', 'claim c', 0.99),
    ];
    const assessment = assessmentOf([
      perClaim('a', 'browser_ui', false, 0.99),
      perClaim('b', 'browser_ui', true, 0.4),
      perClaim('c', 'http_api', true, 0.95),
    ]);
    expect(selectClaim(ranked, assessment)).toMatchObject({ status: 'identified', text: 'claim b' });
  });

  it('selects the needed browser_ui Claim with the higher is_behavior product', () => {
    const ranked = [
      claim('c1', 'vague title', 0.84),
      claim('c2', 'concrete behavior', 0.93),
      claim('c6', 'another heading', 0.85),
    ];
    const assessment = assessmentOf([
      perClaim('c1', 'browser_ui', true, 0.94),
      perClaim('c2', 'browser_ui', true, 0.93),
      perClaim('c6', 'browser_ui', true, 0.94),
    ]);
    expect(selectClaim(ranked, assessment)).toMatchObject({
      status: 'identified',
      claim: { id: 'c2' },
      text: 'concrete behavior',
    });
  });

  it('counts a declared Claim as probability 1', () => {
    const ranked = [
      claim('declared', 'declared claim', null),
      claim('classified', 'classified claim', 0.9),
    ];
    const assessment = assessmentOf([
      perClaim('declared', 'browser_ui', true, 0.8),
      perClaim('classified', 'browser_ui', true, 0.85),
    ]);
    expect(selectClaim(ranked, assessment)).toMatchObject({
      status: 'identified',
      claim: { id: 'declared' },
      text: 'declared claim',
    });
  });

  it('keeps the first Claim when selection scores are equal', () => {
    const ranked = [
      claim('a', 'claim a', 0.8),
      claim('b', 'claim b', 0.5),
    ];
    const assessment = assessmentOf([
      perClaim('a', 'browser_ui', true, 0.5),
      perClaim('b', 'browser_ui', true, 0.8),
    ]);
    expect(selectClaim(ranked, assessment)).toMatchObject({ status: 'identified', text: 'claim a' });
  });

  it('falls back to the highest runtimeObservable browser_ui Claim when none is needed', () => {
    const assessment = assessmentOf([
      perClaim('a', 'browser_ui', false, 0.3),
      perClaim('b', 'browser_ui', false, 0.8),
      perClaim('c', 'http_api', false, 0.99),
    ]);
    expect(selectClaim(claims, assessment)).toMatchObject({ status: 'identified', text: 'claim b' });
  });

  it('breaks a tie by the first Claim in claims order', () => {
    const assessment = assessmentOf([
      perClaim('a', 'browser_ui', true, 0.7),
      perClaim('b', 'browser_ui', true, 0.7),
      perClaim('c', 'browser_ui', true, 0.7),
    ]);
    expect(selectClaim(claims, assessment)).toMatchObject({ status: 'identified', text: 'claim a' });
  });

  it('uses the change subject text and marks the Claim not identified when claims is empty', () => {
    expect(selectClaim([], assessmentOf([], 'Add settings modal'))).toEqual({
      status: 'not_identified',
      text: 'Add settings modal',
    });
  });

  it('maps an empty-claims run to a not_identified evidence claim that still satisfies minimum evidence', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ce-capability-empty-'));
    try {
      const entry = createBrowserCapability({
        cwd: dir,
        env: {},
        openTarget: async () => fakeTarget(),
        launchBrowser: async () => fakeBrowser(),
      });
      const result = await entry.run({
        context,
        claims: [],
        assessment: assessmentOf([], 'Add settings modal'),
        config,
        gateway: new GatewayTestSupport({ inner: scriptedGateway('done') }),
        runDir: dir,
      });
      expect(result.evidence.claim).toEqual({ status: 'not_identified' });
      expect(satisfiesMinimumEvidence(result.evidence)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('Browser_Capability wired through run()', () => {
  let cwd: string;
  beforeEach(async () => {
    cwd = await mkdtemp(path.join(os.tmpdir(), 'ce-capability-run-'));
  });
  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  const NOW = new Date('2026-01-02T03:04:05.678Z');

  /** Answers the assessment questions only; every run in this block stops before any loop request. */
  function assessmentGateway(observable: number, adequate: number): JevGateway {
    return {
      async ask(request: Jev_Request): Promise<Jev_Response> {
        const answers: Record<string, unknown> = {};
        for (const name of Object.keys(request.questions)) {
          if (name === 'surface') {
            answers[name] = {
              type: 'choice',
              probabilities: Object.fromEntries(SURFACE_LABELS.map((l) => [l, l === 'browser_ui' ? 1 : 0])),
            };
          } else if (name === 'runtime_observable') {
            answers[name] = { type: 'noul', noul: observable };
          } else if (name === 'checks_adequate') {
            answers[name] = { type: 'noul', noul: adequate };
          } else {
            answers[name] = { type: 'noul', noul: 0.01 };
          }
        }
        return { model: 'stub', answers, usage: { input_tokens: 0, output_tokens: 0 } } as unknown as Jev_Response;
      },
    };
  }

  const runOptions = (gateway: JevGateway, openTarget: (o: TargetOptions) => Promise<TargetHandle>) => ({
    cwd,
    env: { OPENROUTER_API_KEY: 'sk-or-fake-key-0123456789abcdef' },
    gateway,
    now: () => NOW,
    stderr: { write: () => true },
    exec: () => ({ error: Object.assign(new Error('no git'), { code: '1' }) }),
    capabilities: createCapabilityRegistry([
      createBrowserCapability({
        cwd,
        env: {},
        openTarget,
        launchBrowser: async () => {
          throw new Error('stop after openTarget');
        },
      }),
    ]),
    contextProviders: {
      git: () => ({ files: [], commits: [], truncated: [], status: { name: 'git', status: 'unavailable', reason: 'not-a-repository' } }),
      github: () => ({ pullRequest: { title: 'Add login form' }, status: { name: 'github', status: 'used' } }),
      cli: () => ({ claims: [], status: { name: 'cli', status: 'unavailable', reason: 'no-input' } }),
      junit: () => ({ checks: [], status: { name: 'junit', status: 'unavailable', reason: 'not-configured' } }),
    },
  });

  it('never calls the capability when the Assessment is not required', async () => {
    const openTarget = vi.fn(async () => fakeTarget());
    const result = await run(runOptions(assessmentGateway(0.05, 0.95), openTarget) as unknown as Parameters<typeof run>[0]);
    expect(result).toMatchObject({ kind: 'resolved', outcome: 'SKIPPED' });
    expect(openTarget).not.toHaveBeenCalled();
  });

  it('computes runDir for the capability even when a gateway is supplied', async () => {
    const target = fakeTarget();
    const openTarget = vi.fn(async (_o: TargetOptions) => target);
    await run(runOptions(assessmentGateway(0.95, 0.05), openTarget) as unknown as Parameters<typeof run>[0]);
    expect(openTarget).toHaveBeenCalledTimes(1);
    const options = openTarget.mock.calls[0]![0];
    expect(options.runDir).toBe(path.resolve(cwd, '.ce/runs', 'run-2026-01-02T03-04-05-678Z'));
    expect(target.stopped).toBe(1);
  });
});
