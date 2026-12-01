// Shared fixtures for the run() scenario E2E tests (Skipped, Unsupported, Evidenced). Literal
// context providers, scripted assessors and constants. No Jev call, no API key.
// run/pipeline.e2e.test.ts keeps its own copy of the Evidenced fixture and is not changed.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ResolveContextOptions } from '../context/resolve.js';
import type { JevGateway, Jev_Response } from '../jev/gateway.js';
import type { Jev_Request } from '../jev/types.js';

export const TIMEOUT = 180_000;
export const NOW = new Date('2026-01-02T03:04:05.678Z');
export const RUN_ID = 'run-2026-01-02T03-04-05-678Z';
/** Answer for any question name the script does not know: low probability, never throws. */
export const FALLBACK_NOUL = 0.01;

export type Providers = NonNullable<ResolveContextOptions['providers']>;

const HERE = dirname(fileURLToPath(import.meta.url));
export const EVIDENCED_RECORDINGS_PATH = join(
  HERE,
  '..',
  'jev',
  'fixtures',
  'runtime-dropdown-modal.recordings.json',
);

/** Env for run(): a copy of process.env without the Jev keys. */
export function envWithoutJevKeys(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env['OPENROUTER_API_KEY'];
  delete env['TYPESAFE_API_KEY'];
  return env;
}

// Literal copy of the catalog's Surface labels: run/ must not import jev/catalog
// (outcome/architecture.test.ts), so the fixtures name the questions and labels directly.
const SURFACE_LABELS = ['browser_ui', 'http_api', 'cli', 'backend_internal', 'native_app', 'non_runtime'] as const;

export interface AssessorScript {
  /** Surface that gets probability 1. */
  surface: (typeof SURFACE_LABELS)[number];
  checksAdequate: number;
  runtimeObservable: number;
}

/** Scripted Jev for the assessment stage. Unknown question names get the low-probability noul. */
export function scriptedAssessor(script: AssessorScript): JevGateway {
  return {
    async ask(request: Jev_Request): Promise<Jev_Response> {
      const answers: Record<string, unknown> = {};
      for (const name of Object.keys(request.questions)) {
        if (name === 'surface') {
          answers[name] = {
            type: 'choice',
            probabilities: Object.fromEntries(SURFACE_LABELS.map((l) => [l, l === script.surface ? 1 : 0])),
          };
        } else if (name === 'checks_adequate') answers[name] = { type: 'noul', noul: script.checksAdequate };
        else if (name === 'runtime_observable') answers[name] = { type: 'noul', noul: script.runtimeObservable };
        else answers[name] = { type: 'noul', noul: FALLBACK_NOUL };
      }
      return {
        model: 'stub-model',
        answers: answers as Jev_Response['answers'],
        usage: { input_tokens: 0, output_tokens: 0 },
      };
    },
  };
}

interface ProviderData {
  files: { path: string; patch: string }[];
  claim: string;
  checks: { name: string; status: 'passed'; location: string }[];
}

function buildProviders(data: ProviderData): Providers {
  return {
    git: () => ({
      files: data.files.map((f) => ({
        path: f.path,
        status: 'modified' as const,
        patch: f.patch,
        provenance: { provider: 'git' as const },
      })),
      commits: [],
      truncated: [],
      status: { name: 'git', status: 'used' },
    }),
    github: () => ({ status: { name: 'github', status: 'unavailable', reason: 'source-absent' } }),
    cli: () => ({
      claims: [{ text: data.claim, provenance: { provider: 'cli', location: '--claim[1]' } }],
      status: { name: 'cli', status: 'used' },
    }),
    junit: () =>
      data.checks.length === 0
        ? { checks: [], status: { name: 'junit', status: 'unavailable', reason: 'not-configured' } }
        : {
            checks: data.checks.map((c) => ({
              name: c.name,
              status: c.status,
              provenance: { provider: 'junit' as const, location: c.location },
            })),
            status: { name: 'junit', status: 'used' },
          },
  } as unknown as Providers;
}

export const SKIPPED_CLAIM = 'the counter increments by one per click';
export const SKIPPED_PROVIDERS = buildProviders({
  files: [{ path: 'examples/demo-app/src/main.ts', patch: '-count += 2\n+count += 1' }],
  claim: SKIPPED_CLAIM,
  checks: [{ name: 'counter increments once per click', status: 'passed', location: 'results.xml#0' }],
});
/** Existing Checks are adequate, runtime behavior is not observable. */
export const SKIPPED_ASSESSOR = scriptedAssessor({
  surface: 'browser_ui',
  checksAdequate: 0.95,
  runtimeObservable: 0.1,
});

export const UNSUPPORTED_CLAIM = 'the order total is recalculated server-side after a discount code is applied';
// In-memory data only: the file does not exist and is never written.
export const UNSUPPORTED_PROVIDERS = buildProviders({
  files: [{ path: 'examples/demo-app/server/orders.ts', patch: '-total = subtotal\n+total = subtotal - discount(code)' }],
  claim: UNSUPPORTED_CLAIM,
  checks: [],
});
/**
 * No adequate Check, dominant Surface backend_internal. 0.6 sits in the default uncertainty band
 * around the 0.6 observable threshold, so the default on-uncertain policy requires Evidence.
 */
export const UNSUPPORTED_ASSESSOR = scriptedAssessor({
  surface: 'backend_internal',
  checksAdequate: 0.05,
  runtimeObservable: 0.6,
});

export const EVIDENCED_CLAIM = 'the theme dropdown is fully visible inside the settings modal';
/** Same changed files as the loop scenarios of task 11.1, so the recordings match. */
export const EVIDENCED_PROVIDERS = buildProviders({
  files: [
    {
      path: 'examples/demo-app/src/main.ts',
      patch: '+function wireDropdown(triggerId, listId, onChoose) {}\n+wireDropdown("theme-trigger", "theme-list")',
    },
    { path: 'examples/demo-app/index.html', patch: '+<div role="dialog" aria-label="Settings">' },
  ],
  claim: EVIDENCED_CLAIM,
  checks: [],
});
/** browser_ui, runtime observable, checks inadequate. */
export const EVIDENCED_ASSESSOR = scriptedAssessor({
  surface: 'browser_ui',
  checksAdequate: 0.05,
  runtimeObservable: 0.95,
});
