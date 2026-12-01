// Order independence of the three run() scenarios (Skipped, Evidenced, Unsupported): each yields
// its expected outcome in two fixed orders (adjacent swap). Each scenario runs in its own temp
// cwd with a fixed `now` and the Jev env keys removed. The Evidenced scenario uses the recordings
// of task 11.1 and a real `vite preview` Subject. No Jev call, no API key.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeJevGateway, type Recording } from '../jev/fake.js';
import type { JevGateway } from '../jev/gateway.js';
import {
  buildDemoApp,
  DemoAppCleanup,
  makeTempDir,
  pickFreePort,
  vitePreviewCommand,
} from '../runtime/demo-app.testsupport.js';
import { GatewayTestSupport } from '../runtime/gateway.testsupport.js';
import { run } from './pipeline.js';
import {
  EVIDENCED_ASSESSOR,
  EVIDENCED_CLAIM,
  EVIDENCED_PROVIDERS,
  EVIDENCED_RECORDINGS_PATH,
  NOW,
  SKIPPED_ASSESSOR,
  SKIPPED_CLAIM,
  SKIPPED_PROVIDERS,
  TIMEOUT,
  UNSUPPORTED_ASSESSOR,
  UNSUPPORTED_CLAIM,
  UNSUPPORTED_PROVIDERS,
  envWithoutJevKeys,
  type Providers,
} from './scenarios.testsupport.js';

type Scenario = 'SKIPPED' | 'EVIDENCED' | 'UNSUPPORTED';

const ORDERS: Scenario[][] = [
  ['SKIPPED', 'EVIDENCED', 'UNSUPPORTED'],
  ['EVIDENCED', 'SKIPPED', 'UNSUPPORTED'],
];

const cleanup = new DemoAppCleanup();
let buildDir = '';

beforeAll(async () => {
  buildDir = cleanup.addDir(await makeTempDir('ce-order-e2e-build-'));
  await buildDemoApp(buildDir);
}, TIMEOUT);

afterAll(async () => {
  await cleanup.run();
}, TIMEOUT);

async function runScenario(scenario: Scenario): Promise<string> {
  const cwd = cleanup.addDir(await makeTempDir(`ce-order-e2e-${scenario.toLowerCase()}-`));
  let gateway: JevGateway;
  let claim: string;
  let contextProviders: Providers;
  if (scenario === 'SKIPPED') {
    gateway = SKIPPED_ASSESSOR;
    claim = SKIPPED_CLAIM;
    contextProviders = SKIPPED_PROVIDERS;
  } else if (scenario === 'UNSUPPORTED') {
    gateway = UNSUPPORTED_ASSESSOR;
    claim = UNSUPPORTED_CLAIM;
    contextProviders = UNSUPPORTED_PROVIDERS;
  } else {
    const text = new FakeJevGateway(JSON.parse(await readFile(EVIDENCED_RECORDINGS_PATH, 'utf8')) as Recording[]);
    gateway = new GatewayTestSupport({
      inner: {
        ask: (request, options) =>
          'next_action' in request.questions ? text.ask(request, options) : EVIDENCED_ASSESSOR.ask(request),
      },
      finalImage: { stateReached: 0.93 },
    });
    claim = EVIDENCED_CLAIM;
    contextProviders = EVIDENCED_PROVIDERS;
    const port = await pickFreePort();
    const start = JSON.stringify(vitePreviewCommand(buildDir, port));
    await writeFile(
      join(cwd, 'ce.yml'),
      ['target:', `  url: http://localhost:${port}/`, `  start: ${start}`, '  ready:', '    timeout: 60s', ''].join('\n'),
    );
  }
  const stderr: string[] = [];
  const result = await run({
    cwd,
    env: envWithoutJevKeys(),
    gateway,
    cliOptions: { claim: [claim] },
    contextProviders,
    now: () => NOW,
    stderr: { write: (t: string) => stderr.push(t) },
  });
  expect(stderr.join('')).toBe('');
  expect(result.error).toBeUndefined();
  return result.outcome;
}

describe('run() scenario order independence', () => {
  for (const order of ORDERS) {
    it(
      `each scenario keeps its outcome in order ${order.join(' -> ')}`,
      async () => {
        for (const scenario of order) {
          expect(await runScenario(scenario)).toBe(scenario);
        }
      },
      TIMEOUT * 2,
    );
  }
});
