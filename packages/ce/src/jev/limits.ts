/**
 * Image limits of the Jev image request (issue #64).
 *
 * Measured against OpenRouter with `typesafe/jev-1.14` (dated id `typesafe/jev-1.14-20261014`)
 * on 2026-11-29: a PNG whose longest side is 1536 px is accepted (1280×1536, 999×1536 and
 * 640×1536, so an aspect ratio of at least 2.4:1 is fine); 1600 px is rejected with HTTP 400
 * "Invalid image dimensions." (1280×1600, 640×1600, 1280×1967). The rule is the longest side,
 * not the byte size. The `typesafe` provider was not measured; the same limit is applied to it.
 * Re-measure when the pinned model changes. `verify:jev-image` probes go through the same
 * transport, so a probe image must also stay within this limit.
 */

/** Longest side, in pixels, of an image Jev accepts. */
export const JEV_IMAGE_MAX_SIDE = 1536;

export interface ImageDimensions {
  width: number;
  height: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = [0x49, 0x48, 0x44, 0x52];

/**
 * Width and height of a PNG, read from its IHDR chunk. Returns `undefined` unless the bytes
 * start with the full 8-byte PNG signature followed by an IHDR chunk with non-zero dimensions.
 */
export function pngDimensions(bytes: Uint8Array): ImageDimensions | undefined {
  if (bytes.length < 24) return undefined;
  if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return undefined;
  if (!IHDR.every((b, i) => bytes[12 + i] === b)) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width === 0 || height === 0) return undefined;
  return { width, height };
}

/** True when the longest side is at most `JEV_IMAGE_MAX_SIDE`. */
export function fitsJevImage(size: ImageDimensions): boolean {
  return Math.max(size.width, size.height) <= JEV_IMAGE_MAX_SIDE;
}
