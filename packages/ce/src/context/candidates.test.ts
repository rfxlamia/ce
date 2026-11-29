import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { extractCandidates, splitProse } from './candidates.js';
import type { BudgetedChangeContext, ChangedFile } from './types.js';

const gitProv = { provider: 'git' as const };

function ctx(over: Partial<BudgetedChangeContext['change']> = {}): BudgetedChangeContext {
  return {
    change: { files: [], commits: [], claims: [], provenance: [], ...over },
    checks: [],
    truncated: [],
    providers: [],
    redactions: [],
  };
}

function file(path: string, added: string[], start = 1): ChangedFile {
  const patch = [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -0,0 +${start},${added.length} @@`,
    ...added.map((l) => `+${l}`),
  ].join('\n');
  return { path, status: 'added', patch, provenance: gitProv };
}

describe('extractCandidates', () => {
  it('orders sources, keeps --claim unsplit and cli provenance on duplicates', () => {
    const cli = { provider: 'cli' as const, location: '--claim[1]' };
    const r = extractCandidates(
      ctx({
        claims: [{ text: 'Adds a button. Fixes it.', provenance: cli }],
        title: 'Title one.',
        description: 'Adds a button. Fixes it.',
        provenance: [{ provider: 'github', location: 'title' }],
      }),
    );
    expect(r.candidates.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(r.candidates[0]).toMatchObject({ text: 'Adds a button. Fixes it.', provenance: cli });
    expect(r.candidates[1]!.provenance.location).toBe('title');
    expect(r.candidates.map((c) => c.text)).toEqual([
      'Adds a button. Fixes it.',
      'Title one.',
      'Adds a button.',
      'Fixes it.',
    ]);
  });

  it('splits lists, keeps wrapped lines, skips fences, headings, html comments, tables', () => {
    const text = [
      '# Heading',
      'First sentence wraps',
      'over two lines. Second one!',
      '',
      '```',
      'Code. here.',
      '```',
      '<!-- hidden.',
      'still hidden. -->',
      '| a | b |',
      '- item one',
      '  continued',
      '2. item two',
    ].join('\n');
    expect(splitProse(text)).toEqual([
      'First sentence wraps\nover two lines.',
      'Second one!',
      'item one\n  continued',
      'item two',
    ]);
  });

  it('extracts comment lines with exact locations and never splits them', () => {
    const f = file('src/a.ts', [
      'const x = 1;',
      '// First. Second.',
      '/**',
      ' * - Not a list item.',
      ' */',
      'let y; /* inline */',
    ]);
    const r = extractCandidates(ctx({ files: [f] }));
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['First. Second.', 'src/a.ts:2'],
      ['- Not a list item.', 'src/a.ts:4'],
    ]);
  });

  it('handles python hash comments and closed docstrings only', () => {
    const f = file('m.py', ['"""', 'Doc line.', '"""', 'x = 1', '# Note here.', '"""never closed', 'tail']);
    const texts = extractCandidates(ctx({ files: [f] })).candidates.map((c) => c.text);
    expect(texts).toEqual(['Doc line.', 'Note here.']);
  });

  it('filters directive comments, shebang and license lines', () => {
    const f = file('a.sh', [
      '#!/bin/sh',
      '# eslint-disable-next-line',
      '# noqa',
      '# @ts-expect-error',
      '# @ts-ignore',
      '# Copyright 2025 Example',
      '# Real comment.',
    ]);
    const r = extractCandidates(ctx({ files: [f] }));
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([['Real comment.', 'a.sh:7']]);
  });

  it('caps at 50 after dedup with a truncation record', () => {
    const lines = Array.from({ length: 60 }, (_, i) => `// Sentence number ${i % 55}.`);
    const r = extractCandidates(ctx({ files: [file('a.js', lines)] }));
    expect(r.candidates).toHaveLength(50);
    expect(r.candidates[49]!.id).toBe('c50');
    expect(r.truncated).toEqual({ file: '<candidates>', reason: 'candidate-cap' });
  });

  // Issue #54: test, fixture and build-output comments are not candidates.
  // A file named exactly `test` is represented as `test.ts`: the basename is
  // the file, not a `test` directory, and it does not contain `.test.`.
  it('skips comments on test, fixture and build-output paths only', () => {
    const sentence = '// A whole sentence stays.';
    const skipped = [
      'apps/site/tests/a.test.tsx',
      'src/__tests__/x.ts',
      'src/foo.spec.ts',
      'action/dist/index.js',
      'packages/x/fixtures/y.ts',
      'src/e2e/z.ts',
      'src/a.testsupport.ts',
      'src/test/a.ts',
      'src/__mocks__/x.ts',
      'src/__snapshots__/x.ts',
      'packages/x/__fixtures__/y.ts',
      'src/a.testing.ts',
      'src/b.arbitraries.ts',
    ];
    for (const path of skipped) {
      expect(extractCandidates(ctx({ files: [file(path, [sentence])] })).candidates, path).toEqual([]);
    }
    const kept = ['src/tester.ts', 'src/testing/util.ts', 'test.ts', 'src/dist.ts', 'src/Test/a.ts', 'Dist/a.ts'];
    for (const path of kept) {
      const r = extractCandidates(ctx({ files: [file(path, [sentence])] }));
      expect(r.candidates.map((c) => c.text), path).toEqual(['A whole sentence stays.']);
      expect(r.candidates[0]!.provenance.location, path).toBe(`${path}:1`);
    }
  });

  it('drops comment fragments and keeps whole-sentence lines', () => {
    const ordinary = file('src/a.ts', [
      '// into a click on a focused button; happy-dom does not, so the test dispatches the key',
      '// A closed dialog is not exposed in the accessibility tree, and the name of a hidden',
      '// Ordinary neighbor.',
      '/*',
      ' * Retries on failure.',
      ' */',
    ]);
    const timer = file('apps/site/tests/x.test.tsx', [
      '// A timer left over from an earlier attempt must not clear it early.',
    ]);
    const r = extractCandidates(ctx({ files: [ordinary, timer] }));
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['Ordinary neighbor.', 'src/a.ts:3'],
      ['Retries on failure.', 'src/a.ts:5'],
    ]);
  });

  it('keeps the title and description when comment lines fill the cap', () => {
    const lines = Array.from({ length: 60 }, (_, i) => `// Sentence number ${i}.`);
    const r = extractCandidates(
      ctx({
        title: 'Title sentence.',
        description: 'Description sentence.',
        files: [file('src/a.ts', lines)],
      }),
    );
    expect(r.candidates[0]).toMatchObject({ id: 'c1', text: 'Title sentence.' });
    expect(r.candidates[1]).toMatchObject({ id: 'c2', text: 'Description sentence.' });
    expect(r.candidates).toHaveLength(50);
    expect(r.truncated).toEqual({ file: '<candidates>', reason: 'candidate-cap' });
  });

  it('property: every prose candidate is a substring of its source', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        for (const c of splitProse(s)) {
          expect(s.includes(c)).toBe(true);
          expect(c).toBe(c.trim());
          expect(c).not.toBe('');
        }
      }),
      { numRuns: 100 },
    );
  });
});
