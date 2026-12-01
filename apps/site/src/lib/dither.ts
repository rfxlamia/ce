// 8x8 ordered (Bayer) dither and the pixel routines the canvas components share.
// Pure functions over typed arrays, so they run the same in the browser and in tests.

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

function bayerMatrix(n: number): number[] {
  if (n === 1) return [0];
  const h = bayerMatrix(n / 2);
  const half = n / 2;
  const out = new Array<number>(n * n).fill(0);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const base = h[(y % half) * half + (x % half)]!;
      const quadrant = (y < half ? 0 : 2) + (x < half ? 0 : 1);
      const add = [0, 2, 3, 1][quadrant]!;
      out[y * n + x] = base * 4 + add;
    }
  }
  return out;
}

const BAYER_8 = bayerMatrix(8);

/** Threshold in (0, 1) for the cell at x, y. */
export function threshold(x: number, y: number): number {
  return (BAYER_8[((y & 7) << 3) | (x & 7)]! + 0.5) / 64;
}

export function luminance(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Parses #rgb, #rrggbb and rgb()/rgba() strings. Anything else falls back to black. */
export function parseColor(input: string): Rgb {
  const s = input.trim().toLowerCase();
  if (s.startsWith('#')) {
    const hex = s.length === 4 ? s.slice(1).replace(/./g, (c) => c + c) : s.slice(1, 7);
    const n = Number.parseInt(hex, 16);
    if (Number.isNaN(n)) return { r: 0, g: 0, b: 0 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(s);
  if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
  return { r: 0, g: 0, b: 0 };
}

/**
 * Turns picture pixels (RGBA, one cell per pixel) into a one-bit print in the theme's ink. The
 * picture is stretched to its own range of tones and given more contrast, and its edges are inked,
 * so a pale screenshot still reads as a print. When the ink is lighter than the paper (dark theme)
 * lit areas take the ink, so the print keeps its natural look.
 */
export function printFromPicture(
  src: Uint8ClampedArray,
  width: number,
  paper: Rgb,
  ink: Rgb,
): Uint8ClampedArray {
  const count = src.length / 4;
  const height = count / width;
  const tones = new Float32Array(count);
  let lo = 1;
  let hi = 0;
  for (let i = 0; i < count; i += 1) {
    const l = luminance(src[i * 4]!, src[i * 4 + 1]!, src[i * 4 + 2]!);
    tones[i] = l;
    if (l < lo) lo = l;
    if (l > hi) hi = l;
  }
  const range = Math.max(hi - lo, 0.05);
  const lightInk = luminance(ink.r, ink.g, ink.b) > luminance(paper.r, paper.g, paper.b);
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < count; i += 1) {
    const x = i % width;
    const y = (i - x) / width;
    const stretched = (tones[i]! - lo) / range;
    const tone = Math.min(Math.max((stretched - 0.5) * 1.45 + 0.5, 0), 1);
    const right = x + 1 < width ? tones[i + 1]! : tones[i]!;
    const below = y + 1 < height ? tones[i + width]! : tones[i]!;
    const edge = (Math.abs(tones[i]! - right) + Math.abs(tones[i]! - below)) / range > 0.22;
    const coverage = lightInk ? tone : 1 - tone;
    // An edge pixel snaps to solid on its own side, so outlines stay crisp in both themes.
    const on = edge ? coverage > 0.5 : coverage > threshold(x, y);
    const c = on ? ink : paper;
    out[i * 4] = c.r;
    out[i * 4 + 1] = c.g;
    out[i * 4 + 2] = c.b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Repeats each cell of a low-resolution print as a `cell` x `cell` block of a larger buffer. */
export function enlarge(
  low: Uint8ClampedArray,
  lowWidth: number,
  width: number,
  height: number,
  cell: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const row = Math.floor(y / cell) * lowWidth;
    for (let x = 0; x < width; x += 1) {
      const from = (row + Math.floor(x / cell)) * 4;
      const to = (y * width + x) * 4;
      out[to] = low[from]!;
      out[to + 1] = low[from + 1]!;
      out[to + 2] = low[from + 2]!;
      out[to + 3] = 255;
    }
  }
  return out;
}

/**
 * Mixes the print and the picture. `t` runs 0 to 1; each cell switches to the picture once t passes
 * its own threshold, which is the Bayer cell blended with its distance from the origin
 * (ox, oy in 0..1), so the picture develops outward from where the pointer touched it.
 */
export function developInto(
  out: Uint8ClampedArray,
  picture: Uint8ClampedArray,
  print: Uint8ClampedArray,
  width: number,
  height: number,
  t: number,
  ox: number,
  oy: number,
  cell: number,
): void {
  if (t <= 0) {
    out.set(print);
    return;
  }
  if (t >= 1) {
    out.set(picture);
    return;
  }
  const lowW = Math.ceil(width / cell);
  const lowH = Math.ceil(height / cell);
  const maxDist = Math.hypot(Math.max(ox, 1 - ox) * lowW, Math.max(oy, 1 - oy) * lowH) || 1;
  const developed = new Uint8Array(lowW * lowH);
  for (let cy = 0; cy < lowH; cy += 1) {
    for (let cx = 0; cx < lowW; cx += 1) {
      const reach = Math.hypot(cx - ox * lowW, cy - oy * lowH) / maxDist;
      developed[cy * lowW + cx] = 0.5 * threshold(cx, cy) + 0.5 * reach < t ? 1 : 0;
    }
  }
  for (let y = 0; y < height; y += 1) {
    const row = Math.floor(y / cell) * lowW;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const src = developed[row + Math.floor(x / cell)] ? picture : print;
      out[i] = src[i]!;
      out[i + 1] = src[i + 1]!;
      out[i + 2] = src[i + 2]!;
      out[i + 3] = 255;
    }
  }
}

/** Cubic ease-out, 0 to 1. */
export function easeOut(p: number): number {
  const q = 1 - Math.min(Math.max(p, 0), 1);
  return 1 - q * q * q;
}
