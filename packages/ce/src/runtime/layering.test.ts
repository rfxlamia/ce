import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// AC22: runtime/ has no value import from context/. import type is allowed.

const runtimeDir = path.dirname(fileURLToPath(import.meta.url));

/** Offending statements: value imports whose specifier points at `context/`. */
function valueImportsFromContext(source: string): string[] {
  const lines = stripComments(source).split('\n');
  const offenses: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const start = lines[index] ?? '';
    if (!isModuleStart(start)) continue;
    const chunk = [start];
    if (!hasFrom(start)) {
      while (index + 1 < lines.length) {
        const next = lines[index + 1] ?? '';
        if (isModuleStart(next) || isCodeStart(next)) break;
        index += 1;
        chunk.push(next);
        if (hasFrom(next)) break;
      }
    }
    const statement = chunk.join('\n').trim();
    const specifier = specifierOf(statement);
    if (specifier === undefined || !isContextSpecifier(specifier) || isTypeOnly(statement)) continue;
    offenses.push(statement);
  }
  const dynamic = /(?:^|[^\w$])import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of stripComments(source).matchAll(dynamic)) {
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

function isModuleStart(line: string): boolean {
  return /^\s*import\b/.test(line) || /^\s*export\s+(type\s+)?(\*|\{)/.test(line);
}

function isCodeStart(line: string): boolean {
  return /^\s*(export\s+)?(async\s+)?(function|class|const|let|var|interface|type|enum)\b/.test(line);
}

function hasFrom(line: string): boolean {
  return /\bfrom\s+['"][^'"]+['"]/.test(line);
}

function specifierOf(statement: string): string | undefined {
  return /\bfrom\s+['"]([^'"]+)['"]/.exec(statement)?.[1] ?? /^\s*import\s+['"]([^'"]+)['"]/.exec(statement)?.[1];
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
  if (!clause.startsWith('{')) return false;
  const body = clause.slice(1, clause.lastIndexOf('}'));
  const parts = body
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parts.length > 0 && parts.every((part) => /^type\b/.test(part));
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
    const offenses = runtimeSources().flatMap((file) =>
      valueImportsFromContext(readFileSync(file, 'utf8')).map((offense) => `${path.relative(runtimeDir, file)}: ${offense}`),
    );
    expect(offenses).toEqual([]);
  });
});
