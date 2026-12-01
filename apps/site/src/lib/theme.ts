import { parseColor } from './dither';
import type { Rgb } from './dither';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'theme';

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage can be blocked. The choice then lasts for this visit only.
  }
}

export interface Palette {
  paper: Rgb;
  ink: Rgb;
  live: Rgb;
}

export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) => parseColor(css.getPropertyValue(name) || fallback);
  return { paper: get('--paper', '#ffffff'), ink: get('--ink', '#0d0d0f'), live: get('--live', '#4a4b51') };
}

/** Calls `fn` whenever the theme attribute changes. Returns the unsubscribe function. */
export function onThemeChange(fn: () => void): () => void {
  if (typeof MutationObserver === 'undefined') return () => undefined;
  const observer = new MutationObserver(fn);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export function rgbCss(c: Rgb): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}
