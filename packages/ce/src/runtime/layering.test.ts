import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// AC22: runtime/ has no value import from context/. import type is allowed.

const runtimeDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Offending statements: value imports whose specifier points at `context/`.
 * A statement is accumulated through its `from` clause (or `;`) so a member
 * line that starts with `type` does not end the import early.
 */
function valueImportsFromContext(source: string): string[] {
  const text = stripComments(source);
  const offenses: string[] = [];
  // Clause stops at `;` or the next import/export, so a side-effect import is
  // not swallowed by a later `from`.
  const fromClause =
    /\b(import|export)\s+(type\s+)?((?:(?!;|\b(?:import|export)\b)[\s\S])*?)\s+from\s+['"]([^'"]+)['"]/g;
  for (const match of text.matchAll(fromClause)) {
    const specifier = match[4] ?? '';
    const statement = match[0].trim();
    if (!isContextSpecifier(specifier) || isTypeOnly(statement)) continue;
    offenses.push(statement);
  }
  const sideEffect = /(?:^|[^\w$])import\s+['"]([^'"]+)['"]/g;
  for (const match of text.matchAll(sideEffect)) {
    const specifier = match[1] ?? '';
    if (!isContextSpecifier(specifier)) continue;
    offenses.push(match[0].trim());
  }
  const dynamic = /(?:^|[^\w$])import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of text.matchAll(dynamic)) {
    const specifier = match[1] ?? '';
    if (!isContextSpecifier(specifier)) continue;
    offenses.push(match[0].trim());
  }
  return offenses;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

function isContextSpecifier(specifier: string): boolean {
  return /(?:^|\/)context(?:\/|$)/.test(specifier);
}

function isTypeOnly(statement: string): boolean {
  if (/^\s*(import|export)\s+type\b/.test(statement)) return true;
  const clause = statement
    .replace(/^\s*(import|export)\s+/, '')
    .replace(/\s+from\s+['"][^'"]+['"]\s*;?\s*$/, '')
    .trim();
  const braceStart = clause.indexOf('{');
  const braceEnd = clause.lastIndexOf('}');
  if (braceStart === -1 || braceEnd <= braceStart) return false;
  // A default (`Foo, { ... }`) or namespace (`* as Foo`) binding is a value import.
  const outside = `${clause.slice(0, braceStart)}${clause.slice(braceEnd + 1)}`.replace(/,/g, '').trim();
  if (outside.length > 0 || /\*\s+as\b/.test(clause)) return false;
  const body = clause.slice(braceStart + 1, braceEnd);
  const parts = body
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parts.length > 0 && parts.every((part) => /^type\s/.test(part));
}

function runtimeSources(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) files.push(full);
    }
  };
  walk(runtimeDir);
  return files;
}

describe('runtime layering', () => {
  it('AC22 flags a value import from context and allows import type', () => {
    expect(valueImportsFromContext(`import { redact } from '../context/redact.js';`)).toHaveLength(1);
    expect(valueImportsFromContext(`import type { X } from '../context/types.js';`)).toEqual([]);
    expect(valueImportsFromContext(`import type { X } from '../context/x.js'`)).toEqual([]);
    expect(valueImportsFromContext(`import { type A, redact } from '../context/r.js'`)).toHaveLength(1);
    const offenses = runtimeSources().flatMap((file) =>
      valueImportsFromContext(readFileSync(file, 'utf8')).map((offense) => `${path.relative(runtimeDir, file)}: ${offense}`),
    );
    expect(offenses).toEqual([]);
  });

  it('flags a value member inside a multi-line import and allows an all-type member list', () => {
    const mixed = ['import {', '  type A,', '  redact,', "} from '../context/redact.js';"].join('\n');
    expect(valueImportsFromContext(mixed)).toHaveLength(1);

    const typesOnly = ['import {', '  type A,', '  type B,', "} from '../context/types.js';"].join('\n');
    expect(valueImportsFromContext(typesOnly)).toEqual([]);
  });
});
