import { describe, it } from 'vitest';
import fc from 'fast-check';
import { CANDIDATE_CAP, extractCandidates, splitProse } from './candidates.js';
import type { BudgetedChangeContext, ChangedFile, Provenance } from './types.js';

const RUNS = { numRuns: 100 };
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

const word = fc.stringMatching(/^[a-z]{3,8}$/);
const phrase = fc.array(word, { minLength: 1, maxLength: 5 }).map((w) => w.join(' '));
const sentence = phrase.map((p) => `${p}.`);
const prose = fc.array(sentence, { minLength: 1, maxLength: 5 });
/** Uppercase-first sentence, used as a whole-sentence comment (issue #54). */
const commentSentence = phrase.map((p) => `${p.charAt(0).toUpperCase()}${p.slice(1)}.`);
const taggedComment = fc.oneof(
  commentSentence.map((text) => ({ text, kind: 'sentence' as const })),
  phrase.map((text) => ({ text, kind: 'fragment' as const })),
);

function patchOf(path: string, added: string[]): ChangedFile {
  const patch = [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -0,0 +1,${added.length} @@`,
    ...added.map((l) => `+${l}`),
  ].join('\n');
  return { path, status: 'added', patch, provenance: gitProv };
}

type GeneratedFile = {
  file: ChangedFile;
  /** 1-based lines whose comment is a lowercase fragment (issue #54). */
  fragmentLines: number[];
  /** 1-based lines whose comment is a whole sentence, with that comment text. */
  sentenceLines: { line: number; text: string }[];
};

/** One generated source file per comment syntax of Requirement 9.8. */
const fileArb: fc.Arbitrary<GeneratedFile> = fc
  .tuple(
    fc.constantFrom(
      { ext: 'ts', wrap: (t: string) => [`// ${t}`], contentAt: 0 },
      { ext: 'ts', wrap: (t: string) => [`/* ${t} */`], contentAt: 0 },
      { ext: 'ts', wrap: (t: string) => ['/**', ` * ${t}`, ' */'], contentAt: 1 },
      { ext: 'py', wrap: (t: string) => [`# ${t}`], contentAt: 0 },
      { ext: 'py', wrap: (t: string) => [`"""${t}"""`], contentAt: 0 },
      { ext: 'rb', wrap: (t: string) => [`# ${t}`], contentAt: 0 },
      { ext: 'sql', wrap: (t: string) => [`-- ${t}`], contentAt: 0 },
      { ext: 'html', wrap: (t: string) => [`<!-- ${t} -->`], contentAt: 0 },
      { ext: 'md', wrap: (t: string) => [`<!-- ${t} -->`], contentAt: 0 },
    ),
    fc.array(fc.tuple(taggedComment, fc.boolean()), { minLength: 1, maxLength: 6 }),
    word,
  )
  .map(([syn, items, name]) => {
    const lines: string[] = [];
    const fragmentLines: number[] = [];
    const sentenceLines: { line: number; text: string }[] = [];
    for (const [comment, withCode] of items) {
      const wrapped = syn.wrap(comment.text);
      // Line number of the comment content, counting interleaved code lines.
      const line = lines.length + syn.contentAt + 1;
      if (comment.kind === 'fragment') fragmentLines.push(line);
      else sentenceLines.push({ line, text: comment.text });
      lines.push(...wrapped);
      if (withCode) lines.push('const x = 1');
    }
    return { file: patchOf(`src/${name}.${syn.ext}`, lines), fragmentLines, sentenceLines };
  });

function addedLine(file: ChangedFile, lineNo: number): string {
  const added = file.patch
    .split('\n')
    .slice(4)
    .map((l) => l.slice(1));
  return added[lineNo - 1] ?? '';
}

