// Downscaling the final image in real Chromium (issue #64).
// A full-page screenshot taller than the Jev image limit goes through `resizePngInBrowser` and
// comes back as a decodable PNG whose longest side is JEV_IMAGE_MAX_SIDE, with the masked field
// still magenta. No Jev call, no API key.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JEV_IMAGE_MAX_SIDE, pngDimensions } from '../jev/limits.js';
import { measureFullPageClip } from './capture.js';
import { launchChromiumForTest, type TestBrowser } from './chromium.testsupport.js';
import type { PlaywrightPage } from './playwright-types.js';
import { resizePngInBrowser } from './resize.js';

const VIEWPORT = { width: 1280, height: 800 };
const PAGE_HEIGHT = 1967;
const MASK_TOP = 1800;

let browser: TestBrowser;

beforeAll(async () => {
  browser = await launchChromiumForTest();
}, 120000);

afterAll(async () => {
  await browser?.close();
});

const openBlank = async (): Promise<PlaywrightPage> =>
  (await browser.newPage({ viewport: VIEWPORT })) as unknown as PlaywrightPage;

/** RGBA of one pixel of a PNG, decoded by the browser itself. */
async function pixelAt(png: Uint8Array, x: number, y: number): Promise<number[]> {
  const page = await openBlank();
  try {
    const script = String.raw`(async () => {
  const img = new Image();
  img.src = ${JSON.stringify(`data:image/png;base64,${Buffer.from(png).toString('base64')}`)};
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

/** A real full-page screenshot, 1280×1967, with a masked field near the bottom. */
async function tallScreenshot(): Promise<Uint8Array> {
  const page = (await browser.newPage({ viewport: VIEWPORT })) as unknown as PlaywrightPage & {
    setContent(html: string): Promise<void>;
  };
  try {
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0}</style></head><body>
  <main style="height:${MASK_TOP}px">Top</main>
  <input id="secret" value="hunter2" style="display:block;box-sizing:border-box;margin:0;border:0;width:400px;height:120px">
  <footer style="height:${PAGE_HEIGHT - MASK_TOP - 120}px">Footer</footer>
</body></html>`);
    const clip = await measureFullPageClip(page, 10_000);
    return await page.screenshot({
      fullPage: true,
      ...(clip ? { clip } : {}),
      mask: [page.locator('#secret')],
    });
  } finally {
    await page.close();
  }
}

describe('resizePngInBrowser in Chromium', () => {
  it('downscales a 1280x1967 screenshot to the Jev limit and keeps the mask', async () => {
    const full = await tallScreenshot();
    expect(pngDimensions(full)).toEqual({ width: 1280, height: PAGE_HEIGHT });

    const out = await resizePngInBrowser(openBlank, full, JEV_IMAGE_MAX_SIDE, 30_000);
    expect(out).toBeDefined();
    expect(pngDimensions(out!)).toEqual({ width: 1000, height: JEV_IMAGE_MAX_SIDE });

    // Centre of the masked field, scaled by the same factor.
    const scale = JEV_IMAGE_MAX_SIDE / PAGE_HEIGHT;
    const [r, g, b] = await pixelAt(out!, 200 * scale, (MASK_TOP + 60) * scale);
    expect(r).toBeGreaterThan(240);
    expect(g).toBeLessThan(15);
    expect(b).toBeGreaterThan(240);
  }, 60000);
});
