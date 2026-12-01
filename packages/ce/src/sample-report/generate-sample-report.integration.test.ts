import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DEMO_APP_DIR,
  DemoAppCleanup,
  VITE_BIN,
  buildDemoApp,
  makeTempDir,
} from '../runtime/demo-app.testsupport.js';
import { BANNER_HTML, detectBase, generateSampleReport } from './generate-sample-report.js';

const cleanup = new DemoAppCleanup();
afterAll(() => cleanup.run());

function buildDemoAppWithBase(outDir: string, base: string): Promise<void> {
  return new Promise((resolveBuild, reject) => {
    const child = spawn(
      process.execPath,
      [VITE_BIN, 'build', '--base', base, '--outDir', outDir, '--emptyOutDir'],
      { cwd: DEMO_APP_DIR, stdio: ['ignore', 'pipe', 'pipe'], env: process.env },
    );
    let output = '';
    child.stdout?.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr?.on('data', (d: Buffer) => (output += d.toString()));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolveBuild() : reject(new Error(`vite build failed (${code}):\n${output}`)),
    );
  });
}

/** Remove text content that may legitimately hold URLs; keep resource-loading references. */
function resourceUrls(html: string): string[] {
  const urls: string[] = [];
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']*)["']/gi)) urls.push(m[1] ?? '');
  for (const m of html.matchAll(/url\(\s*["']?([^)"']*)["']?\s*\)/gi)) urls.push(m[1] ?? '');
  for (const m of html.matchAll(/@import\s+["']([^"']*)["']/gi)) urls.push(m[1] ?? '');
  return urls.filter((u) => /^(?:https?:)?\/\//i.test(u.trim()));
}

describe('generateSampleReport (integration)', () => {
  it('writes index.html with banner, ../demo/ link, EVIDENCED and no remote resources', async () => {
    const dist = cleanup.addDir(await makeTempDir('ce-sample-dist-'));
    const outDir = cleanup.addDir(await makeTempDir('ce-sample-out-'));
    await buildDemoApp(dist);

    await generateSampleReport({ demoDistDir: dist, outDir });

    const html = await readFile(join(outDir, 'index.html'), 'utf8');
    expect(html).toContain('pre-generated sample report');
    expect(html).toContain(BANNER_HTML);
    expect(html).toContain('href="../demo/"');
    expect(html).toContain('EVIDENCED');
    expect(resourceUrls(html)).toEqual([]);
    const imgs = [...html.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']*)["']/gi)]
      .map((m) => m[1] ?? '')
      .filter((u) => !u.startsWith('data:'));
    expect(imgs.length).toBeGreaterThan(0);
    for (const src of imgs) {
      expect(src).not.toMatch(/^(?:[a-z][a-z0-9+.-]*:|\/)/i);
      expect(existsSync(join(outDir, src)), `missing ${src}`).toBe(true);
    }
  }, 240_000);

  it('detects base /ce/demo/ from a real build at that base', async () => {
    const dist = cleanup.addDir(await makeTempDir('ce-sample-dist-base-'));
    await buildDemoAppWithBase(dist, '/ce/demo/');
    expect(detectBase(await readFile(join(dist, 'index.html'), 'utf8'))).toBe('/ce/demo/');
  }, 120_000);

  it('generates an EVIDENCED report from a dist built at base /ce/demo/', async () => {
    const dist = cleanup.addDir(await makeTempDir('ce-sample-dist-base-run-'));
    const outDir = cleanup.addDir(await makeTempDir('ce-sample-out-base-'));
    await buildDemoAppWithBase(dist, '/ce/demo/');
    await generateSampleReport({ demoDistDir: dist, outDir });
  }, 240_000);

  it('rejects and writes no output when the run cannot be EVIDENCED', async () => {
    const missingDist = join(await makeTempDir('ce-sample-missing-'), 'no-dist');
    cleanup.addDir(join(missingDist, '..'));
    const outDir = join(cleanup.addDir(await makeTempDir('ce-sample-out-fail-')), 'out');

    await expect(generateSampleReport({ demoDistDir: missingDist, outDir })).rejects.toThrow();

    expect(existsSync(join(outDir, 'index.html'))).toBe(false);
    expect(existsSync(outDir)).toBe(false);
  }, 60_000);
});
