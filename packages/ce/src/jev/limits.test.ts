import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { JEV_IMAGE_MAX_SIDE, fitsJevImage, pngDimensions } from './limits.js';
import { pngHeader } from './limits.testsupport.js';

describe('pngDimensions', () => {
  it('reads width and height from the IHDR chunk', () => {
    expect(pngDimensions(pngHeader(1280, 1967))).toEqual({ width: 1280, height: 1967 });
  });

  it('returns undefined without the full 8-byte PNG signature', () => {
    const bytes = pngHeader(1280, 800);
    bytes[5] = 0x00;
    expect(pngDimensions(bytes)).toBeUndefined();
  });

  it('returns undefined when the first chunk is not IHDR', () => {
    const bytes = pngHeader(1280, 800);
    bytes[12] = 0x41; // 'A'
    expect(pngDimensions(bytes)).toBeUndefined();
  });

  it('returns undefined for truncated bytes', () => {
    expect(pngDimensions(pngHeader(1280, 800).slice(0, 23))).toBeUndefined();
  });

  it('returns undefined for a zero dimension', () => {
    expect(pngDimensions(pngHeader(0, 800))).toBeUndefined();
    expect(pngDimensions(pngHeader(1280, 0))).toBeUndefined();
  });

  it('returns undefined for JPEG bytes', () => {
    expect(pngDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(30).fill(0)]))).toBeUndefined();
  });

  it('returns undefined for a PNG magic prefix followed by random bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 32 }), (tail) => {
        // The 4-byte magic alone (as the transport's format check uses it) is not a full PNG header.
        const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, ...tail]);
        expect(pngDimensions(bytes)).toBeUndefined();
      }),
    );
  });
});

describe('fitsJevImage', () => {
  it('accepts a longest side up to JEV_IMAGE_MAX_SIDE', () => {
    expect(fitsJevImage({ width: 1280, height: JEV_IMAGE_MAX_SIDE })).toBe(true);
    expect(fitsJevImage({ width: 640, height: 1536 })).toBe(true);
  });

  it('rejects a longest side above JEV_IMAGE_MAX_SIDE, whichever side it is', () => {
    expect(fitsJevImage({ width: 1280, height: JEV_IMAGE_MAX_SIDE + 1 })).toBe(false);
    expect(fitsJevImage({ width: JEV_IMAGE_MAX_SIDE + 1, height: 800 })).toBe(false);
  });
});
