/**
 * Sample_Report generator for the public site.
 *
 * Usage: generate-sample-report <demoDistDir> <outDir>
 *
 * Runs run() on the prebuilt demo-app with the Evidenced scenario fixtures (fixed claim, scripted
 * assessor, literal context providers, fixed clock, recorded runtime answers). The gateway is
 * injected, so OPENROUTER_API_KEY and TYPESAFE_API_KEY are never read. Writes only
 * <outDir>/index.html (the report plus a fixed banner). Writes nothing when the run fails.
 *
 * Serving: the Pages build uses Vite base /ce/demo/, so asset URLs in the dist are absolute under
 * that prefix, while the recordings were captured with the page at `/` (state hashes include the
 * page URL). The script reads the base back from the dist's index.html and builds a temp serve
 * root holding the dist at `/` and a second copy at the base subpath, then runs `vite preview`
 * on that root with base `/`. The target URL stays `/` and `/ce/demo/assets/...` still resolves.
 * A dist built with base `/` (the default) needs no second copy.
 */
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FakeJevGateway, type Recording } from '../jev/fake.js';
import { GatewayTestSupport } from '../runtime/gateway.testsupport.js';
import { pickFreePort, vitePreviewCommand } from '../runtime/demo-app.testsupport.js';
import { run } from '../run/pipeline.js';
import {
  EVIDENCED_ASSESSOR,
  EVIDENCED_CLAIM,
  EVIDENCED_PROVIDERS,
  EVIDENCED_RECORDINGS_PATH,
  NOW,
  RUN_ID,
  envWithoutJevKeys,
} from '../run/scenarios.testsupport.js';

export interface GenerateSampleReportOptions {
  /** Prebuilt demo-app directory (output of `vite build`). */
  demoDistDir: string;
  /** Directory that receives `index.html`. */
  outDir: string;
}

export const BANNER_HTML =
  '<div style="padding:12px 16px;background:#fff8e1;border-bottom:1px solid #e0c97a;' +
  'font:14px/1.4 system-ui,sans-serif;color:#3b3200">' +
  'This is a pre-generated sample report built from recorded classifier answers. ' +
  'It is not a live Jev run. ' +
  '<a href="../demo/">Open the demo app</a>.</div>';

/** Base path of the dist, read from the first `assets/` URL in index.html. Defaults to `/`. */
export function detectBase(indexHtml: string): string {
  const match = /(?:src|href)=["']([^"']*?)assets\//.exec(indexHtml);
  const prefix = match?.[1] ?? '/';
  return prefix.startsWith('/') ? prefix : '/';
}

/** Insert the banner right after the opening <body ...> tag. Throws when there is none. */
export function insertBanner(html: string): string {
  const match = /<body\b[^>]*>/i.exec(html);
  if (match === null) throw new Error('report.html has no <body> tag');
  const end = match.index + match[0].length;
  return `${html.slice(0, end)}\n${BANNER_HTML}${html.slice(end)}`;
}

export async function generateSampleReport(options: GenerateSampleReportOptions): Promise<void> {
  const demoDistDir = resolve(options.demoDistDir);
  const outDir = resolve(options.outDir);
  const tempDir = await mkdtemp(join(tmpdir(), 'ce-sample-report-'));
  try {
    const base = detectBase(await readFile(join(demoDistDir, 'index.html'), 'utf8'));
    const serveRoot = join(tempDir, 'serve');
    await cp(demoDistDir, serveRoot, { recursive: true });
    if (base !== '/') await cp(demoDistDir, join(serveRoot, base), { recursive: true });
    const port = await pickFreePort();
    const start = vitePreviewCommand(serveRoot, port);
    await writeFile(
      join(tempDir, 'ce.yml'),
      [
        'target:',
        `  url: http://localhost:${port}/`,
        `  start: ${JSON.stringify(start)}`,
        '  ready:',
        '    timeout: 60s',
        '',
      ].join('\n'),
    );

    const recordings = JSON.parse(await readFile(EVIDENCED_RECORDINGS_PATH, 'utf8')) as Recording[];
    const text = new FakeJevGateway(recordings);
    const gateway = new GatewayTestSupport({
      inner: {
        ask: (request, askOptions) =>
          'next_action' in request.questions ? text.ask(request, askOptions) : EVIDENCED_ASSESSOR.ask(request),
      },
      finalImage: { stateReached: 0.93 },
    });

    const stderr: string[] = [];
    const result = await run({
      cwd: tempDir,
      env: envWithoutJevKeys(),
      gateway,
      cliOptions: { claim: [EVIDENCED_CLAIM] },
      contextProviders: EVIDENCED_PROVIDERS,
      now: () => NOW,
      stderr: { write: (t: string) => stderr.push(t) },
    });
    if (result.outcome !== 'EVIDENCED') {
      throw new Error(
        `sample report run resolved to ${String(result.outcome)}, expected EVIDENCED. ${stderr.join('').trim()}`,
      );
    }

    const runDir = join(tempDir, '.ce', 'runs', RUN_ID);
    const banner = insertBanner(await readFile(join(runDir, 'report.html'), 'utf8'));
    await mkdir(outDir, { recursive: true });
    // report.html references screenshots by relative path; ship them next to index.html.
    for (const name of await readdir(runDir)) {
      if (name.toLowerCase().endsWith('.png')) await cp(join(runDir, name), join(outDir, name));
    }
    await writeFile(join(outDir, 'index.html'), banner);
  } finally {
    // run() owns the preview server and stops it before returning; only the temp dir is left.
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function main(argv: string[]): Promise<number> {
  const [demoDistDir, outDir, ...rest] = argv;
  if (demoDistDir === undefined || outDir === undefined || rest.length > 0) {
    process.stderr.write('Usage: generate-sample-report <demoDistDir> <outDir>\n');
    return 2;
  }
  try {
    await generateSampleReport({ demoDistDir, outDir });
    return 0;
  } catch (error) {
    process.stderr.write(`generate-sample-report failed: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
