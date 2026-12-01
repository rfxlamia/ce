// End-to-end scenario "backend-only Change" -> UNSUPPORTED through run(). No Subject is started and
// no browser is launched: no ce.yml target, a temporary cwd, literal context providers and a
// scripted gateway. No Jev call, no API key. Nothing is written to examples/demo-app.
// Fixtures live in scenarios.testsupport.ts.

import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunRecordSchema } from '../evidence/schema.js';
import { exitCodeFor } from '../outcome/exit-code.js';
import { DemoAppCleanup, makeTempDir } from '../runtime/demo-app.testsupport.js';
import { run } from './pipeline.js';
import {
  NOW,
  RUN_ID,
  TIMEOUT,
  UNSUPPORTED_ASSESSOR,
  UNSUPPORTED_CLAIM,
  UNSUPPORTED_PROVIDERS,
  envWithoutJevKeys,
} from './scenarios.testsupport.js';

const cleanup = new DemoAppCleanup();
let cwd = '';

beforeAll(async () => {
  cwd = cleanup.addDir(await makeTempDir('ce-run-unsupported-e2e-cwd-'));
}, TIMEOUT);

afterAll(async () => {
  await cleanup.run();
}, TIMEOUT);

describe('run() scenario: backend-only Change', () => {
  it(
    'backend-only scenario resolves to UNSUPPORTED without starting a Subject',
    async () => {
      const env = envWithoutJevKeys();
      const stderr: string[] = [];

      const result = await run({
        cwd,
        env,
        gateway: UNSUPPORTED_ASSESSOR,
        cliOptions: { claim: [UNSUPPORTED_CLAIM] },
        contextProviders: UNSUPPORTED_PROVIDERS,
        now: () => NOW,
        stderr: { write: (t: string) => stderr.push(t) },
      });

      expect(stderr.join('')).toBe('');
      expect(result.error).toBeUndefined();
      expect(result.outcome).toBe('UNSUPPORTED');
      expect(result.outcome).not.toBe('SKIPPED');
      expect(result.reason).toBe('surface-unsupported');
      expect(result.surface).toBe('backend_internal');
      // No capability was selected: the run ended before the runtime.
      expect(result.capability).toBeUndefined();
      // Default output.fail-on is ['error'], so UNSUPPORTED does not fail the process.
      expect(result.exitCode).toBe(0);
      expect(exitCodeFor(result, ['unsupported'])).toBe(2);

      const runDir = join(cwd, '.ce', 'runs', RUN_ID);
      expect(existsSync(runDir)).toBe(true);
      const parsed = RunRecordSchema.safeParse(JSON.parse(await readFile(join(runDir, 'run.json'), 'utf8')));
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.outcome).toBe('UNSUPPORTED');
        expect(parsed.data.outcomeReason).toBe('surface-unsupported');
      }

      const files = await readdir(runDir, { recursive: true });
      expect(files.filter((f) => /(^|\/)report\.html$/.test(f))).toEqual(['report.html']);
      expect(files.filter((f) => /\.(png|jpe?g)$/i.test(f))).toEqual([]);

      const html = await readFile(join(runDir, 'report.html'), 'utf8');
      expect(html).toContain('Evidence was required, but the available capabilities were insufficient.');
    },
    TIMEOUT,
  );
});
