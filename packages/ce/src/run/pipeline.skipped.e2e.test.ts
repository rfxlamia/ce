// End-to-end scenario "checks adequate" -> SKIPPED through run(). No Subject is started and no
// browser is launched: no ce.yml target, a temporary cwd, literal context providers and a scripted
// gateway. No Jev call, no API key. Fixtures live in scenarios.testsupport.ts.

import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunRecordSchema } from '../evidence/schema.js';
import { DemoAppCleanup, makeTempDir } from '../runtime/demo-app.testsupport.js';
import { run } from './pipeline.js';
import {
  FALLBACK_NOUL,
  NOW,
  RUN_ID,
  SKIPPED_ASSESSOR,
  SKIPPED_CLAIM,
  SKIPPED_PROVIDERS,
  TIMEOUT,
  envWithoutJevKeys,
} from './scenarios.testsupport.js';

const cleanup = new DemoAppCleanup();
let cwd = '';

beforeAll(async () => {
  cwd = cleanup.addDir(await makeTempDir('ce-run-skipped-e2e-cwd-'));
}, TIMEOUT);

afterAll(async () => {
  await cleanup.run();
}, TIMEOUT);

describe('run() scenario: existing Checks adequate', () => {
  it(
    'checks-adequate scenario resolves to SKIPPED without starting a Subject',
    async () => {
      const env = envWithoutJevKeys();
      const stderr: string[] = [];

      const result = await run({
        cwd,
        env,
        gateway: SKIPPED_ASSESSOR,
        cliOptions: { claim: [SKIPPED_CLAIM] },
        contextProviders: SKIPPED_PROVIDERS,
        now: () => NOW,
        stderr: { write: (t: string) => stderr.push(t) },
      });

      expect(stderr.join('')).toBe('');
      expect(result.error).toBeUndefined();
      expect(result.outcome).toBe('SKIPPED');
      expect(result.outcome).not.toBe('UNSUPPORTED');
      expect(result.exitCode).toBe(0);

      const runDir = join(cwd, '.ce', 'runs', RUN_ID);
      expect(existsSync(runDir)).toBe(true);
      const parsed = RunRecordSchema.safeParse(JSON.parse(await readFile(join(runDir, 'run.json'), 'utf8')));
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.outcome).toBe('SKIPPED');
        expect(parsed.data.outcomeReason).toBe('not-required');
      }

      const files = await readdir(runDir, { recursive: true });
      expect(files.filter((f) => /(^|\/)report\.html$/.test(f))).toEqual(['report.html']);
      expect(files.filter((f) => /\.(png|jpe?g)$/i.test(f))).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('scripted gateway fallback', () => {
  it('answers an unscripted question name with the low-probability noul, no throw, no network', async () => {
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (async () => {
      fetched += 1;
      throw new Error('network call is not allowed');
    }) as typeof fetch;
    try {
      const request = {
        questions: { unscripted_question: {}, checks_adequate: {} },
      } as unknown as Parameters<typeof SKIPPED_ASSESSOR.ask>[0];
      const response = await SKIPPED_ASSESSOR.ask(request);
      expect(response.answers['unscripted_question']).toEqual({ type: 'noul', noul: FALLBACK_NOUL });
      expect(FALLBACK_NOUL).toBeLessThanOrEqual(0.05);
      expect(response.answers['checks_adequate']).toEqual({ type: 'noul', noul: 0.95 });
      expect(fetched).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
