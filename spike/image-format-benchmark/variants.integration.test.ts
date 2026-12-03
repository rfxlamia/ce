// Real Chromium, offline. No Jev call, no API key.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlaywrightPage } from '../../packages/ce/src/runtime/playwright-types.js';
import { fitWithin } from '../../packages/ce/src/runtime/resize.js';
import { launchChromiumForTest, type TestBrowser } from '../../packages/ce/src/runtime/chromium.testsupport.js';
import { decodePng, inspectImage } from './inspect.js';
import { encodePng, makeControlVariants, makeTallVariants, rgbOf, verifyControlVariants, verifyTallVariants } from './variants.js';

let browser: TestBrowser;
beforeAll(async () => { browser = await launchChromiumForTest(); }, 120_000);
afterAll(async () => { await browser?.close(); });

const open = async (): Promise<PlaywrightPage> => (await browser.newPage()) as unknown as PlaywrightPage;

/** An opaque RGB PNG with a colour gradient and a hard-edged block, so a colour shift would show. */
function gradient(width: number, height: number): Uint8Array {
  const px = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const block = x > width / 4 && x < width / 2 && y > height / 4 && y < height / 2;
      px[i] = block ? 240 : (x * 255) / width;
      px[i + 1] = block ? 20 : (y * 255) / height;
      px[i + 2] = block ? 20 : ((x + y) * 255) / (width + height);
    }
  }
  return encodePng({ width, height, channels: 3, pixels: px });
}

describe('tall variants in Chromium', () => {
  it('produces A (RGBA), A_prime (RGBA), B (RGB) and C (JPEG) with equal dimensions and equal RGB values', async () => {
    const source = gradient(1280, 1700);
    expect(inspectImage(source)).toMatchObject({ format: 'png', colorType: 2 });
    const v = await makeTallVariants(source, open, { jpegQuality: 0.92 });
    expect(verifyTallVariants(source, v)).toEqual([]);

    const target = fitWithin({ width: 1280, height: 1700 }, 1536);
    const a = inspectImage(v.A), ap = inspectImage(v.A_prime), b = inspectImage(v.B), c = inspectImage(v.C);
    expect(a).toMatchObject({ format: 'png', colorType: 6, ...target });
    expect(ap).toMatchObject({ format: 'png', colorType: 6, ...target, chunks: ['IHDR', 'IDAT', 'IEND'] });
    expect(b).toMatchObject({ format: 'png', colorType: 2, ...target, chunks: ['IHDR', 'IDAT', 'IEND'] });
    expect(c).toMatchObject({ format: 'jpeg', ...target, components: 3, hasSoi: true, hasEoi: true });
    expect(v.jpegDataUrlPrefix).toBe('data:image/jpeg;base64');
    if (a.format === 'png' && ap.format === 'png') {
      expect(a.alpha).toEqual({ min: 255, max: 255, below255: 0 });
      expect(ap.alpha).toEqual({ min: 255, max: 255, below255: 0 });
    }
    expect(Buffer.from(rgbOf(decodePng(v.A))).equals(Buffer.from(rgbOf(decodePng(v.B))))).toBe(true);
    expect(Math.max(target.width, target.height)).toBeLessThanOrEqual(1536);
  }, 120_000);

  it('repeats exactly: A_prime and B are byte-identical across runs', async () => {
    const source = gradient(1280, 1600);
    const first = await makeTallVariants(source, open);
    const second = await makeTallVariants(source, open);
    expect(Buffer.from(first.A).equals(Buffer.from(second.A))).toBe(true);
    expect(Buffer.from(first.A_prime).equals(Buffer.from(second.A_prime))).toBe(true);
    expect(Buffer.from(first.B).equals(Buffer.from(second.B))).toBe(true);
  }, 120_000);
});

describe('control variants in Chromium', () => {
  it('keeps the Control bytes and draws A_identity 1:1 as RGBA with the same RGB values', async () => {
    const source = gradient(640, 400);
    const v = await makeControlVariants(source, open);
    expect(verifyControlVariants(source, v)).toEqual([]);
    expect(Buffer.from(v.Control).equals(Buffer.from(source))).toBe(true);
    expect(inspectImage(v.A_identity)).toMatchObject({ format: 'png', colorType: 6, width: 640, height: 400, alpha: { min: 255, max: 255, below255: 0 } });
  }, 120_000);
});
