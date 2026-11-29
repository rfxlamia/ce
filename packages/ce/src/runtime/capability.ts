/**
 * Browser_Capability (spec observe-decide-execute-loop, Requirement 13).
 *
 * This part holds the two pure functions: `selectClaim` and `mapLoopResultToRuntimeResult`.
 * No import of `playwright`, no I/O, no file writes.
 */

import path from 'node:path';

import type { Assessment, Claim } from '../assessment/index.js';
import type { ChangeContext } from '../context/types.js';
import type { RuntimeResult } from '../outcome/index.js';
import { ConfigDefaults } from '../config/defaults.js';
import { parseDuration } from '../config/duration.js';
import type { EffectiveConfig } from '../config/schema.js';
import type { CapabilityEntry, RuntimeHookInput } from '../run/types.js';
import { changeTermsFrom } from './decide.js';
import type { RuntimeTrace } from '../evidence/trace.js';
import { runLoop, type LoopClock, type LoopResult, type RunLoopInput, type StepLogEntry } from './loop.js';
import { createRedactor, isBlankObservation } from './observe.js';
import type { PlaywrightPage } from './playwright-types.js';
import { resizePngInBrowser } from './resize.js';
import { targetOptionsFromConfig, type TargetHandle, type TargetOptions } from './target.js';

/** The one Claim the loop works on, or the Change text when no Claim was identified. */
export type SelectedClaim =
  | { status: 'identified'; claim: Claim; text: string }
  | { status: 'not_identified'; text: string };

/**
 * Requirement 13 criterion 6, ranked by the product in ADR 0005. Filters in order:
 * `browser_ui` Claims that are needed, then `browser_ui` Claims, then all Claims.
 * The highest `(probability ?? 1) * runtimeObservable` wins. A missing `perClaim` entry
 * scores 0. A tie goes to the first Claim in `claims` order. With no Claims, the text
 * of the `change` subject is used.
 */
export function selectClaim(claims: readonly Claim[], assessment: Assessment): SelectedClaim {
  if (claims.length === 0) {
    const subject = assessment.subjects.find((s) => s.kind === 'change');
    return { status: 'not_identified', text: subject?.text ?? '' };
  }

  const entryOf = (claim: Claim) => assessment.perClaim.find((p) => p.claimId === claim.id);
  // Not named `score`: jev/architecture.test.ts reserves that call for the SDK helper.
  const selectionScore = (claim: Claim): number =>
    (claim.probability ?? 1) * (entryOf(claim)?.runtimeObservable ?? 0);

  const browser = claims.filter((c) => entryOf(c)?.surface === 'browser_ui');
  const needed = browser.filter((c) => entryOf(c)?.needed === true);
  const pool = needed.length > 0 ? needed : browser.length > 0 ? browser : claims;

  let best = pool[0] as Claim;
  for (const claim of pool) {
    if (selectionScore(claim) > selectionScore(best)) best = claim;
  }
  return { status: 'identified', claim: best, text: best.text };
}

export interface MapLoopResultInput {
  loopResult: LoopResult;
  selectedClaim: SelectedClaim;
  change: ChangeContext['change'];
  baseUrl: string;
  runDir: string;
  /** Redactor input only. Values never appear in the output. */
  fixtureValues?: readonly string[];
}

/**
 * Requirement 13 criterion 8. Pure and total. `LoopResult.subjectBox` holds fractions of the
 * screenshot, not pixels; it is copied into `trace.finalBox` unchanged.
 */
