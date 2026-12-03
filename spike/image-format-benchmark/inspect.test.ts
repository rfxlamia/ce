import { deflateSync, crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng, detectFormat, inspectImage, inspectJpeg, inspectPng } from './inspect.js';
import { dropAlpha, encodePng, rgbOf } from './variants.js';

function rgbaPixels(w: number, h: number, alpha: (i: number) => number): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = (i * 7) & 255;
    px[i * 4 + 1] = (i * 13) & 255;
    px[i * 4 + 2] = (i * 29) & 255;
    px[i * 4 + 3] = alpha(i);
  }
  return px;
}

function chunkBytes(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Inserts a chunk right after IHDR (signature 8 + IHDR 25 bytes). */
function withChunk(png: Uint8Array, type: string, data: Uint8Array): Uint8Array {
  const b = Buffer.from(png);
  return new Uint8Array(Buffer.concat([b.subarray(0, 33), chunkBytes(type, data), b.subarray(33)]));
}

/** Builds an 8-bit PNG whose rows use the given filter types in turn. */
function filteredPng(width: number, height: number, channels: 3 | 4, pixels: Uint8Array, filters: number[]): Uint8Array {
  const stride = width * channels;
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const f = filters[y % filters.length]!;
    const row = Buffer.alloc(stride + 1);
    row[0] = f;
    for (let x = 0; x < stride; x++) {
      const cur = pixels[y * stride + x]!;
      const a = x >= channels ? pixels[y * stride + x - channels]! : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const c = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels]! : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[x + 1] = (cur - pred) & 255;
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 3 ? 2 : 6;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunkBytes('IHDR', ihdr),
      chunkBytes('IDAT', deflateSync(Buffer.concat(rows))),
      chunkBytes('IEND', new Uint8Array(0)),
    ]),
  );
}

describe('inspectPng', () => {
  it('reports an RGB PNG as color type 2 with no alpha', () => {
    const rgb = dropAlpha({ width: 4, height: 3, channels: 4, pixels: rgbaPixels(4, 3, () => 255) });
    const info = inspectPng(encodePng(rgb));
    expect(info).toMatchObject({ format: 'png', width: 4, height: 3, bitDepth: 8, colorType: 2, crcValid: true, idatInflated: true });
    expect(info.alpha).toBeUndefined();
    expect(info.problems).toEqual([]);
    expect(info.chunks).toEqual(['IHDR', 'IDAT', 'IEND']);
  });

  it('reports an RGBA PNG with every alpha 255 as color type 6 and no transparency', () => {
    const info = inspectPng(encodePng({ width: 5, height: 5, channels: 4, pixels: rgbaPixels(5, 5, () => 255) }));
    expect(info.colorType).toBe(6);
    expect(info.alpha).toEqual({ min: 255, max: 255, below255: 0 });
  });

  it('finds one non-opaque pixel', () => {
    const info = inspectPng(encodePng({ width: 5, height: 5, channels: 4, pixels: rgbaPixels(5, 5, (i) => (i === 12 ? 7 : 255)) }));
    expect(info.alpha).toEqual({ min: 7, max: 255, below255: 1 });
  });

  it('lists ancillary chunks and keeps CRCs valid', () => {
    let png = encodePng({ width: 2, height: 2, channels: 3, pixels: new Uint8Array(12) });
    png = withChunk(png, 'gAMA', new Uint8Array([0, 1, 0x86, 0xa0]));
    png = withChunk(png, 'sRGB', new Uint8Array([0]));
    png = withChunk(png, 'iCCP', new Uint8Array([112, 0, 0, 1, 2]));
    const info = inspectPng(png);
    expect(info.ancillary.sort()).toEqual(['gAMA', 'iCCP', 'sRGB']);
    expect(info.crcValid).toBe(true);
  });

  it('flags a corrupted CRC', () => {
    const png = Uint8Array.from(encodePng({ width: 2, height: 2, channels: 3, pixels: new Uint8Array(12) }));
    png[png.length - 1] = png[png.length - 1]! ^ 0xff;
    const info = inspectPng(png);
    expect(info.crcValid).toBe(false);
    expect(info.problems.join(' ')).toContain('CRC');
  });

  it('classifies by content, whatever the file is called', () => {
    const png = encodePng({ width: 2, height: 2, channels: 3, pixels: new Uint8Array(12) });
    expect(detectFormat(png)).toBe('png');
    expect(inspectImage(png).format).toBe('png');
    expect(inspectImage(new Uint8Array([1, 2, 3, 4])).format).toBe('unknown');
  });
});

describe('decodePng', () => {
  it('round-trips pixels through every row filter type', () => {
    const w = 7, h = 10;
    const pixels = rgbaPixels(w, h, (i) => (i * 3) & 255);
    for (const channels of [3, 4] as const) {
      const src = channels === 4 ? pixels : dropAlpha({ width: w, height: h, channels: 4, pixels }).pixels;
      const decoded = decodePng(filteredPng(w, h, channels, src, [0, 1, 2, 3, 4]));
      expect(decoded.channels).toBe(channels);
      expect(Buffer.from(decoded.pixels).equals(Buffer.from(src))).toBe(true);
    }
  });

  it('reports the filter types it met', () => {
    const w = 3, h = 5;
    const src = dropAlpha({ width: w, height: h, channels: 4, pixels: rgbaPixels(w, h, () => 255) }).pixels;
    expect(inspectPng(filteredPng(w, h, 3, src, [0, 1, 2, 3, 4])).filterTypes).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('encodePng', () => {
  it('is deterministic and keeps RGB values when alpha is dropped', () => {
    const rgba = { width: 6, height: 4, channels: 4 as const, pixels: rgbaPixels(6, 4, () => 255) };
    expect(Buffer.from(encodePng(rgba)).equals(Buffer.from(encodePng(rgba)))).toBe(true);
    const rgb = dropAlpha(rgba);
    expect(Buffer.from(rgbOf(decodePng(encodePng(rgb)))).equals(Buffer.from(rgbOf(decodePng(encodePng(rgba)))))).toBe(true);
  });

  it('rejects a pixel buffer of the wrong size', () => {
    expect(() => encodePng({ width: 2, height: 2, channels: 3, pixels: new Uint8Array(5) })).toThrow();
  });
});

describe('inspectJpeg', () => {
  const jpeg = (width: number, height: number, withEoi = true): Uint8Array =>
    new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
      0xff, 0xda, 0x00, 0x08, 0x03, 1, 0, 2, 0, 0x3f, 0x00,
      ...(withEoi ? [0xff, 0xd9] : []),
    ]);

  it('reads dimensions, precision and components from the SOF marker', () => {
    const info = inspectJpeg(jpeg(1000, 1536));
    expect(info).toMatchObject({ format: 'jpeg', width: 1000, height: 1536, precision: 8, components: 3, hasSoi: true, hasEoi: true });
    expect(info.problems).toEqual([]);
    expect(inspectImage(jpeg(10, 20)).format).toBe('jpeg');
  });

  it('flags a missing EOI marker', () => {
    expect(inspectJpeg(jpeg(10, 20, false)).problems).toContain('no EOI marker');
  });
});
