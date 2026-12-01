// Style guard. The Site was unstyled in its "before" state (issue #17). Issue #19 styles it, so the
// 40-line cap is gone. What stays checked is what a stylesheet must not break: self-hosted fonts,
// a reduced-motion rule, and no rule the dialog tests forbid.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const STYLES = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'styles');
const files = readdirSync(STYLES)
  .filter((n) => n.endsWith('.css'))
  .sort();
const css = files.map((n) => readFileSync(join(STYLES, n), 'utf8')).join('\n');

describe('Style guard', () => {
  it('has the stylesheets the entry point imports', () => {
    expect(files).toEqual(['base.css', 'components.css', 'fonts.css', 'layout.css']);
  });

  it('loads fonts from the Site itself, never from a third party', () => {
    const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1] as string);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u, u).toMatch(/^\/fonts\/[\w-]+\.woff2$/);
  });

  it('turns motion off for people who ask for reduced motion', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it('defines a light and a dark palette from the same custom properties', () => {
    for (const name of ['--paper', '--ink', '--muted', '--line', '--live']) {
      expect(css.match(new RegExp(`${name}:`, 'g'))?.length, name).toBe(2);
    }
    expect(css).toMatch(/:root\[data-theme="dark"\]/);
  });
});