export function mapLoopResultToRuntimeResult(input: MapLoopResultInput): RuntimeResult {
  const { loopResult, selectedClaim, change, baseUrl, runDir } = input;
  const redact = createRedactor(input.fixtureValues ?? []);

  const evidenceChange: RuntimeResult['evidence']['change'] = {
    files: change.files.map((file) => file.path),
  };
  if (change.title !== undefined) evidenceChange.title = change.title;
  if (change.description !== undefined) evidenceChange.description = change.description;
  if (change.base !== undefined) evidenceChange.base = change.base;
  if (change.head !== undefined) evidenceChange.head = change.head;

  const claim: RuntimeResult['evidence']['claim'] =
    selectedClaim.status === 'identified'
      ? {
          status: 'identified',
          id: selectedClaim.claim.id,
          text: selectedClaim.claim.text,
          provenance: selectedClaim.claim.provenance,
        }
      : { status: 'not_identified' };

  const actions: RuntimeResult['evidence']['actions'] = [];
  for (const step of loopResult.steps) {
    if (step.executed !== true) continue; // refused or timed-out Actions were not performed
    const action = step.action;
    if (action.kind === 'click' || action.kind === 'fill' || action.kind === 'goto') {
      actions.push({ kind: action.kind, description: describeAction(step, redact) });
    }
  }

  const trace: RuntimeTrace = {
    steps: loopResult.steps.map((s) => ({
      step: s.observation.step,
      url: s.observation.url,
      title: s.observation.title,
      screenshot: s.observation.screenshot,
      action: { kind: s.action.kind, description: describeAction(s, redact) },
      executed: s.executed === true,
      probabilities: { ...s.probabilities },
      alternatives: s.alternatives.map((a) => ({ key: a.key, description: redact(a.description), probability: a.probability })),
    })),
    eventLog: loopResult.eventLog.map((e) => ({ step: e.step, kind: e.kind, detail: e.detail })),
    stopReason: loopResult.stopReason,
    modelIds: [...loopResult.modelIds],
  };
  if (loopResult.finalScreenshot !== undefined) trace.finalScreenshot = loopResult.finalScreenshot;
  if (loopResult.finalPage !== undefined) {
    trace.finalPage = { step: loopResult.finalPage.step, reason: loopResult.finalPage.reason };
  }
  if (loopResult.finalImageModel !== undefined) trace.finalImageModel = loopResult.finalImageModel;
  if (loopResult.finalImageError !== undefined) trace.finalImageError = loopResult.finalImageError;
  if (loopResult.subjectBox !== undefined) trace.finalBox = { ...loopResult.subjectBox };
  trace.finalSignals = { ...loopResult.finalSignals };

  const evidence: RuntimeResult['evidence'] = {
    change: evidenceChange,
    claim,
    subject: { url: baseUrl },
    actions,
    observations: loopResult.observations.map((o) => ({ step: o.step, screenshot: o.screenshot })),
    artifacts: { runDir, reportPath: path.join(runDir, 'report.html') },
  };
  const first = loopResult.observations[0];
  if (first !== undefined && isBlankObservation(first)) {
    evidence.firstObservationBlank = true;
  }

  return {
    finalState: loopResult.finalState,
    evidence,
    trace,
  };
}

/** Redacted description of the Action of one step. Empty for `done` and `give_up`. */
export function describeAction(step: StepLogEntry, redact: (text: string) => string): string {
  const action = step.action;
  if (action.kind === 'click' || action.kind === 'fill') {
    const element = step.observation.elements.find((e) => e.ref === action.ref);
    const target = element === undefined ? action.ref : `${element.role} "${element.name}"`;
    return redact(action.kind === 'fill' ? `${target} from fixture "${action.fixtureKey}"` : target);
  }
  if (action.kind === 'goto') return redact(action.url);
  return '';
}

// ---------------------------------------------------------------------------
// createBrowserCapability (Requirement 13)
// ---------------------------------------------------------------------------

/** A launched browser: hands out pages already configured with the viewport, and closes. */
export interface BrowserLike {
  newPage(): Promise<PlaywrightPage>;
  close(): Promise<void>;
  /**
   * Optional: downscales a PNG so its longest side is at most `maxSide` (issue #64). Returns
   * `undefined` on failure or after `timeoutMs`. Without it, the final image is sent as is.
   */
  resizePng?(png: Uint8Array, maxSide: number, timeoutMs: number): Promise<Uint8Array | undefined>;
}