describe('candidates properties', () => {
  // Feature: ce-context-resolver, Property 11: Every Claim_Candidate is a substring of its named source field
  it('Property 11: every candidate is a substring of its named source field', () => {
    // **Validates: Requirements 9.2, 9.3, 9.4, 11.3**
    fc.assert(
      fc.property(
        fc.record({
          title: prose,
          description: prose,
          commits: fc.array(prose, { maxLength: 3 }),
          claims: fc.array(phrase, { maxLength: 3 }),
          files: fc.array(fileArb, { maxLength: 3 }),
        }),
        (g) => {
          const built = g.files.map((item, i) => {
            const path = `d${i}/${item.file.path}`;
            return {
              file: { ...item.file, path },
              fragmentLocs: item.fragmentLines.map((line) => `${path}:${line}`),
              sentenceLines: item.sentenceLines.map((s) => ({ ...s, loc: `${path}:${s.line}` })),
            };
          });
          const files = built.map((b) => b.file);
          const fragmentLocs = new Set(built.flatMap((b) => b.fragmentLocs));
          const fields = new Map<string, string>();
          fields.set('title', g.title.join(' '));
          fields.set('description', g.description.join('\n\n'));
          const commits = g.commits.map((p, i) => {
            const message = p.join(' ');
            fields.set(`commit:${i}`, message);
            return { sha: `s${i}`, message, provenance: { provider: 'git' as const, location: `commit:${i}` } };
          });
          const claims = g.claims.map((t, i) => {
            fields.set(`--claim[${i}]`, t);
            return { text: t, provenance: { provider: 'cli' as const, location: `--claim[${i}]` } };
          });
          const out = extractCandidates(
            ctx({
              title: fields.get('title'),
              description: fields.get('description'),
              provenance: [
                { provider: 'github', location: 'title' },
                { provider: 'github', location: 'description' },
              ],
              commits,
              claims,
              files,
            }),
          );
          for (const c of out.candidates) {
            const loc = c.provenance.location ?? '';
            // A fragment line never becomes a candidate (issue #54).
            if (fragmentLocs.has(loc)) return false;
            const field = fields.get(loc);
            if (field !== undefined) {
              if (!field.includes(c.text)) return false;
              continue;
            }
            const m = /^(.*):(\d+)$/.exec(loc);
            if (!m) return false;
            const f = files.find((x) => x.path === m[1]);
            if (!f || !addedLine(f, Number(m[2])).includes(c.text)) return false;
          }
          // Sentence comment lines still become candidates, so the substring
          // check above runs on them. Dedup keeps the first occurrence.
          const seen = new Set<string>([
            ...claims.map((c) => c.text),
            ...splitProse(fields.get('title') ?? ''),
            ...splitProse(fields.get('description') ?? ''),
            ...commits.flatMap((c) => splitProse(c.message)),
          ]);
          for (const b of built) {
            for (const s of b.sentenceLines) {
              if (seen.has(s.text)) continue;
              seen.add(s.text);
              const hit = out.candidates.find((c) => c.provenance.location === s.loc);
              if (!hit || hit.text !== s.text) return false;
            }
          }
          return true;
        },
      ),
      RUNS,
    );
  });

  // Feature: ce-context-resolver, Property 12: De-duplication keeps first occurrence; ids are sequential
  it('Property 12: de-duplication keeps first occurrence and ids are sequential', () => {
    // **Validates: Requirements 9.6, 9.7**
    const pool = fc.constantFrom('alpha', 'beta', 'gamma', 'delta', 'omega').map((w) => `${w}.`);
    fc.assert(
      fc.property(
        fc.array(pool, { minLength: 1, maxLength: 8 }),
        fc.array(pool, { minLength: 1, maxLength: 8 }),
        fc.array(pool, { maxLength: 3 }),
        (title, desc, claimTexts) => {
          const cliProv = (i: number): Provenance => ({ provider: 'cli', location: `--claim[${i}]` });
          const expected: { text: string; location: string }[] = [];
          const push = (text: string, location: string): void => {
            if (!expected.some((e) => e.text === text)) expected.push({ text, location });
          };
          claimTexts.forEach((t, i) => push(t, `--claim[${i}]`));
          title.forEach((t) => push(t, 'title'));
          desc.forEach((t) => push(t, 'description'));
          const out = extractCandidates(
            ctx({
              title: title.join(' '),
              description: desc.join(' '),
              provenance: [
                { provider: 'github', location: 'title' },
                { provider: 'github', location: 'description' },
              ],
              claims: claimTexts.map((t, i) => ({ text: t, provenance: cliProv(i) })),
            }),
          );
          return (
            out.candidates.length === expected.length &&
            out.candidates.every(
              (c, i) =>
                c.id === `c${i + 1}` &&
                c.text === expected[i]!.text &&
                c.provenance.location === expected[i]!.location,
            )
          );
        },
      ),
      RUNS,
    );
  });

  // Feature: ce-context-resolver, Property 13: Candidate cap keeps the first 50 in extraction order
  it('Property 13: candidate cap keeps the first 50 in extraction order', () => {
    // **Validates: Requirements 9.12**
    fc.assert(
      fc.property(fc.integer({ min: CANDIDATE_CAP + 1, max: 130 }), fc.integer({ min: 0, max: 20 }), (n, k) => {
        const claims = Array.from({ length: Math.min(k, n) }, (_, i) => ({
          text: `claim number ${i}`,
          provenance: { provider: 'cli' as const, location: `--claim[${i}]` },
        }));
        const sentences = Array.from({ length: n - claims.length }, (_, i) => `Sentence number ${i}.`);
        const out = extractCandidates(ctx({ description: sentences.join(' '), claims }));
        const all = [...claims.map((c) => c.text), ...sentences];
        return (
          out.candidates.length === CANDIDATE_CAP &&
          out.candidates.every((c, i) => c.id === `c${i + 1}` && c.text === all[i]) &&
          out.truncated?.file === '<candidates>' &&
          out.truncated.reason === 'candidate-cap'
        );
      }),
      RUNS,
    );
  });
});
