import { useEffect, useRef } from 'react';
import { threshold } from '../lib/dither';
import { prefersReducedMotion, readPalette, rgbCss } from '../lib/theme';

const CELL = 4;
const LIFE_MS = 900;

interface Speck {
  x: number;
  y: number;
  born: number;
  seed: number;
}

/**
 * The pointer leaves a little grain on the paper. It draws only while grain is fading.
 * Purpose: identity only. It is the same dither texture as the plates and carries no information, so it
 * is hidden from assistive tech, skipped for touch, and off with reduced motion.
 */
export function Grain() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || prefersReducedMotion()) return;
    if (typeof window.matchMedia === 'function' && !window.matchMedia('(pointer: fine)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const specks: Speck[] = [];
    let frame = 0;
    let last = { x: -100, y: -100 };

    const size = () => {
      canvas.width = Math.ceil(window.innerWidth / CELL);
      canvas.height = Math.ceil(window.innerHeight / CELL);
    };
    size();

    const tick = (now: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = rgbCss(readPalette().live);
      for (let i = specks.length - 1; i >= 0; i -= 1) {
        const s = specks[i]!;
        const age = (now - s.born) / LIFE_MS;
        if (age >= 1) {
          specks.splice(i, 1);
          continue;
        }
        // A cell stays inked while the fade is still above its Bayer threshold.
        if (1 - age > threshold(s.x + s.seed, s.y + s.seed * 3)) ctx.fillRect(s.x, s.y, 1, 1);
      }
      frame = specks.length > 0 ? requestAnimationFrame(tick) : 0;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      if (dx * dx + dy * dy < 36) return;
      last = { x: e.clientX, y: e.clientY };
      const cx = Math.floor(e.clientX / CELL);
      const cy = Math.floor(e.clientY / CELL);
      const now = performance.now();
      for (let i = 0; i < 5; i += 1) {
        specks.push({
          x: cx + Math.round((Math.random() - 0.5) * 8),
          y: cy + Math.round((Math.random() - 0.5) * 8),
          born: now,
          seed: Math.floor(Math.random() * 8),
        });
      }
      if (specks.length > 240) specks.splice(0, specks.length - 240);
      if (frame === 0) frame = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('resize', size);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('resize', size);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={ref} className="grain" aria-hidden="true" />;
}
