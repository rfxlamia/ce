// Guards the test layout that vitest.config.ts relies on: every test that
// launches a real browser or spawns the Demo_App must be named
// `*.integration.test.ts` / `*.e2e.test.ts`, so it lands in the serial
// `integration` project instead of the parallel `unit` project.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);

// Mirrors INTEGRATION_GLOB in vitest.config.ts; keep the two in sync.
const INTEGRATION_FILE = /\.(integration|e2e)\.test\.ts$/;

// Signals that a test file drives a real browser or a vite build/preview.
const HEAVY_MARKERS =
  /chromium\.testsupport|demo-app\.testsupport|from ['"]playwright|chromium\.launch|vite preview|bin\/vite/;

describe('test layout', () => {
  it('names every browser or Demo_App test *.integration.test.ts or *.e2e.test.ts', () => {
    const offenders = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((rel) => rel.endsWith('.test.ts') && !INTEGRATION_FILE.test(rel))
      .map((rel) => join(SRC, rel))
      .filter((file) => file !== SELF && HEAVY_MARKERS.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(SRC.length + 1));
    expect(offenders, 'rename these to *.integration.test.ts (see vitest.config.ts)').toEqual([]);
  });
});
