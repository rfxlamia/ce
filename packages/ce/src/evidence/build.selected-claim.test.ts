// Selected_Claim is copied onto runtime only when a complete trace exists.
import { describe, expect, it } from 'vitest';
import type { Claim, Surface } from '../assessment/types.js';
import { ConfigDefaults } from '../config/defaults.js';
import type { RedactedConfig } from '../config/redact.js';
import type { ChangeContext } from '../context/types.js';
import { StageError } from '../errors.js';
import { resolveOutcome } from '../outcome/resolve.js';
import type { RuntimeResult } from '../outcome/types.js';
import { buildRunRecord, type BuildRunRecordInput } from './build.js';
import { RunRecordSchema } from './schema.js';

const provenance = { provider: 'cli' as const };

const config: RedactedConfig = {
  config: ConfigDefaults,
  meta: { fileRead: null, fileIgnored: null, ignoredEnvNames: [], sources: {} },
  credentials: { provider: 'openrouter', envVar: 'OPENROUTER_API_KEY' },
};

const context: ChangeContext = {
  change: {
    title: 'Add login',
    files: [{ path: 'src/login.ts', status: 'added', patch: '+secret patch', provenance }],
    commits: [{ sha: 'abc', message: 'wip', provenance }],
    claims: [{ text: 'Login shows a welcome message', provenance }],
    provenance: [provenance],
  },
  candidates: [],
  checks: [],
  truncated: [],
  providers: [{ name: 'cli', status: 'used' }],
  redactions: [],
};

const claim: Claim = {
  id: 'c1',
  text: 'Login shows a welcome message',
  probability: 0.9,
  declared: true,
  provenance,
};

function assessmentFor(surface: Surface) {
  return {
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
      modelIds: ['typesafe/jev-1.14-2026'],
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
}

const timings = {
  startedAt: '2026-01-01T00:00:00.000Z',
  durationMs: 120,
  stages: { config: 1, context: 2, assessment: 3, runtime: 4 },
};

function runtimeResult(claimOnEvidence: RuntimeResult['evidence']['claim']): RuntimeResult {
  return {
    finalState: 'reached',
    evidence: {
      change: { title: 'Add login', files: ['src/login.ts'] },
      claim: claimOnEvidence,
      subject: { url: 'http://localhost:3000' },
      actions: [{ kind: 'click', description: 'button "Log in"' }],
      observations: [{ step: 0, screenshot: 'step-0.png' }],
      artifacts: { runDir: '.ce/runs/r1', reportPath: 'run.json' },
    },
    trace: {
      steps: [
        {
          step: 0,
          url: 'http://localhost:3000',
          title: 'Home',
          screenshot: 'step-0.png',
          action: { kind: 'click', description: 'button "Log in"' },
          executed: true,
          probabilities: { e1: 0.8 },
          alternatives: [],
        },
      ],
      eventLog: [],
      stopReason: 'reached',
      modelIds: ['typesafe/jev-1.14-2026'],
    },
  };
}

function build(input: BuildRunRecordInput) {
  const record = buildRunRecord(input);
  expect(RunRecordSchema.safeParse(record).success, JSON.stringify(RunRecordSchema.safeParse(record))).toBe(true);
  return record;
}

describe('runtime.selectedClaim', () => {
  it('copies an identified claim as id only', () => {
    const assessment = assessmentFor('browser_ui');
    const runtime = runtimeResult({
      status: 'identified',
      id: 'c2',
      text: 'The settings modal opens',
      provenance,
    });
    const resolution = resolveOutcome({ assessment, runtime });
    const r = build({
      resolution,
      config,
      context,
      claims: [claim],
      assessment,
      runtime,
      error: null,
      artifacts: [],
      timings,
    });
    expect(r.runtime).toEqual({
      stopReason: 'reached',
      selectedClaim: { status: 'identified', id: 'c2' },
    });
    expect(JSON.stringify(r.runtime)).not.toContain('The settings modal opens');
  });

  it('copies finalPage from the trace only', () => {
    const assessment = assessmentFor('browser_ui');
    const runtime = runtimeResult({
      status: 'identified',
      id: 'c2',
      text: 'The settings modal opens',
      provenance,
    });
    runtime.trace = {
      ...runtime.trace!,
      finalPage: { step: 0, reason: 'start-page' },
    };
    const resolution = resolveOutcome({ assessment, runtime });
    const r = build({
      resolution,
      config,
      context,
      claims: [claim],
      assessment,
      runtime,
      error: null,
      artifacts: [],
      timings,
    });
    expect(r.runtime?.finalPage).toEqual({ step: 0, reason: 'start-page' });
    expect(JSON.stringify(r.runtime)).not.toContain('http');
  });

  it('copies not_identified without claim text', () => {
    const assessment = assessmentFor('browser_ui');
    const runtime = runtimeResult({ status: 'not_identified' });
    const resolution = resolveOutcome({ assessment, runtime });
    const r = build({
      resolution,
      config,
      context,
      claims: [claim],
      assessment,
      runtime,
      error: null,
      artifacts: [],
      timings,
    });
    expect(r.runtime?.selectedClaim).toEqual({ status: 'not_identified' });
  });

  it('keeps runtime null for EVIDENCED without a trace', () => {
    const assessment = assessmentFor('browser_ui');
    const runtime = runtimeResult({ status: 'identified', id: 'c2', text: 'x', provenance });
    delete runtime.trace;
    const resolution = resolveOutcome({ assessment, runtime });
    const r = build({
      resolution,
      config,
      context,
      claims: [claim],
      assessment,
      runtime,
      error: null,
      artifacts: [],
      timings,
    });
    expect(r.outcome).toBe('EVIDENCED');
    expect(r.runtime).toBeNull();
  });

  it('keeps runtime null for ERROR with a partial trace', () => {
    const error = new StageError('runtime', new TypeError('x'));
    const resolution = resolveOutcome({ error });
    const partialTrace = {
      observations: [
        {
          step: 0,
          url: 'http://localhost:3000',
          title: 'Home',
          domDigest: 'd',
          elements: [],
          navigation: [],
          screenshot: 'step-0.png',
        },
      ],
      steps: [],
      eventLog: [],
    } as unknown as NonNullable<BuildRunRecordInput['partialTrace']>;
    const r = build({
      resolution,
      config,
      context,
      claims: [],
      assessment: null,
      runtime: null,
      error,
      partialTrace,
      artifacts: [],
      timings,
    });
    expect(r.outcome).toBe('ERROR');
    expect(r.steps.length).toBeGreaterThan(0);
    expect(r.runtime).toBeNull();
  });
});
