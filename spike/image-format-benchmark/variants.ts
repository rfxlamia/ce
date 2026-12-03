/**
 * Export variants of the issue #91 experiment.
 *
 *   A         current export: production `resizePngInBrowser()` (canvas PNG, RGBA expected)
 *   A_prime   the decoded pixels of A, encoded again as RGBA by the encoder below (encoder only)
 *   B         the RGB values of A_prime with alpha dropped, same encoder and settings (alpha only)
 *   C         the pixels of A drawn 1:1 on a canvas, exported as JPEG (lossy comparison)
 *   Control   the original bytes of a screenshot at or below the Jev limit
 *   A_identity the Control drawn 1:1 on a canvas of its own size, exported as PNG
 *
 * Chromium is reached only through an injected `openPage`, so this module imports no browser.
 */
import { deflateSync, crc32 } from 'node:zlib';
import { fitWithin, resizePngInBrowser } from '../../packages/ce/src/runtime/resize.js';
import type { PlaywrightPage } from '../../packages/ce/src/runtime/playwright-types.js';
import { JEV_IMAGE_MAX_SIDE } from '../../packages/ce/src/jev/limits.js';
import { decodePng, inspectImage, type DecodedPng } from './inspect.js';

export type VariantId = 'A' | 'A_prime' | 'B' | 'C' | 'Control' | 'A_identity';

export const ENCODER_SETTINGS = {
  encoder: 'node:zlib deflateSync',
  compressionLevel: 6,
  rowFilter: 0,
  ancillaryChunks: [] as string[],
} as const;

export const DEFAULT_JPEG_QUALITY = 0.92;

export function variantExtension(variant: VariantId): 'png' | 'jpg' {
  return variant === 'C' ? 'jpg' : 'png';
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const body = Buffer.concat([head.subarray(4), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head.subarray(0, 4), body, tail]);
}

/** Minimal deterministic PNG writer: color type 2 (RGB) or 6 (RGBA), filter 0, no ancillary chunks. */
export function encodePng(image: { width: number; height: number; channels: 3 | 4; pixels: Uint8Array }): Uint8Array {
  const { width, height, channels, pixels } = image;
  if (pixels.length !== width * height * channels) throw new Error('pixel buffer does not match dimensions');
  const stride = width * channels;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = ENCODER_SETTINGS.rowFilter;
    raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 3 ? 2 : 6;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Uint8Array(
    Buffer.concat([
      signature,
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw, { level: ENCODER_SETTINGS.compressionLevel })),
      chunk('IEND', new Uint8Array(0)),
    ]),
  );
}

/** Drops the alpha channel. RGB values are copied unchanged. */
export function dropAlpha(image: DecodedPng): DecodedPng & { channels: 3 } {
  if (image.channels !== 4) throw new Error('dropAlpha needs an RGBA image');
  const out = new Uint8Array(image.width * image.height * 3);
  for (let i = 0, j = 0; i < image.pixels.length; i += 4, j += 3) {
    out[j] = image.pixels[i]!;
    out[j + 1] = image.pixels[i + 1]!;
    out[j + 2] = image.pixels[i + 2]!;
  }
  return { width: image.width, height: image.height, channels: 3, pixels: out };
}

/** RGB values of an RGB or RGBA image, as `[r, g, b]` per pixel in one flat array. */
export function rgbOf(image: DecodedPng): Uint8Array {
  if (image.channels === 3) return image.pixels;
  if (image.channels === 4) return dropAlpha(image).pixels;
  throw new Error('grey images are not compared');
}

function canvasScript(base64: string, mime: string, quality: number | undefined): string {
  return String.raw`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + ${JSON.stringify(base64)};
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return null;
    ctx.drawImage(img, 0, 0);
    const url = canvas.toDataURL(${JSON.stringify(mime)}${quality === undefined ? '' : ', ' + String(quality)});
    const comma = url.indexOf(',');
    return comma < 0 ? null : { prefix: url.slice(0, comma), base64: url.slice(comma + 1) };
  })()`;
}

export type OpenPage = () => Promise<PlaywrightPage>;

