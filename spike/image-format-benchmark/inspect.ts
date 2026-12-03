/**
 * Pure PNG and JPEG reader for the issue #91 image-format experiment.
 *
 * Everything is read from the bytes. The file extension and any MIME type are never trusted.
 * No network, no browser, no dependency beyond `node:crypto` and `node:zlib`.
 */
import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';

export interface DecodedPng {
  width: number;
  height: number;
  /** 1 (grey), 2 (grey + alpha), 3 (RGB) or 4 (RGBA). Bit depth is always 8. */
  channels: 1 | 2 | 3 | 4;
  /** Row-major, `channels` bytes per pixel. */
  pixels: Uint8Array;
}

export interface PngInfo {
  format: 'png';
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
  /** Chunk types in file order. */
  chunks: string[];
  /** Chunk types other than IHDR, PLTE, IDAT, IEND. */
  ancillary: string[];
  crcValid: boolean;
  idatInflated: boolean;
  filterTypes: number[];
  /** Present only for color types with an alpha channel and a decodable body. */
  alpha?: { min: number; max: number; below255: number };
  fileBytes: number;
  sha256: string;
  problems: string[];
}

export interface JpegInfo {
  format: 'jpeg';
  width: number;
  height: number;
  precision: number;
  components: number;
  hasSoi: boolean;
  hasEoi: boolean;
  fileBytes: number;
  sha256: string;
  problems: string[];
}

export interface UnknownInfo {
  format: 'unknown';
  fileBytes: number;
  sha256: string;
  problems: string[];
}

export type ImageInfo = PngInfo | JpegInfo | UnknownInfo;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, 1 | 2 | 3 | 4> = { 0: 1, 4: 2, 2: 3, 6: 4 };
const CRITICAL = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND']);

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function detectFormat(bytes: Uint8Array): 'png' | 'jpeg' | 'unknown' {
  if (bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  return 'unknown';
}

interface Chunk {
  type: string;
  data: Uint8Array;
  crcValid: boolean;
}

function readChunks(bytes: Uint8Array): { chunks: Chunk[]; problems: string[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Chunk[] = [];
  const problems: string[] = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
    if (pos + 12 + length > bytes.length) {
      problems.push(`chunk ${type} runs past the end of the file`);
      break;
    }
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    const stored = view.getUint32(pos + 8 + length);
    const crcValid = crc32(bytes.subarray(pos + 4, pos + 8 + length)) === stored;
    chunks.push({ type, data, crcValid });
    pos += 12 + length;
    if (type === 'IEND') break;
  }
  if (chunks.length === 0 || chunks[chunks.length - 1]!.type !== 'IEND') problems.push('no IEND chunk');
  return { chunks, problems };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

interface Header {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

function readHeader(chunks: Chunk[]): Header | undefined {
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  if (ihdr === undefined || ihdr.data.length < 13) return undefined;
  const v = new DataView(ihdr.data.buffer, ihdr.data.byteOffset, ihdr.data.byteLength);
  return {
    width: v.getUint32(0),
    height: v.getUint32(4),
    bitDepth: ihdr.data[8]!,
    colorType: ihdr.data[9]!,
    interlace: ihdr.data[12]!,
  };
}

interface Body {
  decoded: DecodedPng;
  filterTypes: number[];
}

function decodeBody(chunks: Chunk[], header: Header): Body {
  const channels = CHANNELS[header.colorType];
  if (channels === undefined || header.bitDepth !== 8 || header.interlace !== 0) {
    throw new Error(
      `unsupported PNG for pixel decode: color type ${header.colorType}, bit depth ${header.bitDepth}, interlace ${header.interlace}`,
    );
  }
  const idat = Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data));
  const raw = inflateSync(idat);
  const stride = header.width * channels;
  if (raw.length !== header.height * (stride + 1)) {
    throw new Error(`decoded size ${raw.length} does not match ${header.height} rows of ${stride + 1} bytes`);
  }
  const out = new Uint8Array(header.height * stride);
  const filterTypes = new Set<number>();
  for (let y = 0; y < header.height; y++) {
    const filter = raw[y * (stride + 1)]!;
    filterTypes.add(filter);
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = raw[src + x]!;
      const left = x >= channels ? out[dst + x - channels]! : 0;
      const up = y > 0 ? out[dst - stride + x]! : 0;
      const upLeft = y > 0 && x >= channels ? out[dst - stride + x - channels]! : 0;
      let value: number;
      switch (filter) {
        case 0: value = cur; break;
        case 1: value = cur + left; break;
        case 2: value = cur + up; break;
        case 3: value = cur + ((left + up) >> 1); break;
        case 4: value = cur + paeth(left, up, upLeft); break;
        default: throw new Error(`invalid row filter type ${filter}`);
      }
      out[dst + x] = value & 0xff;
    }
  }
  return {
    decoded: { width: header.width, height: header.height, channels, pixels: out },
    filterTypes: [...filterTypes].sort((a, b) => a - b),
  };
}

