import { useEffect, useRef, useState } from 'react';
import { threshold } from '../lib/dither';
import { onThemeChange, prefersReducedMotion, readPalette } from '../lib/theme';

interface DitherTypeProps {
  text: string;
}

const CELL = 4;

/**
 * Words set in moving dither. It animates only while on screen, stands still with reduced motion,
 * and has a pause button because the motion runs longer than 5 seconds.
 */
export function DitherType({ text }: DitherTypeProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let mask: Float32Array | null = null;
    let cols = 0;
    let rows = 0;
    let frame = 0;
    let visible = false;
    let cancelled = false;
    const still = reduced || paused;

    const buildMask = () => {
      const box = canvas.parentElement?.getBoundingClientRect();
      const width = Math.max(Math.floor(box?.width ?? 600), 200);
      cols = Math.ceil(width / CELL);
      // Fit the text to the width: measure at a reference size, then scale.
      const probe = document.createElement('canvas').getContext('2d');
      const stage = document.createElement('canvas');
      const sctx = stage.getContext('2d', { willReadFrequently: true });
      if (!probe || !sctx) return;
      const family = '"Schibsted Grotesk", ui-sans-serif, system-ui, sans-serif';
      probe.font = `700 100px ${family}`;
      const measured = probe.measureText(text).width || 1;
      const fontSize = Math.min((cols * 0.98 * 100) / measured, 120);
      rows = Math.ceil(fontSize * 1.15);
      stage.width = cols;
      stage.height = rows;
      sctx.font = `700 ${fontSize}px ${family}`;
      sctx.textBaseline = 'alphabetic';
      sctx.fillStyle = '#000';
      sctx.fillText(text, 0, fontSize * 0.88);
      const px = sctx.getImageData(0, 0, cols, rows).data;
      mask = new Float32Array(cols * rows);
      for (let i = 0; i < mask.length; i += 1) mask[i] = px[i * 4 + 3]! / 255;
      canvas.width = cols;
      canvas.height = rows;
    };

    const draw = (now: number) => {
      if (!mask) return;
      const { ink } = readPalette();
      const image = ctx.createImageData(cols, rows);
      const drift = still ? 0 : Math.floor(now / 90);
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const m = mask[y * cols + x]!;
          if (m === 0) continue;
          // Slow wave across the word, so the tone moves through the letters.
          const wave = still ? 0.75 : 0.72 + 0.28 * Math.sin(x / 14 + now / 1100);
          const on = m * wave > threshold(x + drift, y + (drift >> 1));
          if (!on) continue;
          const i = (y * cols + x) * 4;
          image.data[i] = ink.r;
          image.data[i + 1] = ink.g;
          image.data[i + 2] = ink.b;
          image.data[i + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    };

    const loop = (now: number) => {
      draw(now);
      frame = visible && !still ? requestAnimationFrame(loop) : 0;
    };

    const start = () => {
      if (cancelled) return;
      buildMask();
      draw(performance.now());
      if (visible && !still && frame === 0) frame = requestAnimationFrame(loop);
    };

    start();
    void document.fonts?.load?.('700 100px "Schibsted Grotesk"').then(start, () => undefined);
    const off = onThemeChange(() => draw(performance.now()));
    window.addEventListener('resize', start);

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        visible = entries.some((e) => e.isIntersecting);
        if (visible && !still && frame === 0) frame = requestAnimationFrame(loop);
      });
      observer.observe(canvas);
    }

    return () => {
      cancelled = true;
      off();
      window.removeEventListener('resize', start);
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [text, reduced, paused]);

  return (
    <>
      <canvas ref={ref} className="dither-type" aria-hidden="true" />
      {reduced ? null : (
        <button type="button" className="pause-motion" onClick={() => setPaused((p) => !p)}>
          {paused ? 'Resume' : 'Pause'} wordmark animation
        </button>
      )}
    </>
  );
}
