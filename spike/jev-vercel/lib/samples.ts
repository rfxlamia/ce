import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertNoSecret, type SecretEnv } from './sanitize.js';

/** `2026-11-26T094754Z`-style directory name (matches the OpenRouter spike layout). */
export function stamp(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, (c) => (c === '-' ? '-' : ''));
}

/** Creates a new timestamped directory under `base`. Never reuses an existing one. */
export function newDatedOutputDir(base: string, now: Date = new Date()): string {
  mkdirSync(base, { recursive: true });
  const name = stamp(now);
  for (let i = 0; ; i++) {
    const dir = join(base, i === 0 ? name : `${name}-${i}`);
    try {
      mkdirSync(dir);
      return dir;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
}

/**
 * Serializes `value` and writes it as `<name>.json` in `dir`. `assertNoSecret` runs on the
 * serialized text first, so a leak throws before any file is created. The error names the
 * variable only. Callers must not catch it: a leak stops the run non-zero.
 */
export function writeSample(dir: string, name: string, value: unknown, env: SecretEnv = process.env): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_');
  const json = JSON.stringify(value, null, 2) + '\n';
  assertNoSecret(json, env);
  const file = join(dir, `${safe}.json`);
  writeFileSync(file, json, { flag: 'wx' });
  return file;
}

/** Writes a text document (the findings draft) after the same secret check. */
export function writeTextChecked(path: string, text: string, env: SecretEnv = process.env): void {
  assertNoSecret(text, env);
  writeFileSync(path, text);
}
