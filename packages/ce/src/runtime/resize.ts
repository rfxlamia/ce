/**
 * Downscales a PNG in the browser so it fits the Jev image limit (issue #64).
 *
 * The image is drawn onto a `<canvas>` in a separate blank page and exported as PNG, so no image
 * library is needed. The Subject page is never touched. Only the bytes sent with the
 * Final_Image_Request are resized; the stored screenshot keeps its full size.
 */

import { pngDimensions } from '../jev/limits.js';
import type { PlaywrightPage } from './playwright-types.js';

/** Target size: the longest side becomes `maxSide`, the other side keeps the aspect ratio. */
export function fitWithin(
  size: { width: number; height: number },
  maxSide: number,
): { width: number; height: number } {
  const longest = Math.max(size.width, size.height);
  if (longest <= maxSide) return { ...size };
  const scaled = (side: number): number => Math.max(1, Math.min(maxSide, Math.round((side * maxSide) / longest)));
  return size.width >= size.height
    ? { width: maxSide, height: scaled(size.height) }
    : { width: scaled(size.width), height: maxSide };
}

/** Page script: decode the PNG, draw it at the target size, return the PNG as base64. */
function resizeScript(base64: string, width: number, height: number): string {
  return String.raw`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + ${JSON.stringify(base64)};
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = ${width};
    canvas.height = ${height};
    const ctx = canvas.getContext('2d');
    if (ctx === null) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, ${width}, ${height});
    const url = canvas.toDataURL('image/png');
    const comma = url.indexOf(',');
    return comma < 0 ? null : url.slice(comma + 1);
  })()`;
}

/**
 * Resizes `png` so its longest side is at most `maxSide`, using a fresh page from `openPage`.
 * Returns `undefined` on any failure or after `timeoutMs`; the caller then sends the original.
 * The page is closed without waiting, so a stuck page cannot hold the caller past the timeout.
 */
export async function resizePngInBrowser(
  openPage: () => Promise<PlaywrightPage>,
  png: Uint8Array,
  maxSide: number,
  timeoutMs: number,
): Promise<Uint8Array | undefined> {
  const size = pngDimensions(png);
  if (size === undefined || timeoutMs <= 0) return undefined;
  const target = fitWithin(size, maxSide);

  let page: PlaywrightPage | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), timeoutMs);
    timer.unref?.();
  });
  const work = (async (): Promise<Uint8Array | undefined> => {
    page = await openPage();
    const script = resizeScript(Buffer.from(png).toString('base64'), target.width, target.height);
    const base64 = await page.evaluate(script as unknown as () => string | null);
    if (typeof base64 !== 'string' || base64.length === 0) return undefined;
    const out = new Uint8Array(Buffer.from(base64, 'base64'));
    const outSize = pngDimensions(out);
    if (outSize === undefined || outSize.width !== target.width || outSize.height !== target.height) {
      return undefined;
    }
    return out;
  })().catch(() => undefined);

  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
    // Close now if the page exists; a page still opening after a timeout is closed once it does.
    const close = (): void => void page?.close().catch(() => undefined);
    close();
    void work.finally(close);
  }
}
