import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { pngHeader } from '../jev/limits.testsupport.js';
import type { PlaywrightPage } from './playwright-types.js';
import { fitWithin, resizePngInBrowser } from './resize.js';

describe('fitWithin', () => {
  it('maps the longest side to maxSide and keeps the aspect ratio', () => {
    expect(fitWithin({ width: 1280, height: 1967 }, 1536)).toEqual({ width: 1000, height: 1536 });
    expect(fitWithin({ width: 3000, height: 800 }, 1536)).toEqual({ width: 1536, height: 410 });
  });

  it('leaves an image within the limit unchanged', () => {
    expect(fitWithin({ width: 1280, height: 800 }, 1536)).toEqual({ width: 1280, height: 800 });
  });

  it('never exceeds maxSide and never reaches zero', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20000 }), fc.integer({ min: 1, max: 20000 }), (width, height) => {
        const out = fitWithin({ width, height }, 1536);
        expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(1536);
        expect(Math.min(out.width, out.height)).toBeGreaterThanOrEqual(1);
      }),
    );
  });
});

/** A page whose `evaluate` returns `answer` (or never settles), recording `close` calls. */
function fakePage(answer: unknown | 'hang'): { page: PlaywrightPage; closed: () => number } {
  let closed = 0;
  const page = {
    evaluate: () => (answer === 'hang' ? new Promise(() => undefined) : Promise.resolve(answer)),
    close: async () => {
      closed += 1;
    },
  };
  return { page: page as unknown as PlaywrightPage, closed: () => closed };
}

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

describe('resizePngInBrowser', () => {
  const full = pngHeader(1280, 1967);

  it('returns the PNG the page produced when it has the target size, and closes the page', async () => {
    const fake = fakePage(base64(pngHeader(1000, 1536)));
    const out = await resizePngInBrowser(async () => fake.page, full, 1536, 1000);
    expect(out).toEqual(pngHeader(1000, 1536));
    expect(fake.closed()).toBeGreaterThanOrEqual(1);
  });

  it.each([
    ['a null answer', null],
    ['an empty answer', ''],
    ['a PNG of another size', base64(pngHeader(999, 1536))],
    ['bytes that are not a PNG', base64(new Uint8Array([1, 2, 3]))],
  ])('returns undefined for %s', async (_name, answer) => {
    const fake = fakePage(answer);
    expect(await resizePngInBrowser(async () => fake.page, full, 1536, 1000)).toBeUndefined();
    expect(fake.closed()).toBeGreaterThanOrEqual(1);
  });

  it('returns undefined when opening the page fails', async () => {
    const out = await resizePngInBrowser(async () => Promise.reject(new Error('crashed')), full, 1536, 1000);
    expect(out).toBeUndefined();
  });

  it('returns undefined after the timeout when the page never answers, and closes the page', async () => {
    const fake = fakePage('hang');
    const out = await resizePngInBrowser(async () => fake.page, full, 1536, 20);
    expect(out).toBeUndefined();
    expect(fake.closed()).toBeGreaterThanOrEqual(1);
  });

  it('returns undefined without opening a page for bytes that are not a PNG or a spent budget', async () => {
    let opened = 0;
    const open = async (): Promise<PlaywrightPage> => {
      opened += 1;
      return fakePage(null).page;
    };
    expect(await resizePngInBrowser(open, new Uint8Array([1, 2, 3]), 1536, 1000)).toBeUndefined();
    expect(await resizePngInBrowser(open, full, 1536, 0)).toBeUndefined();
    expect(opened).toBe(0);
  });
});
