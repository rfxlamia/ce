/**
 * Captures the Source_Screenshots S1 and S2 from a built `examples/demo-app`, offline.
 * Same capture functions as production (`measureFullPageClip`, `takeScreenshot`), viewport
 * 1280x1967, device scale factor 1, animations disabled, no masks.
 *
 * Build the demo app first, outside the repository:
 *   npx vite build --outDir <dist> --emptyOutDir      (run in examples/demo-app)
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { FINAL_SCREENSHOT_MAX_HEIGHT } from '../../packages/ce/src/runtime/constants.js';
import { measureFullPageClip, takeScreenshot } from '../../packages/ce/src/runtime/capture.js';
import type { PlaywrightPage } from '../../packages/ce/src/runtime/playwright-types.js';
import { inspectImage, sha256Hex } from './inspect.js';

export const CAPTURE_VIEWPORT = { width: 1280, height: 1967 } as const;

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

export interface CaptureResult {
  id: 'S1' | 'S2';
  path: string;
  sha256: string;
  width: number;
  height: number;
  colorType: number | null;
}

interface BrowserLike {
  newContext(options: { viewport: { width: number; height: number }; deviceScaleFactor: number }): Promise<{
    newPage(): Promise<unknown>;
    close(): Promise<void>;
  }>;
  close(): Promise<void>;
}

export async function capture(distDir: string, outDir: string): Promise<CaptureResult[]> {
  if (!existsSync(join(distDir, 'index.html'))) throw new Error(`no built demo app at ${distDir}`);
  mkdirSync(outDir, { recursive: true });
  const server = createServer((req, res) => {
    const p = (req.url ?? '/').split('?')[0] ?? '/';
    const file = join(distDir, p === '/' ? 'index.html' : p);
    if (!file.startsWith(distDir) || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}/`;
  const specifier = 'playwright';
  const { chromium } = (await import(specifier)) as { chromium: { launch(o: { headless: boolean }): Promise<BrowserLike> } };
  const browser = await chromium.launch({ headless: true });
  const results: CaptureResult[] = [];
  try {
    for (const [id, button] of [['S1', 'Choose theme'], ['S2', 'Choose language']] as const) {
      const context = await browser.newContext({ viewport: CAPTURE_VIEWPORT, deviceScaleFactor: 1 });
      const raw = (await context.newPage()) as {
        goto(url: string): Promise<unknown>;
        getByRole(role: string, o: { name: string }): { click(): Promise<void> };
      };
      await raw.goto(base);
      await raw.getByRole('button', { name: 'Open settings' }).click();
      await raw.getByRole('button', { name: button }).click();
      const page = raw as unknown as PlaywrightPage;
      const clip = await measureFullPageClip(page, FINAL_SCREENSHOT_MAX_HEIGHT);
      const path = join(outDir, `${id}.png`);
      await takeScreenshot({ page, path, masks: [], ...(clip === undefined ? {} : { clip }) });
      await context.close();
      const bytes = new Uint8Array(readFileSync(path));
      const info = inspectImage(bytes);
      results.push({
        id,
        path,
        sha256: sha256Hex(bytes),
        width: info.format === 'png' ? info.width : 0,
        height: info.format === 'png' ? info.height : 0,
        colorType: info.format === 'png' ? info.colorType : null,
      });
    }
  } finally {
    await browser.close();
    server.close();
  }
  return results;
}
