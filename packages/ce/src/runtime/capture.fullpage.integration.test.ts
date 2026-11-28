// Full-page final screenshot against real Chromium (issue #64).
// Guards the Playwright behaviour the final capture relies on: `fullPage` + `clip` extends past
// the viewport, and the clip caps the height. No Jev call, no API key.

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measureFullPageClip, takeScreenshot } from './capture.js';
import { launchChromiumForTest, type TestBrowser } from './chromium.testsupport.js';
import { FINAL_SCREENSHOT_MAX_HEIGHT } from './constants.js';
import type { PlaywrightLocator, PlaywrightPage } from './playwright-types.js';

interface TestPage {
  setContent(html: string): Promise<void>;
  locator(selector: string): PlaywrightLocator & {
    boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
  };
  evaluate<R>(fn: () => R): Promise<R>;
  close(): Promise<void>;
}

/** RGBA of one pixel of a PNG, decoded by the browser itself. */
async function pixelAt(png: Buffer, x: number, y: number): Promise<number[]> {
  const page = (await browser.newPage({ viewport: VIEWPORT })) as TestPage;
  try {
    // Plain-string page script (no DOM lib in this package's tsconfig).
    const script = String.raw`(async () => {
  const img = new Image();
  img.src = ${JSON.stringify(`data:image/png;base64,${png.toString('base64')}`)};
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return Array.from(ctx.getImageData(${Math.round(x)}, ${Math.round(y)}, 1, 1).data);
})()`;
    return await page.evaluate(script as unknown as () => number[]);
  } finally {
    await page.close();
  }
}

const VIEWPORT = { width: 1280, height: 800 };

const tallPage = (height: number): string =>
  `<!doctype html><html><head><style>html,body{margin:0}</style></head><body>
  <main style="height:${height - 40}px">Top</main>
  <footer style="height:40px"><input id="secret" value="hunter2"><a href="./x/">Footer link</a></footer>
</body></html>`;

/** Width and height from the PNG IHDR chunk. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

let browser: TestBrowser;
let dir: string;

beforeAll(async () => {
  browser = await launchChromiumForTest();
  dir = await mkdtemp(path.join(os.tmpdir(), 'ce-fullpage-'));
}, 120000);

afterAll(async () => {
  await browser?.close();
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
});

interface Shot {
  width: number;
  height: number;
  bytes: number;
  /** RGBA at the centre of the filled field in the footer, or undefined when it is outside the image. */
  secretPixel: number[] | undefined;
}

async function capture(height: number, name: string): Promise<Shot> {
  const page = (await browser.newPage({ viewport: VIEWPORT })) as TestPage;
  try {
    await page.setContent(tallPage(height));
    const pw = page as unknown as PlaywrightPage;
    const clip = await measureFullPageClip(pw, FINAL_SCREENSHOT_MAX_HEIGHT);
    expect(clip).toBeDefined();
    const file = path.join(dir, name);
    await takeScreenshot({ page: pw, path: file, masks: [page.locator('#secret')], ...(clip ? { clip } : {}) });
    const png = await readFile(file);
    const size = pngSize(png);
    const box = await page.locator('#secret').boundingBox();
    const cx = box === null ? -1 : box.x + box.width / 2;
    const cy = box === null ? -1 : box.y + box.height / 2;
    const inside = cx >= 0 && cy >= 0 && cx < size.width && cy < size.height;
    const secretPixel = inside ? await pixelAt(png, cx, cy) : undefined;
    return { ...size, bytes: png.length, secretPixel };
  } finally {
    await page.close();
  }
}

describe('full-page final screenshot', () => {
  it('captures a page taller than the viewport down to its bottom', async () => {
    const shot = await capture(3000, 'tall.png');
    expect(shot.width).toBe(VIEWPORT.width);
    expect(shot.height).toBe(3000);
  });

  it('masks a filled field below the fold in the full-page image (Requirement 6.7)', async () => {
    const shot = await capture(3000, 'masked.png');
    // Playwright's default mask colour is #FF00FF.
    expect(shot.secretPixel).toEqual([255, 0, 255, 255]);
  });

  it('caps a very tall page at FINAL_SCREENSHOT_MAX_HEIGHT', async () => {
    const shot = await capture(FINAL_SCREENSHOT_MAX_HEIGHT + 3000, 'capped.png');
    expect(shot.width).toBe(VIEWPORT.width);
    expect(shot.height).toBe(FINAL_SCREENSHOT_MAX_HEIGHT);
  });

  it('keeps the viewport height for a page shorter than the viewport', async () => {
    const shot = await capture(400, 'short.png');
    expect(shot.width).toBe(VIEWPORT.width);
    expect(shot.height).toBeGreaterThanOrEqual(400);
    expect(shot.height).toBeLessThanOrEqual(VIEWPORT.height);
  });
});
