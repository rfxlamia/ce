import { configDefaults, defineConfig } from 'vitest/config';

// Tests run against `src`. `tsc` also emits compiled tests into `dist`, which
// must not be collected (fixtures and sources are resolved relative to `src`).
const EXCLUDE = [...configDefaults.exclude, 'dist/**'];

// Convention: any test that launches a real browser or spawns the demo-app
// (vite build / vite preview) MUST be named `*.integration.test.ts` (or
// `*.e2e.test.ts`). Those files are memory-heavy (headless Chromium plus a
// preview server each), so they run one at a time after the unit project.
// `src/test-layout.test.ts` enforces this naming rule.
const INTEGRATION_GLOB = 'src/**/*.{integration,e2e}.test.ts';

export default defineConfig({
  test: {
    exclude: EXCLUDE,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          exclude: [...EXCLUDE, INTEGRATION_GLOB],
          // Leave headroom on the machine instead of saturating every core.
          maxWorkers: '50%',
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: [INTEGRATION_GLOB],
          exclude: EXCLUDE,
          // One file at a time: at most one Chromium and one preview server.
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
