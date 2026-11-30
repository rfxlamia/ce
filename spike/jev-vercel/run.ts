import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLatency, type LatencyCheckResult } from './checks/latency.js';
import { checkMixedState, type ImageCheckReport } from './checks/mixed-state.js';
import { checkModels, type ModelsCheckResult } from './checks/models.js';
import { checkPrimitives, type PrimitiveCheckResult } from './checks/primitives.js';
import { buildClient, VERCEL_BASE_URL_WITHOUT_SUFFIX, VERCEL_BASE_URL_WITH_SUFFIX } from './lib/client.js';
import { loadEnv } from './lib/env.js';
import { DEFAULT_FINDINGS_PATH, renderFindingsDraft } from './lib/findings.js';
import { newDatedOutputDir, writeSample, writeTextChecked } from './lib/samples.js';
import { sanitize } from './lib/sanitize.js';

/**
 * Single entry point for the spike. Run from the repository root:
 *   npm --prefix spike/jev-vercel run spike
 * Makes live requests with AI_GATEWAY_API_KEY. Not wired into any root script.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..');
const SAMPLES_BASE = join(HERE, 'samples');
const FINDINGS_PATH = join(REPO_ROOT, DEFAULT_FINDINGS_PATH);

function sdkVersion(): string {
  try {
    const pkg = join(HERE, 'node_modules', '@typesafe-ai', 'sdk', 'package.json');
    return (JSON.parse(readFileSync(pkg, 'utf8')) as { version?: string }).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Sanitized, bounded cause for a check that threw. */
const why = (e: unknown): string => sanitize(e instanceof Error ? e.message : String(e)).slice(0, 300);

async function guarded<T>(
  name: 'models' | 'primitives' | 'latency' | 'mixedState',
  reasons: Record<string, string>,
  fn: () => Promise<T>,
): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    reasons[name] = `the ${name} check threw: ${why(e)}`;
    return null;
  }
}

async function main(): Promise<void> {
  // Env first. Exits before any request when AI_GATEWAY_API_KEY is missing.
  loadEnv();
  const runDate = new Date().toISOString();
  const reasons: Record<string, string> = {};

  const models: ModelsCheckResult | null = await guarded('models', reasons, () => checkModels());

  const primary = buildClient({ baseURL: VERCEL_BASE_URL_WITH_SUFFIX });
  const alternate = buildClient({ baseURL: VERCEL_BASE_URL_WITHOUT_SUFFIX });
  const primitives: PrimitiveCheckResult | null = await guarded('primitives', reasons, () =>
    checkPrimitives(primary, { alternate }),
  );

  const latency: LatencyCheckResult | null = await guarded('latency', reasons, () => checkLatency(primary.client));

  const mixedState: ImageCheckReport | null = await guarded('mixedState', reasons, () => checkMixedState());

  // Writes below call assertNoSecret first. A leak throws out of main and exits non-zero.
  const dir = newDatedOutputDir(SAMPLES_BASE);
  if (models) writeSample(dir, 'models', models);
  if (primitives) {
    writeSample(dir, 'primitives', primitives);
  }
  if (latency) writeSample(dir, 'latency', latency);
  if (mixedState) writeSample(dir, 'mixed-state', mixedState);
  writeSample(dir, 'run', { runDate, sdkVersion: sdkVersion(), nodeVersion: process.version, notRunReasons: reasons });

  const samplesDir = relative(REPO_ROOT, dir);
  writeTextChecked(
    FINDINGS_PATH,
    renderFindingsDraft({
      models,
      primitives,
      latency,
      mixedState,
      notRunReasons: reasons,
      runDate,
      sdkVersion: sdkVersion(),
      nodeVersion: process.version,
      samplesDir,
    }),
  );
  console.log(`Samples: ${samplesDir}`);
  console.log(`Findings draft: ${relative(REPO_ROOT, FINDINGS_PATH)} (conclusion left for the maintainer)`);
}

main().catch((e) => {
  // Error text can only name a variable (assertNoSecret) or carry sanitized text.
  console.error(`Spike failed: ${why(e)}`);
  process.exit(1);
});