/** Decodes an 8-bit, non-interlaced PNG (color types 0, 2, 4 and 6). Throws otherwise. */
export function decodePng(bytes: Uint8Array): DecodedPng {
  if (detectFormat(bytes) !== 'png') throw new Error('not a PNG (signature mismatch)');
  const { chunks } = readChunks(bytes);
  const header = readHeader(chunks);
  if (header === undefined) throw new Error('PNG has no valid IHDR chunk');
  return decodeBody(chunks, header).decoded;
}

export function inspectPng(bytes: Uint8Array): PngInfo {
  const { chunks, problems } = readChunks(bytes);
  const header = readHeader(chunks);
  const base = { fileBytes: bytes.length, sha256: sha256Hex(bytes) };
  if (header === undefined) {
    return {
      format: 'png', width: 0, height: 0, bitDepth: 0, colorType: -1, interlace: 0,
      chunks: chunks.map((c) => c.type), ancillary: [], crcValid: false, idatInflated: false,
      filterTypes: [], ...base, problems: [...problems, 'no valid IHDR'],
    };
  }
  const info: PngInfo = {
    format: 'png',
    ...header,
    chunks: chunks.map((c) => c.type),
    ancillary: chunks.map((c) => c.type).filter((t) => !CRITICAL.has(t)),
    crcValid: chunks.every((c) => c.crcValid),
    idatInflated: false,
    filterTypes: [],
    ...base,
    problems: [...problems],
  };
  if (!info.crcValid) info.problems.push('at least one chunk CRC is invalid');
  try {
    const { decoded, filterTypes } = decodeBody(chunks, header);
    info.idatInflated = true;
    info.filterTypes = filterTypes;
    const alphaOffset = decoded.channels === 4 ? 3 : decoded.channels === 2 ? 1 : -1;
    if (alphaOffset >= 0) {
      let min = 255;
      let max = 0;
      let below255 = 0;
      for (let i = alphaOffset; i < decoded.pixels.length; i += decoded.channels) {
        const a = decoded.pixels[i]!;
        if (a < min) min = a;
        if (a > max) max = a;
        if (a < 255) below255++;
      }
      info.alpha = { min, max, below255 };
    }
  } catch (error) {
    info.problems.push(error instanceof Error ? error.message : String(error));
  }
  return info;
}

export function inspectJpeg(bytes: Uint8Array): JpegInfo {
  const problems: string[] = [];
  const hasSoi = bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
  const hasEoi = bytes.length >= 2 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  let width = 0;
  let height = 0;
  let precision = 0;
  let components = 0;
  let pos = 2;
  let foundSof = false;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) { pos++; continue; }
    const marker = bytes[pos + 1]!;
    if (marker === 0xff || marker === 0x00) { pos++; continue; }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { pos += 2; continue; }
    const length = (bytes[pos + 2]! << 8) | bytes[pos + 3]!;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof && pos + 9 < bytes.length) {
      precision = bytes[pos + 4]!;
      height = (bytes[pos + 5]! << 8) | bytes[pos + 6]!;
      width = (bytes[pos + 7]! << 8) | bytes[pos + 8]!;
      components = bytes[pos + 9]!;
      foundSof = true;
      break;
    }
    if (marker === 0xda) break;
    pos += 2 + length;
  }
  if (!hasSoi) problems.push('no SOI marker');
  if (!hasEoi) problems.push('no EOI marker');
  if (!foundSof) problems.push('no SOF marker');
  return { format: 'jpeg', width, height, precision, components, hasSoi, hasEoi, fileBytes: bytes.length, sha256: sha256Hex(bytes), problems };
}

/** Inspects bytes by content. A wrong extension or MIME type has no effect. */
export function inspectImage(bytes: Uint8Array): ImageInfo {
  const format = detectFormat(bytes);
  if (format === 'png') return inspectPng(bytes);
  if (format === 'jpeg') return inspectJpeg(bytes);
  return { format: 'unknown', fileBytes: bytes.length, sha256: sha256Hex(bytes), problems: ['not a PNG or JPEG'] };
}

/** `colorType` of a PNG, or the string `jpeg`. Used in Sample_Records. */
export function colorTypeOf(info: ImageInfo): number | 'jpeg' | null {
  if (info.format === 'png') return info.colorType;
  if (info.format === 'jpeg') return 'jpeg';
  return null;
}

export function dimensionsOf(info: ImageInfo): { width: number; height: number } | null {
  return info.format === 'unknown' ? null : { width: info.width, height: info.height };
}