/** Draws a PNG 1:1 on a canvas of its own size in a blank page and exports it. No scaling. */
export async function canvasExport(
  openPage: OpenPage,
  png: Uint8Array,
  mime: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<{ bytes: Uint8Array; dataUrlPrefix: string }> {
  const page = await openPage();
  try {
    const script = canvasScript(Buffer.from(png).toString('base64'), mime, quality);
    const result = (await page.evaluate(script as unknown as () => unknown)) as { prefix: string; base64: string } | null;
    if (result === null || typeof result.base64 !== 'string') throw new Error('canvas export failed');
    return { bytes: new Uint8Array(Buffer.from(result.base64, 'base64')), dataUrlPrefix: result.prefix };
  } finally {
    await page.close().catch(() => undefined);
  }
}

export interface TallVariants {
  A: Uint8Array;
  A_prime: Uint8Array;
  B: Uint8Array;
  C: Uint8Array;
  /** `data:` prefix reported by the browser for variant C, for the MIME check. */
  jpegDataUrlPrefix: string;
}

/** Variants of a screenshot whose longest side exceeds the Jev limit. */
export async function makeTallVariants(
  source: Uint8Array,
  openPage: OpenPage,
  options: { jpegQuality?: number; resizeTimeoutMs?: number } = {},
): Promise<TallVariants> {
  const resized = await resizePngInBrowser(openPage, source, JEV_IMAGE_MAX_SIDE, options.resizeTimeoutMs ?? 60_000);
  if (resized === undefined) throw new Error('production resize returned undefined (failure or timeout)');
  const decoded = decodePng(resized);
  if (decoded.channels !== 4 && decoded.channels !== 3) throw new Error('resized PNG is not RGB or RGBA');
  const rgba =
    decoded.channels === 4
      ? decoded
      : (() => {
          const px = new Uint8Array(decoded.width * decoded.height * 4).fill(255);
          for (let i = 0, j = 0; i < decoded.pixels.length; i += 3, j += 4) {
            px[j] = decoded.pixels[i]!;
            px[j + 1] = decoded.pixels[i + 1]!;
            px[j + 2] = decoded.pixels[i + 2]!;
          }
          return { ...decoded, channels: 4 as const, pixels: px };
        })();
  const jpeg = await canvasExport(openPage, resized, 'image/jpeg', options.jpegQuality ?? DEFAULT_JPEG_QUALITY);
  return {
    A: resized,
    A_prime: encodePng({ width: rgba.width, height: rgba.height, channels: 4, pixels: rgba.pixels }),
    B: encodePng(dropAlpha(rgba)),
    C: jpeg.bytes,
    jpegDataUrlPrefix: jpeg.dataUrlPrefix,
  };
}

export interface ControlVariants {
  Control: Uint8Array;
  A_identity: Uint8Array;
}

export async function makeControlVariants(source: Uint8Array, openPage: OpenPage): Promise<ControlVariants> {
  const identity = await canvasExport(openPage, source, 'image/png');
  return { Control: source, A_identity: identity.bytes };
}

/** Returns a list of problems. An empty list means the variants satisfy R3.4 and R5.2. */
export function verifyTallVariants(source: Uint8Array, v: TallVariants, maxSide = JEV_IMAGE_MAX_SIDE): string[] {
  const problems: string[] = [];
  const src = inspectImage(source);
  if (src.format !== 'png') return ['source is not a PNG'];
  const target = fitWithin({ width: src.width, height: src.height }, maxSide);
  const infos = {
    A: inspectImage(v.A), A_prime: inspectImage(v.A_prime), B: inspectImage(v.B), C: inspectImage(v.C),
  };
  for (const [name, info] of Object.entries(infos)) {
    if (info.format === 'unknown') { problems.push(`${name} is not a PNG or JPEG`); continue; }
    if (info.problems.length > 0) problems.push(`${name}: ${info.problems.join('; ')}`);
    if (info.width !== target.width || info.height !== target.height) {
      problems.push(`${name} is ${info.width}x${info.height}, expected ${target.width}x${target.height}`);
    }
  }
  if (infos.A.format === 'png' && infos.A.colorType !== 6) problems.push(`A color type ${infos.A.colorType}, expected 6`);
  if (infos.A_prime.format === 'png' && infos.A_prime.colorType !== 6) problems.push('A_prime is not color type 6');
  if (infos.B.format === 'png' && infos.B.colorType !== 2) problems.push('B is not color type 2');
  if (infos.C.format !== 'jpeg') problems.push('C is not a JPEG');
  if (v.jpegDataUrlPrefix !== 'data:image/jpeg;base64') problems.push(`C data URL prefix is ${v.jpegDataUrlPrefix}`);
  try {
    const a = rgbOf(decodePng(v.A));
    const ap = rgbOf(decodePng(v.A_prime));
    const b = rgbOf(decodePng(v.B));
    if (!Buffer.from(a).equals(Buffer.from(ap))) problems.push('RGB values of A and A_prime differ');
    if (!Buffer.from(ap).equals(Buffer.from(b))) problems.push('RGB values of A_prime and B differ');
  } catch (error) {
    problems.push(`RGB equality check failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return problems;
}

export function verifyControlVariants(source: Uint8Array, v: ControlVariants): string[] {
  const problems: string[] = [];
  const src = inspectImage(source);
  const ident = inspectImage(v.A_identity);
  if (src.format !== 'png' || ident.format !== 'png') return ['Control or A_identity is not a PNG'];
  if (Math.max(src.width, src.height) > JEV_IMAGE_MAX_SIDE) problems.push('Control source exceeds the Jev limit');
  if (ident.width !== src.width || ident.height !== src.height) problems.push('A_identity changed the dimensions');
  try {
    const a = rgbOf(decodePng(source));
    const b = rgbOf(decodePng(v.A_identity));
    if (!Buffer.from(a).equals(Buffer.from(b))) problems.push('RGB values of Control and A_identity differ');
  } catch (error) {
    problems.push(`RGB equality check failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return problems;
}
