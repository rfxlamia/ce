import { easeOut, threshold } from './dither';
import { prefersReducedMotion, readPalette } from './theme';

const CELL = 6;
const DURATION_MS = 1000;
const BAND_CELLS = 18;

let running = false;

/**
 * The darkroom: a band of fine dither sweeps across and covers the page in ink, `swap` changes the
 * theme while the page is covered, and a second sweep uncovers the new one. With reduced motion
 * the theme just changes.
 */
export function runDarkroom(swap: () => void): void {
  if (running) return;
  if (prefersReducedMotion()) {
    swap();
    return;
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    swap();
    return;
  }
  running = true;
  canvas.className = 'darkroom';
  canvas.setAttribute('aria-hidden', 'true');
  const cols = Math.ceil(window.innerWidth / CELL);
  const rows = Math.ceil(window.innerHeight / CELL);
  canvas.width = cols;
  canvas.height = rows;
  document.body.appendChild(canvas);

  const { ink } = readPalette();
  const image = ctx.createImageData(cols, rows);
  const data = image.data;
  const travel = cols + BAND_CELLS;
  let swapped = false;
  const started = performance.now();

  const frame = (now: number) => {
    const p = Math.min((now - started) / DURATION_MS, 1);
    const covering = p < 0.5;
    const edge = easeOut(covering ? p / 0.5 : (p - 0.5) / 0.5) * travel;
    if (!covering && !swapped) {
      swapped = true;
      swap();
    }
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        // How far behind the leading edge this column is, 0 at the edge and 1 past the band.
        const behind = (edge - x) / BAND_CELLS;
        // While covering, ink sits behind the edge. While uncovering, ink sits ahead of it.
        const coverage = covering ? Math.min(Math.max(behind, 0), 1) : 1 - Math.min(Math.max(behind, 0), 1);
        const i = (y * cols + x) * 4;
        const on = coverage > threshold(x, y) || coverage >= 1;
        data[i] = ink.r;
        data[i + 1] = ink.g;
        data[i + 2] = ink.b;
        data[i + 3] = on && coverage > 0 ? 255 : 0;
      }
    }
    ctx.putImageData(image, 0, 0);
    if (p < 1) {
      requestAnimationFrame(frame);
    } else {
      canvas.remove();
      running = false;
    }
  };
  requestAnimationFrame(frame);
}