export interface BrowserCapabilityDeps {
  cwd: string;
  env: Record<string, string | undefined>;
  openTarget: (options: TargetOptions) => Promise<TargetHandle>;
  launchBrowser?: (options: { viewport: { width: number; height: number } }) => Promise<BrowserLike>;
  clock?: LoopClock;
  /** Loop_Sink: receives the raw LoopResult, the Selected_Claim and the Run_Dir. Default no-op. */
  onLoopResult?: (input: {
    loopResult: LoopResult;
    selectedClaim: SelectedClaim;
    runDir: string;
  }) => void | Promise<void>;
  /**
   * Builds the page-text redactor for one run. `run()` calls it once with that
   * run's config. Without it, only fixture redaction applies.
   */
  makeRedactText?: (
    config: EffectiveConfig,
    env: Record<string, string | undefined>,
  ) => (text: string) => string;
}

/** Default launcher. Playwright is imported lazily so no static path from `index.ts` reaches it. */
async function defaultLaunchBrowser(options: {
  viewport: { width: number; height: number };
}): Promise<BrowserLike> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  return {
    newPage: async () => (await browser.newPage({ viewport: options.viewport })) as unknown as PlaywrightPage,
    close: () => browser.close(),
    // A separate blank page, so the Subject page is never touched.
    resizePng: (png, maxSide, timeoutMs) =>
      resizePngInBrowser(
        async () => (await browser.newPage()) as unknown as PlaywrightPage,
        png,
        maxSide,
        timeoutMs,
      ),
  };
}

export function createBrowserCapability(deps: BrowserCapabilityDeps): CapabilityEntry {
  const launchBrowser = deps.launchBrowser ?? defaultLaunchBrowser;
  const onLoopResult = deps.onLoopResult ?? (() => undefined);

  return {
    name: 'browser_ui',
    surfaces: ['browser_ui'],
    run: async (input: RuntimeHookInput): Promise<RuntimeResult> => {
      const { context, claims, assessment, config, gateway, runDir, signal } = input;

      const runtime = config.runtime ?? {};
      const defaults = ConfigDefaults.runtime ?? {};
      const maxSteps = runtime['max-steps'] ?? defaults['max-steps'] ?? 12;
      const timeBudgetMs = parseDuration(runtime.timeout ?? defaults.timeout ?? '90s');
      const viewport = {
        width: runtime.viewport?.width ?? defaults.viewport?.width ?? 1280,
        height: runtime.viewport?.height ?? defaults.viewport?.height ?? 800,
      };
      const fixtures = runtime.fixtures ?? {};
      const selected = selectClaim(claims, assessment);
      const redactText = deps.makeRedactText?.(config, deps.env);

      let target: TargetHandle | undefined;
      let browser: BrowserLike | undefined;
      try {
        const targetExtras: { cwd: string; env: Record<string, string | undefined>; runDir: string; signal?: AbortSignal } = {
          cwd: deps.cwd,
          env: deps.env,
          runDir,
        };
        if (signal !== undefined) targetExtras.signal = signal;
        target = await deps.openTarget(targetOptionsFromConfig(config, targetExtras));

        browser = await launchBrowser({ viewport });
        const page = await browser.newPage();
        // The loop observes the current page; start it on the Subject, not on about:blank.
        await page.goto(target.baseUrl, { timeout: timeBudgetMs });

        const loopInput: RunLoopInput = {
          page,
          gateway,
          claim: selected.text,
          changeTerms: changeTermsFrom(context.change.files),
          targetOrigin: new URL(target.baseUrl).origin,
          routes: config.target?.routes ?? [],
          fixtures,
          maxSteps,
          timeBudgetMs,
          runDir,
        };
        if (signal !== undefined) loopInput.signal = signal;
        if (deps.clock !== undefined) loopInput.clock = deps.clock;
        if (redactText !== undefined) loopInput.redactText = redactText;
        const launched = browser;
        if (launched.resizePng !== undefined) {
          loopInput.resizeImage = (png, maxSide, timeoutMs) => launched.resizePng!(png, maxSide, timeoutMs);
        }
        const loopResult = await runLoop(loopInput);

        await onLoopResult({ loopResult, selectedClaim: selected, runDir });
        return mapLoopResultToRuntimeResult({
          loopResult,
          selectedClaim: selected,
          change: context.change,
          baseUrl: target.baseUrl,
          runDir,
          fixtureValues: Object.values(fixtures),
        });
      } finally {
        try {
          await browser?.close();
        } finally {
          await target?.stop();
        }
      }
    },
  };
}
