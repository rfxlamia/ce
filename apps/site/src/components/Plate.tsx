import { useCallback, useEffect, useRef, useState } from 'react';
import { developInto, easeOut, enlarge, printFromPicture } from '../lib/dither';
import { SCENE_HEIGHT, SCENE_WIDTH, drawScene } from '../lib/scenes';
import type { Step } from '../lib/scenes';
import { onThemeChange, prefersReducedMotion, readPalette } from '../lib/theme';

interface PlateProps {
  step: Step;
  /** Accessible name of the button, which toggles the developed state. */
  label: string;
  /** Internal drawing width in pixels. The canvas scales to its box. */
  resolution?: number;
  /** Pixels per dither cell. Larger cells print coarser. */
  cell?: number;
}

const DEVELOP_MS = 900;

interface Buffers {
  width: number;
  height: number;
  picture: Uint8ClampedArray;
  print: Uint8ClampedArray;
}

function drawBuffers(step: Step, width: number, cell: number): Buffers | null {
  const height = Math.round((width * SCENE_HEIGHT) / SCENE_WIDTH);
  const source = document.createElement('canvas');
  source.width = width;
  source.height = height;
  const ctx = source.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  drawScene(ctx, width, step, 'Schibsted Grotesk');
  const picture = ctx.getImageData(0, 0, width, height).data;
  const { paper, ink } = readPalette();
  // Print at cell resolution: shrink the picture to one pixel per cell, dither that, enlarge it back.
  const lowW = Math.ceil(width / cell);
  const lowH = Math.ceil(height / cell);
  const small = document.createElement('canvas');
  small.width = lowW;
  small.height = lowH;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(source, 0, 0, lowW, lowH);
  const low = printFromPicture(sctx.getImageData(0, 0, lowW, lowH).data, lowW, paper, ink);
  return { width, height, picture, print: enlarge(low, lowW, width, height, cell) };
}

/** A picture drawn as a one-bit print that develops into full colour on view, hover or focus. */
export function Plate({ step, label, resolution = 400, cell = 3 }: PlateProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buffers = useRef<Buffers | null>(null);
  const level = useRef(0);
  const origin = useRef({ x: 0.5, y: 0.5 });
  const frame = useRef(0);
  const [pressed, setPressed] = useState(false);
  const [touched, setTouched] = useState(false);
  const target = pressed || touched ? 1 : 0;
  const targetRef = useRef(target);
  targetRef.current = target;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const b = buffers.current;
    if (!canvas || !b) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const image = ctx.createImageData(b.width, b.height);
    developInto(image.data, b.picture, b.print, b.width, b.height, level.current, origin.current.x, origin.current.y, cell);
    ctx.putImageData(image, 0, 0);
  }, [cell]);

  const run = useCallback(() => {
    cancelAnimationFrame(frame.current);
    if (prefersReducedMotion()) {
      level.current = targetRef.current;
      paint();
      return;
    }
    const from = level.current;
    const to = targetRef.current;
    if (from === to) {
      paint();
      return;
    }
    const started = performance.now();
    const duration = DEVELOP_MS * Math.abs(to - from);
    const tick = (now: number) => {
      const p = duration === 0 ? 1 : (now - started) / duration;
      level.current = from + (to - from) * easeOut(p);
      paint();
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else level.current = to;
    };
    frame.current = requestAnimationFrame(tick);
  }, [paint]);

  // Build the pictures once, and again when the theme (and so the ink) changes.
  useEffect(() => {
    let cancelled = false;
    const build = () => {
      if (cancelled) return;
      try {
        buffers.current = drawBuffers(step, resolution, cell);
      } catch {
        buffers.current = null;
      }
      const canvas = canvasRef.current;
      if (canvas && buffers.current) {
        canvas.width = buffers.current.width;
        canvas.height = buffers.current.height;
      }
      paint();
    };
    build();
    // Redraw once the typeface is available, so the canvas text uses it.
    void document.fonts?.load?.('700 20px "Schibsted Grotesk"').then(build, () => undefined);
    const off = onThemeChange(build);
    return () => {
      cancelled = true;
      off();
      cancelAnimationFrame(frame.current);
    };
  }, [step, resolution, cell, paint]);

  useEffect(() => {
    run();
  }, [target, run]);

  function aim(clientX: number, clientY: number) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    origin.current = {
      x: Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1),
      y: Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1),
    };
  }

  return (
    <button
      type="button"
      className="plate"
      aria-label={label}
      aria-pressed={pressed}
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return;
        aim(e.clientX, e.clientY);
        setTouched(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'touch') return;
        setTouched(false);
      }}
      onFocus={() => {
        origin.current = { x: 0.5, y: 0.5 };
        setTouched(true);
      }}
      onBlur={() => setTouched(false)}
      onClick={(e) => {
        aim(e.clientX, e.clientY);
        setPressed((p) => !p);
      }}
    >
      <canvas ref={canvasRef} className="plate-canvas" aria-hidden="true" />
    </button>
  );
}
