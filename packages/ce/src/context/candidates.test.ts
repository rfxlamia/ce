import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { budget, CONTEXT_BUDGET_TOKENS, estimateTokens } from './budget.js';
import {
  DECLARED_CLAIMS_LOCATION,
  extractCandidates,
  isCommentCandidate,
  isDeclaredCandidate,
  splitProse,
} from './candidates.js';
import type { BudgetedChangeContext, ChangedFile, Provenance, RawChangeContext } from './types.js';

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

type PatchOp = { kind: '+' | '-' | ' '; text: string };

function patchFile(path: string, ops: PatchOp[], newStart = 1, oldStart = 1): ChangedFile {
  const added = ops.filter((o) => o.kind !== '-').length;
  const removed = ops.filter((o) => o.kind !== '+').length;
  const patch = [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${oldStart},${removed} +${newStart},${added} @@`,
    ...ops.map((o) => `${o.kind}${o.text}`),
  ].join('\n');
  return { path, status: 'modified', patch, provenance: gitProv };
}

const pairs = (c: BudgetedChangeContext): [string, string | undefined][] =>
  extractCandidates(c).candidates.map((x) => [x.text, x.provenance.location]);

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

  it('does not split a comment sentence at an abbreviation followed by lowercase', () => {
    const f = file('src/a.ts', ['// Uses e.g. a cache for lookups.', '// Retries i.e. twice.']);
    const r = extractCandidates(ctx({ files: [f] }));
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['Uses e.g. a cache for lookups.', 'src/a.ts:1'],
      ['Retries i.e. twice.', 'src/a.ts:2'],
    ]);
  });

  it('keeps prose splitting at an abbreviation unchanged', () => {
    expect(splitProse('Uses e.g. a cache.')).toEqual(['Uses e.g.', 'a cache.']);
  });

  it('splits a comment line that holds two sentences and keeps path:line', () => {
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
      ['First.', 'src/a.ts:2'],
      ['Second.', 'src/a.ts:2'],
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

describe('comment join and non-claim text (issue #54, ADR 0007)', () => {
  it('joins consecutive // lines into one sentence with a line range', () => {
    const f = file(
      'src/form.ts',
      ['// The form shows a welcome message', '// after the user saves their profile.'],
      10,
    );
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['The form shows a welcome message after the user saves their profile.', 'src/form.ts:10-11'],
    ]);
  });

  it('splits two sentences across three lines with each sentence’s own range', () => {
    const f = file(
      'src/a.ts',
      ['// First sentence here.', '// Second sentence', '// continues here.'],
      10,
    );
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['First sentence here.', 'src/a.ts:10'],
      ['Second sentence continues here.', 'src/a.ts:11-12'],
    ]);
  });

  it('breaks a paragraph on an empty // line', () => {
    const f = file('src/a.ts', ['// Fixes the cache.', '//', '// Second para.']);
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['Fixes the cache.', 'src/a.ts:1'],
      ['Second para.', 'src/a.ts:3'],
    ]);
  });

  it('does not join comment lines with a gap', () => {
    const f = file('src/a.ts', ['// Fixes the cache.', 'const x = 1;', '// Second para.'], 10);
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['Fixes the cache.', 'src/a.ts:10'],
      ['Second para.', 'src/a.ts:12'],
    ]);
  });

  it('starts a new paragraph when the later line is a list item', () => {
    const f = file('src/a.ts', ['// Retries the call.', '// - not a list']);
    expect(pairs(ctx({ files: [f] }))).toEqual([['Retries the call.', 'src/a.ts:1']]);
  });

  it('drops a wrapped fragment with no terminal punctuation', () => {
    const f = file('src/a.ts', ['// The form shows a welcome message', '// after the user saves their profile']);
    expect(pairs(ctx({ files: [f] }))).toEqual([]);
  });

  it('still yields no candidate for a comment on a skipped path', () => {
    const f = file('apps/site/tests/a.test.tsx', [
      '// The form shows a welcome message',
      '// after the user saves their profile.',
    ]);
    expect(extractCandidates(ctx({ files: [f] })).candidates).toEqual([]);
  });

  it('does not glue a heading onto the next sentence', () => {
    const f = file('src/a.ts', ['// Setup', '// Retries the call.']);
    expect(pairs(ctx({ files: [f] }))).toEqual([['Retries the call.', 'src/a.ts:2']]);
  });

  it('does not join a // line with a following block comment (different groups)', () => {
    const f = file('src/a.ts', ['// A.', '/* B. */']);
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['A.', 'src/a.ts:1'],
      ['B.', 'src/a.ts:2'],
    ]);
  });

  it('joins a wrapped /** */ block with * continuation lines', () => {
    const f = file('src/a.ts', [
      '/** The form shows a welcome message',
      ' * after the user saves their profile.',
      ' */',
    ]);
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['The form shows a welcome message after the user saves their profile.', 'src/a.ts:1-2'],
    ]);
  });

  it('joins a Python docstring wrapped over two lines', () => {
    const f = file('m.py', ['"""The form shows a welcome message', 'after the user saves their profile.', '"""']);
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['The form shows a welcome message after the user saves their profile.', 'm.py:1-2'],
    ]);
  });

  it('uses path:a-c for a sentence over three lines', () => {
    const f = file('src/a.ts', [
      '// The form shows',
      '// a welcome message',
      '// after the user saves.',
    ]);
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['The form shows a welcome message after the user saves.', 'src/a.ts:1-3'],
    ]);
  });

  it('treats a CRLF patch the same as LF', () => {
    const lf = file(
      'src/a.ts',
      ['// The form shows a welcome message', '// after the user saves their profile.'],
      10,
    );
    const crlf: ChangedFile = { ...lf, patch: lf.patch.replace(/\n/g, '\r\n') };
    expect(pairs(ctx({ files: [crlf] }))).toEqual(pairs(ctx({ files: [lf] })));
  });

  it('drops a directive inside a paragraph and breaks there', () => {
    const f = file('src/a.ts', [
      '// Fixes the cache.',
      '// eslint-disable-next-line no-console',
      '// Second para.',
    ]);
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['Fixes the cache.', 'src/a.ts:1'],
      ['Second para.', 'src/a.ts:3'],
    ]);
  });

  it('still joins across removed (-) lines whose new-file numbers are consecutive', () => {
    const f = patchFile(
      'src/a.ts',
      [
        { kind: '+', text: '// The form shows a welcome message' },
        { kind: '-', text: 'old line' },
        { kind: '+', text: '// after the user saves their profile.' },
      ],
      10,
      10,
    );
    expect(pairs(ctx({ files: [f] }))).toEqual([
      ['The form shows a welcome message after the user saves their profile.', 'src/a.ts:10-11'],
    ]);
  });

  it('does not join across an unchanged context comment line (documented loss)', () => {
    const f = patchFile(
      'src/a.ts',
      [
        { kind: '+', text: '// The form shows a welcome message' },
        { kind: ' ', text: '// unchanged context comment' },
        { kind: '+', text: '// after the user saves their profile.' },
      ],
      10,
      10,
    );
    expect(pairs(ctx({ files: [f] }))).toEqual([]);
  });

  it('keeps a Claims-section item that is punctuation-only', () => {
    const r = extractCandidates(
      ctx({
        description: '## Claims\n- 404.\n',
        provenance: [{ provider: 'github', location: 'description' }],
      }),
    );
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([['404.', DECLARED_CLAIMS_LOCATION]]);
  });

  it('drops punctuation-only and reference-only description text, keeps a mixed sentence', () => {
    expect(extractCandidates(ctx({ description: '---' })).candidates).toEqual([]);
    expect(extractCandidates(ctx({ description: 'Refs #50' })).candidates).toEqual([]);
    expect(extractCandidates(ctx({ description: 'Closes #12, #13.' })).candidates).toEqual([]);
    expect(extractCandidates(ctx({ description: 'Refs #50 fixes the login redirect.' })).candidates.map((c) => c.text)).toEqual([
      'Refs #50 fixes the login redirect.',
    ]);
  });

  it('keeps a punctuation-only --claim (declared, unfiltered)', () => {
    const cli = { provider: 'cli' as const, location: '--claim[1]' };
    const r = extractCandidates(ctx({ claims: [{ text: '---', provenance: cli }] }));
    expect(r.candidates).toEqual([{ id: 'c1', text: '---', provenance: cli }]);
  });

  it('isCommentCandidate is true only for git path:line locations', () => {
    expect(isCommentCandidate({ provider: 'git', location: 'path:3' })).toBe(true);
    expect(isCommentCandidate({ provider: 'git', location: 'path:3-5' })).toBe(true);
    expect(isCommentCandidate({ provider: 'git', location: 'src/a.ts:3' })).toBe(true);
    expect(isCommentCandidate({ provider: 'git', location: 'message' })).toBe(false);
    expect(isCommentCandidate({ provider: 'git', location: 'src/a.ts' })).toBe(false);
    expect(isCommentCandidate({ provider: 'github', location: 'description' })).toBe(false);
    expect(isCommentCandidate({ provider: 'github', location: 'src/a.ts:3' })).toBe(false);
    const commit: Provenance = { provider: 'git', location: 'message' };
    expect(isCommentCandidate(commit)).toBe(false);
  });
});

function rawOf(change: Partial<RawChangeContext['change']>): RawChangeContext {
  return {
    change: { files: [], commits: [], claims: [], provenance: [], ...change },
    checks: [],
    truncated: [],
    providers: [],
    redactions: [],
  };
}

describe('Claims section in the pull request description', () => {
  const LOCATION = DECLARED_CLAIMS_LOCATION;
  const github = [
    { provider: 'github' as const, location: 'title' },
    { provider: 'github' as const, location: 'description' },
  ];

  function fromDescription(description: string, title = 'Title sentence.'): ReturnType<typeof extractCandidates> {
    return extractCandidates(ctx({ title, description, provenance: github }));
  }

  it('turns two list items under ## Claims into declared candidates before the title', () => {
    const description = '## Claims\n- Saving shows a toast.\n- The list refreshes.\n';
    const r = fromDescription(description);
    expect(r.candidates.map((c) => c.text)).toEqual([
      'Saving shows a toast.',
      'The list refreshes.',
      'Title sentence.',
    ]);
    expect(r.candidates[0]).toMatchObject({
      id: 'c1',
      provenance: { provider: 'github', location: LOCATION },
    });
    expect(r.candidates[1]).toMatchObject({
      id: 'c2',
      provenance: { provider: 'github', location: LOCATION },
    });
    expect(r.candidates[2]!.provenance.location).toBe('title');
    expect(description.includes(r.candidates[0]!.text)).toBe(true);
    expect(description.includes(r.candidates[1]!.text)).toBe(true);
    expect(r.candidates.slice(0, 2).every((c) => isDeclaredCandidate(c))).toBe(true);
    expect(splitProse(description)).toEqual(['Saving shows a toast.', 'The list refreshes.']);
  });

  it('opens a section for ### claims:, # CLAIM and ## Claims ##', () => {
    for (const heading of ['### claims:', '# CLAIM', '## Claims ##']) {
      const r = fromDescription(`${heading}\n- Saved item.\n`);
      expect(r.candidates.filter((c) => c.provenance.location === LOCATION).map((c) => c.text), heading).toEqual([
        'Saved item.',
      ]);
    }
  });

  it('does not open a section for lookalike headings, fences, comments, or an unclosed fence', () => {
    const lookalikes = [
      '## Claim reviewers\n- Saved item.',
      '#### Claims not covered\n- Saved item.',
      '##### Claims\n- Saved item.',
      '## **Claims**\n- Saved item.',
      '##Claims\n- Saved item.',
    ];
    for (const description of lookalikes) {
      const r = fromDescription(description);
      expect(r.candidates.some((c) => c.provenance.location === LOCATION), description).toBe(false);
      expect(r.candidates.some((c) => c.text === 'Saved item.'), description).toBe(true);
      expect(r.candidates.find((c) => c.text === 'Saved item.')!.provenance.location, description).toBe(
        'description',
      );
    }

    const hidden = [
      'Seen before.\n```\n## Claims\n- Hidden item.\n```\nSeen after.',
      'Seen before.\n<!--\n## Claims\n- Hidden item.\n-->\nSeen after.',
    ];
    for (const description of hidden) {
      const r = fromDescription(description);
      expect(r.candidates.some((c) => c.provenance.location === LOCATION), description).toBe(false);
      expect(r.candidates.some((c) => c.text === 'Hidden item.'), description).toBe(false);
      expect(r.candidates.map((c) => c.text), description).toEqual(['Title sentence.', 'Seen before.', 'Seen after.']);
    }

    const unclosed = 'Seen before.\n```\n## Claims\n- Hidden item.\n';
    const unclosedResult = fromDescription(unclosed);
    expect(unclosedResult.candidates.some((c) => c.provenance.location === LOCATION)).toBe(false);
    expect(unclosedResult.candidates.some((c) => c.text === 'Hidden item.')).toBe(false);
    expect(unclosedResult.candidates.map((c) => c.text)).toEqual(['Title sentence.', 'Seen before.']);
  });

  it('ends the section at the same or a higher level and keeps a deeper heading inside it', () => {
    const description = [
      '## Claims',
      '- Outer item.',
      '### Detail',
      '- Detail item.',
      '### Claims',
      '- Nested item.',
      '### Other',
      '- Still inside.',
      '## Next',
      '- Outside item.',
    ].join('\n');
    const r = fromDescription(description);
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['Outer item.', LOCATION],
      ['Detail item.', LOCATION],
      ['Nested item.', LOCATION],
      ['Still inside.', LOCATION],
      ['Title sentence.', 'title'],
      ['Outside item.', 'description'],
    ]);
    const outside = r.candidates.find((c) => c.text === 'Outside item.')!;
    expect(isDeclaredCandidate(outside)).toBe(false);

    // `# Top` is not a Claims heading, so it opens nothing.
    const higher = fromDescription('# Top\n- After higher.\n');
    expect(higher.candidates.some((c) => c.provenance.location === LOCATION)).toBe(false);
    // A level-1 heading ends a section that was opened at level 2.
    const opened = fromDescription('## Claims\n- Inside.\n# Top\n- After higher.\n');
    expect(opened.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['Inside.', LOCATION],
      ['Title sentence.', 'title'],
      ['After higher.', 'description'],
    ]);
  });

  it('keeps prose before and after the section as ordinary description candidates', () => {
    const description = 'Intro sentence.\n\n## Claims\n- Saving shows a toast.\n\n## Next\nOutro sentence.';
    const r = fromDescription(description);
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['Saving shows a toast.', LOCATION],
      ['Title sentence.', 'title'],
      ['Intro sentence.', 'description'],
      ['Outro sentence.', 'description'],
    ]);
    for (const text of ['Intro sentence.', 'Outro sentence.', 'Title sentence.']) {
      expect(isDeclaredCandidate(r.candidates.find((c) => c.text === text)!), text).toBe(false);
    }
    for (const c of r.candidates) expect(description.includes(c.text) || c.provenance.location === 'title').toBe(true);
  });

  it('keeps CRLF pieces as exact substrings, declared only inside the section', () => {
    const description = 'Intro.\r\n## Claims\r\n- A.\r\n- B.\r\n## Next\r\nC.';
    const r = extractCandidates(
      ctx({ description, provenance: [{ provider: 'github', location: 'description' }] }),
    );
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['A.', LOCATION],
      ['B.', LOCATION],
      ['Intro.', 'description'],
      ['C.', 'description'],
    ]);
    for (const c of r.candidates) {
      expect(description.includes(c.text)).toBe(true);
      expect(c.text).not.toMatch(/\r/);
    }
  });

  it('yields no declared candidate for an empty section or a section of only unchecked tasks', () => {
    for (const description of ['## Claims\n## Next\nAfter sentence.', '## Claims\n- [ ] x\n## Next\nKept sentence.']) {
      const r = fromDescription(description);
      expect(r.candidates.some((c) => c.provenance.location === LOCATION), description).toBe(false);
    }
    expect(fromDescription('## Claims\n## Next\nAfter sentence.').candidates.map((c) => c.text)).toEqual([
      'Title sentence.',
      'After sentence.',
    ]);
    expect(fromDescription('## Claims\n- [ ] x\n## Next\nKept sentence.').candidates.map((c) => c.text)).toEqual([
      'Title sentence.',
      'Kept sentence.',
    ]);
  });

  it('keeps one declared candidate when the title repeats a section item', () => {
    const r = fromDescription('## Claims\n- Saving shows a toast.\n', 'Saving shows a toast.');
    expect(r.candidates).toHaveLength(1);
    expect(r.candidates[0]).toMatchObject({
      id: 'c1',
      text: 'Saving shows a toast.',
      provenance: { provider: 'github', location: LOCATION },
    });
    expect(isDeclaredCandidate(r.candidates[0]!)).toBe(true);
  });

  it('places section items after --claim and before the title', () => {
    const cli = { provider: 'cli' as const, location: '--claim[1]' };
    const r = extractCandidates(
      ctx({
        claims: [{ text: 'Explicit claim.', provenance: cli }],
        title: 'Title sentence.',
        description: '## Claims\n- Section claim.\n',
        provenance: github,
      }),
    );
    expect(r.candidates.map((c) => [c.text, c.provenance.location])).toEqual([
      ['Explicit claim.', '--claim[1]'],
      ['Section claim.', LOCATION],
      ['Title sentence.', 'title'],
    ]);
    expect(r.candidates[0]!.provenance).toEqual(cli);
  });

  it('gives the same candidates, ids and order when the description has no Claims heading', () => {
    const cli = { provider: 'cli' as const, location: '--claim[1]' };
    const r = extractCandidates(
      ctx({
        claims: [{ text: 'Adds a button. Fixes it.', provenance: cli }],
        title: 'Title one.',
        description: 'Adds a button. Fixes it.',
        provenance: github,
        commits: [{ sha: 'abc', message: 'Commit sentence.', provenance: { provider: 'git', location: 'abc' } }],
        files: [file('src/a.ts', ['// Comment stays.'])],
      }),
    );
    expect(r.candidates).toEqual([
      { id: 'c1', text: 'Adds a button. Fixes it.', provenance: cli },
      { id: 'c2', text: 'Title one.', provenance: { provider: 'github', location: 'title' } },
      { id: 'c3', text: 'Adds a button.', provenance: { provider: 'github', location: 'description' } },
      { id: 'c4', text: 'Fixes it.', provenance: { provider: 'github', location: 'description' } },
      { id: 'c5', text: 'Commit sentence.', provenance: { provider: 'git', location: 'abc' } },
      { id: 'c6', text: 'Comment stays.', provenance: { provider: 'git', location: 'src/a.ts:1' } },
    ]);
    expect(r.truncated).toBeUndefined();
  });

  it('lets 55 section items fill the cap and evict the title', () => {
    const items = Array.from({ length: 55 }, (_, i) => `- Item number ${i} stays.`);
    const r = fromDescription(`## Claims\n${items.join('\n')}\n`);
    expect(r.candidates).toHaveLength(50);
    expect(r.candidates.every((c) => c.provenance.location === LOCATION)).toBe(true);
    expect(r.candidates.every((c) => isDeclaredCandidate(c))).toBe(true);
    expect(r.candidates.map((c) => c.id)).toEqual(Array.from({ length: 50 }, (_, i) => `c${i + 1}`));
    expect(r.candidates[0]!.text).toBe('Item number 0 stays.');
    expect(r.candidates[49]!.text).toBe('Item number 49 stays.');
    expect(r.candidates.some((c) => c.text === 'Title sentence.')).toBe(false);
    expect(r.truncated).toEqual({ file: '<candidates>', reason: 'candidate-cap' });
  });

  it('keeps a budget-truncated partial item inside the section declared', () => {
    const whole = '- Item stays whole.\n';
    const first = '- Partial item starts here and wraps';
    const second = 'onto the next line completely.';
    let description = '## Claims\n';
    while (description.length + whole.length + first.length + 1 <= 72_000) description += whole;
    description += `${first}\n${second}\n`;
    expect(estimateTokens(description)).toBeGreaterThan(CONTEXT_BUDGET_TOKENS);

    const budgeted = budget(
      rawOf({
        description,
        provenance: [{ provider: 'github', location: 'description' }],
      }),
    );
    expect(budgeted.truncated).toContainEqual({ file: '<description>', reason: 'truncated' });
    const kept = budgeted.context.change.description ?? '';
    expect(kept.startsWith('## Claims\n')).toBe(true);
    expect(kept).toContain(first);
    expect(kept).not.toContain(second);

    const r = extractCandidates(budgeted.context);
    const partial = r.candidates.find((c) => c.text === 'Partial item starts here and wraps');
    expect(partial).toMatchObject({ provenance: { provider: 'github', location: LOCATION } });
    expect(isDeclaredCandidate(partial!)).toBe(true);
    expect(kept.includes(partial!.text)).toBe(true);
    expect(r.candidates.every((c) => c.provenance.location === LOCATION)).toBe(true);
  });

  it('yields no declared candidates when the budget drops the description', () => {
    const description = '## Claims\n- Saving shows a toast.\n- The list refreshes.\n';
    const title = 'T'.repeat((CONTEXT_BUDGET_TOKENS + estimateTokens(description) + 5) * 3);
    const budgeted = budget(rawOf({ title, description, provenance: github }));
    expect(budgeted.truncated).toContainEqual({ file: '<description>', reason: 'dropped' });
    expect(budgeted.context.change.description).toBeUndefined();
    const r = extractCandidates(budgeted.context);
    expect(r.candidates.some((c) => c.provenance.location === LOCATION)).toBe(false);
    expect(r.candidates.every((c) => !isDeclaredCandidate(c))).toBe(true);
  });

  it('counts an indented Claims heading, matching ordinary heading handling', () => {
    const description = '    ## Claims\n- Indented item.\n';
    const r = fromDescription(description);
    expect(r.candidates.filter((c) => c.provenance.location === LOCATION).map((c) => c.text)).toEqual([
      'Indented item.',
    ]);
    expect(description.includes('Indented item.')).toBe(true);
  });

  it('isDeclaredCandidate is true only for cli and github description#claims', () => {
    expect(DECLARED_CLAIMS_LOCATION).toBe('description#claims');
    expect(isDeclaredCandidate({ provenance: { provider: 'cli' } })).toBe(true);
    expect(isDeclaredCandidate({ provenance: { provider: 'cli', location: '--claim[1]' } })).toBe(true);
    expect(
      isDeclaredCandidate({ provenance: { provider: 'github', location: 'description#claims' } }),
    ).toBe(true);
    expect(isDeclaredCandidate({ provenance: { provider: 'github', location: 'description' } })).toBe(false);
    expect(isDeclaredCandidate({ provenance: { provider: 'git', location: 'description#claims' } })).toBe(false);
  });
});
