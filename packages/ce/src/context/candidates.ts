// Candidate_Extractor (Requirement 9). Extracts Claim candidates from
// already-redacted, already-budgeted text. Title, description and commit
// messages stay exact trimmed slices. Comment candidates may join consecutive
// lines of one construct (docs/decisions/0007-comment-join-and-weak-label.md).
// Never rewrites text, never calls Jev, never imports from jev/.

import { isTestFile } from './budget.js';
import type { BudgetedChangeContext, ChangedFile, ClaimCandidate, Provenance } from './types.js';

export const CANDIDATE_CAP = 50;

/** Provenance location of items taken from a Claims section in the pull request description. */
export const DECLARED_CLAIMS_LOCATION = 'description#claims';

/**
 * True for a Declared_Claim: an explicit `--claim` (`provider: 'cli'`) or an item
 * from a Claims section (`provider: 'github'`, location `description#claims`).
 */
export function isDeclaredCandidate(c: { provenance: Provenance }): boolean {
  return (
    c.provenance.provider === 'cli' ||
    (c.provenance.provider === 'github' && c.provenance.location === DECLARED_CLAIMS_LOCATION)
  );
}

/**
 * True when provenance names a Comment_Line (or a joined range of them).
 * Commit messages use `location: 'message'`; files use the bare path.
 */
export function isCommentCandidate(p: Provenance): boolean {
  return p.provider === 'git' && /^.+:\d+(?:-\d+)?$/.test(p.location ?? '');
}

/** `path:a` on one line, `path:a-b` when the sentence spans lines a..b. */
function commentLocation(path: string, a: number, b: number): string {
  return a === b ? `${path}:${a}` : `${path}:${a}-${b}`;
}

export interface ExtractResult {
  candidates: ClaimCandidate[];
  truncated?: { file: '<candidates>'; reason: 'candidate-cap' };
}

type Raw = { text: string; provenance: Provenance };

/** Trim whitespace of text.slice(start, end) by moving offsets. */
function trimmedRange(text: string, start: number, end: number): { start: number; end: number } | undefined {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text[s]!)) s++;
  while (e > s && /\s/.test(text[e - 1]!)) e--;
  if (s >= e) return undefined;
  return { start: s, end: e };
}

/** Trim whitespace of text.slice(start, end) by moving offsets; returns the exact slice. */
function trimmedSlice(text: string, start: number, end: number): string {
  const range = trimmedRange(text, start, end);
  return range ? text.slice(range.start, range.end) : '';
}

// ---------------------------------------------------------------------------
// Prose splitting (title, description, commit messages)
// ---------------------------------------------------------------------------

const LIST_MARKER = /^(\s*)(?:[-*+]|\d+\.)\s+/;
/** An ATX heading; group 1 holds the hashes, so its length is the level. */
const HEADING = /^(#{1,6})(?:\s|$)/;
/**
 * A Claims section heading: level 1-4, text exactly `Claim` or `Claims`
 * (optional colon, optional trailing hashes). See docs/decisions/0002-declared-claims-section.md.
 */
const CLAIMS_HEADING = /^#{1,4}[ \t]+claims?[ \t]*:?(?:[ \t]+#+)?[ \t]*$/i;
/** Text of a list item that is an unchecked GFM task (Decision D32). */
const UNCHECKED_TASK = /^\[ \](?:\s|$)/;

/**
 * Split one sentence-run segment [start,end) at terminal punctuation; trimmed offsets.
 * With `lowercaseContinues`, a break followed by a lowercase letter is not a split, so
 * `e.g. a cache` stays in one sentence (comment text, ADR 0007). Prose keeps the old rule.
 */
function sentenceRanges(
  text: string,
  start: number,
  end: number,
  lowercaseContinues = false,
): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let pos = start;
  for (let i = start; i < end; i++) {
    const c = text[i];
    if ((c === '.' || c === '!' || c === '?') && (i + 1 >= end || /\s/.test(text[i + 1]!))) {
      if (lowercaseContinues && /^\s+\p{Ll}/u.test(text.slice(i + 1, end))) continue;
      const range = trimmedRange(text, pos, i + 1);
      if (range) out.push(range);
      pos = i + 1;
    }
  }
  const rest = trimmedRange(text, pos, end);
  if (rest) out.push(rest);
  return out;
}

/** Split one sentence-run segment [start,end) at terminal punctuation. */
function splitSentences(text: string, start: number, end: number, out: string[]): void {
  for (const range of sentenceRanges(text, start, end)) out.push(text.slice(range.start, range.end));
}

/** One prose piece, and whether it lies inside a Claims section. */
type ProsePiece = { text: string; declared: boolean };

function splitProseTagged(text: string): ProsePiece[] {
  const out: ProsePiece[] = [];
  let segStart = -1;
  let segEnd = -1;
  let fence: string | null = null;
  let inHtml = false;
  // Inside an unchecked task-list item (Decision D32): its continuation lines are dropped.
  let skipping = false;
  // Level of the open Claims section, or null when the scanner is outside one.
  let claimsLevel: number | null = null;

  const flush = (): void => {
    if (segStart >= 0) {
      const pieces: string[] = [];
      splitSentences(text, segStart, segEnd, pieces);
      const declared = claimsLevel !== null;
      for (const piece of pieces) out.push({ text: piece, declared });
    }
    segStart = -1;
    segEnd = -1;
  };

  let offset = 0;
  while (offset <= text.length) {
    let nl = text.indexOf('\n', offset);
    if (nl < 0) nl = text.length;
    const line = text.slice(offset, nl);
    const trimmed = line.trim();
    const lineStart = offset;
    const lineEnd = nl;
    offset = nl + 1;

    if (fence !== null) {
      if (trimmed.startsWith(fence)) fence = null;
      continue;
    }
    if (inHtml) {
      if (trimmed.includes('-->')) inHtml = false;
      continue;
    }
    const fenceMatch = /^(```|~~~)/.exec(trimmed);
    if (fenceMatch) {
      flush();
      skipping = false;
      fence = fenceMatch[1]!;
      continue;
    }
    if (trimmed.startsWith('<!--')) {
      flush();
      skipping = false;
      if (!trimmed.includes('-->', 4)) inHtml = true;
      continue;
    }
    if (trimmed === '') {
      flush();
      skipping = false;
      continue;
    }
    const heading = HEADING.exec(trimmed);
    if (heading || trimmed.startsWith('|')) {
      flush();
      skipping = false;
      if (heading) {
        const level = heading[1]!.length;
        if (claimsLevel !== null && level <= claimsLevel) claimsLevel = null;
        if (claimsLevel === null && level <= 4 && CLAIMS_HEADING.test(trimmed)) claimsLevel = level;
      }
      continue;
    }
    const m = LIST_MARKER.exec(line);
    if (m) {
      flush();
      skipping = UNCHECKED_TASK.test(line.slice(m[0].length));
      if (skipping) continue;
      segStart = lineStart + m[0].length;
      segEnd = lineEnd;
      continue;
    }
    if (skipping) continue;
    if (segStart < 0) segStart = lineStart;
    segEnd = lineEnd;
  }
  flush();
  return out;
}

export function splitProse(text: string): string[] {
  return splitProseTagged(text).map((p) => p.text);
}

// ---------------------------------------------------------------------------
// Comment_Line extraction (patches)
// ---------------------------------------------------------------------------

type Syntax = 'c' | 'hash' | 'py' | 'dash' | 'html';

const C_EXT = ['js', 'jsx', 'ts', 'tsx', 'java', 'c', 'h', 'cc', 'cpp', 'cs', 'go', 'rs', 'swift', 'kt', 'css', 'scss'];
const HASH_EXT = ['rb', 'sh', 'yml', 'yaml', 'toml'];
const DASH_EXT = ['sql', 'lua'];
const HTML_EXT = ['html', 'hbs', 'vue', 'svelte', 'md'];

function syntaxFor(path: string): Syntax | undefined {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot < 0) return undefined;
  const ext = base.slice(dot + 1).toLowerCase();
  if (C_EXT.includes(ext)) return 'c';
  if (ext === 'py') return 'py';
  if (HASH_EXT.includes(ext)) return 'hash';
  if (DASH_EXT.includes(ext)) return 'dash';
  if (HTML_EXT.includes(ext)) return 'html';
  return undefined;
}

const DIRECTIVES = [
  'eslint-disable',
  'eslint-enable',
  'noqa',
  '@ts-expect-error',
  '@ts-ignore',
  '@ts-nocheck',
  'prettier-ignore',
  'istanbul ignore',
  'c8 ignore',
  'pylint:',
  'type: ignore',
];
const LICENSE = /^(?:copyright|spdx-license-identifier|licensed under|all rights reserved)/i;

function isDirective(content: string): boolean {
  return DIRECTIVES.some((d) => content.includes(d)) || LICENSE.test(content);
}

const ISSUE_REF_ONLY =
  /^(?:refs?|references?|closes?|closed|fix(?:es|ed)?|resolves?|resolved|see|related(?:\s+to)?|part\s+of)\s*:?\s*(?:[\w.-]+\/[\w.-]+)?#\d+(?:\s*(?:,|and)?\s*(?:[\w.-]+\/[\w.-]+)?#\d+)*\s*\.?$/i;

/** Punctuation-only or reference-only text is not a Claim candidate (issue #81 item 3). */
function isNonClaimText(text: string): boolean {
  return !/\p{L}/u.test(text) || ISSUE_REF_ONLY.test(text);
}

// Comment candidate filters. Built in, not configurable in ce.yml.
// Decision record: docs/decisions/0001-comment-candidate-filters.md.

/** Directory segments, beyond the Test_File ones, whose comments are not candidates. Exact match. */
const SKIPPED_COMMENT_DIRS = new Set(['__mocks__', '__snapshots__', 'fixtures', '__fixtures__', 'dist']);

/** Base-name substrings, beyond `.test.` / `.spec.`, that mark a test-support module. */
const SKIPPED_BASENAME_MARKERS = ['.testsupport.', '.testing.', '.arbitraries.'];

/**
 * True when comment lines at `path` are not Claim candidates: a Test_File, or a fixture,
 * snapshot, mock, build-output or test-support path. Only directory segments are compared,
 * so a file named `test` or `dist.ts` is not skipped.
 */
function isSkippedCommentPath(path: string): boolean {
  if (isTestFile(path)) return true;
  const segments = path.split('/');
  const base = segments[segments.length - 1] ?? '';
  const dirs = segments.slice(0, -1);
  return dirs.some((d) => SKIPPED_COMMENT_DIRS.has(d)) || SKIPPED_BASENAME_MARKERS.some((m) => base.includes(m));
}

/**
 * True when trimmed, marker-stripped comment content is one whole sentence: it does not
 * start with a lowercase letter and ends in terminal punctuation, optionally followed by
 * a closing quote or bracket. Applied per joined sentence (ADR 0007).
 */
function isWholeSentence(content: string): boolean {
  return !/^\p{Ll}/u.test(content) && /[.!?。！？]["'”’)\]」』»]*$/u.test(content);
}

/** Content between the last stripped opener and a closer; trimmed exact slice. */
function between(line: string, from: number, to: number): string {
  return trimmedSlice(line, from, to);
}

interface LineState {
  block: boolean; // inside /* */ or <!-- -->
  doc: boolean; // inside python """ docstring
  docPending: { content: string; line: number }[];
}

/**
 * Extract the comment content of one line (without the diff prefix).
 * Mutates state. Returns the content, or undefined when not a comment line.
 */
function commentContent(syntax: Syntax, line: string, st: LineState): string | undefined {
  const t = line.trim();
  switch (syntax) {
    case 'c': {
      if (st.block) {
        const close = line.indexOf('*/');
        let from = line.search(/\S/);
        if (from < 0) from = line.length;
        if (line[from] === '*' && line[from + 1] !== '/') {
          from += 1;
          if (line[from] === ' ') from += 1;
        }
        if (close >= 0 && close >= from) {
          st.block = false;
          return between(line, from, close);
        }
        if (close >= 0) {
          st.block = false;
          return '';
        }
        return between(line, from, line.length);
      }
      if (t.startsWith('//')) {
        const i = line.indexOf('//');
        return between(line, i + 2, line.length);
      }
      if (t.startsWith('/*')) {
        const i = line.indexOf('/*');
        let from = i + 2;
        if (line[from] === '*' && line[from + 1] !== '/') from += 1;
        const close = line.indexOf('*/', from);
        if (close >= 0) return between(line, from, close);
        st.block = true;
        return between(line, from, line.length);
      }
      return undefined;
    }
    case 'hash':
    case 'py': {
      if (syntax === 'py' && t.startsWith('#')) {
        let i = line.indexOf('#');
        while (line[i] === '#') i++;
        return between(line, i, line.length);
      }
      if (syntax === 'hash' && t.startsWith('#')) {
        let i = line.indexOf('#');
        while (line[i] === '#') i++;
        return between(line, i, line.length);
      }
      return undefined;
    }
    case 'dash': {
      if (t.startsWith('--')) return between(line, line.indexOf('--') + 2, line.length);
      return undefined;
    }
    case 'html': {
      if (st.block) {
        const close = line.indexOf('-->');
        if (close >= 0) {
          st.block = false;
          return between(line, 0, close);
        }
        return between(line, 0, line.length);
      }
      if (t.startsWith('<!--')) {
        const from = line.indexOf('<!--') + 4;
        const close = line.indexOf('-->', from);
        if (close >= 0) return between(line, from, close);
        st.block = true;
        return between(line, from, line.length);
      }
      return undefined;
    }
  }
}

type LineRun = 'slash' | 'hash' | 'dash';

interface CommentLine {
  content: string;
  line: number;
  group: number;
}

/** Comment_Lines of one file's patch: content, 1-based new-file line, construct group. */
function commentLines(file: ChangedFile): CommentLine[] {
  const syntax = syntaxFor(file.path);
  if (!syntax) return [];
  const out: CommentLine[] = [];
  const lines = file.patch.split('\n');
  let inHunk = false;
  let newLine = 0;
  let st: LineState = { block: false, doc: false, docPending: [] };
  let group = 0;
  let lineRun: LineRun | null = null;

  const bump = (): number => {
    group += 1;
    lineRun = null;
    return group;
  };

  const ensureRun = (kind: LineRun): number => {
    if (lineRun !== kind) {
      group += 1;
      lineRun = kind;
    }
    return group;
  };

  const endHunk = (): void => {
    // Unclosed docstring lines are discarded (must open and close in the hunk).
    st = { block: false, doc: false, docPending: [] };
    lineRun = null;
  };

  for (const raw of lines) {
    const hh = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hh) {
      endHunk();
      bump();
      inHunk = true;
      newLine = Number(hh[1]);
      continue;
    }
    if (!inHunk) continue;
    const prefix = raw[0];
    if (prefix === '\\' || prefix === '-') continue;
    const body = raw.slice(1).replace(/\r$/, '');
    const lineNo = newLine;
    newLine++;
    if (prefix !== '+') {
      // Context line: keep block state in sync, emit nothing.
      if (syntax !== 'py') commentContent(syntax, body, st);
      continue;
    }
    if (syntax === 'py') {
      const t = body.trim();
      if (st.doc) {
        lineRun = null;
        const close = body.indexOf('"""');
        if (close >= 0) {
          st.docPending.push({ content: between(body, 0, close), line: lineNo });
          for (const p of st.docPending) out.push({ ...withShebangMark(p, lineNo), group });
          st.doc = false;
          st.docPending = [];
        } else {
          st.docPending.push({ content: between(body, 0, body.length), line: lineNo });
        }
        continue;
      }
      if (t.startsWith('"""')) {
        const from = body.indexOf('"""') + 3;
        const close = body.indexOf('"""', from);
        const g = bump();
        if (close >= 0) {
          out.push({ content: between(body, from, close), line: lineNo, group: g });
        } else {
          st.doc = true;
          st.docPending = [{ content: between(body, from, body.length), line: lineNo }];
        }
        continue;
      }
    }
    const t = body.trim();
    let thisGroup = group;
    if (st.block) {
      lineRun = null;
      thisGroup = group;
    } else if (syntax === 'c' && t.startsWith('//')) {
      thisGroup = ensureRun('slash');
    } else if (syntax === 'c' && t.startsWith('/*')) {
      thisGroup = bump();
    } else if ((syntax === 'hash' || syntax === 'py') && t.startsWith('#')) {
      thisGroup = ensureRun('hash');
    } else if (syntax === 'dash' && t.startsWith('--')) {
      thisGroup = ensureRun('dash');
    } else if (syntax === 'html' && t.startsWith('<!--')) {
      thisGroup = bump();
    } else {
      lineRun = null;
    }
    const content = commentContent(syntax, body, st);
    if (content === undefined) {
      lineRun = null;
      continue;
    }
    if (lineNo === 1 && body.trim().startsWith('#!')) continue; // shebang
    out.push({ content, line: lineNo, group: thisGroup });
  }
  return out;
}

function withShebangMark(p: { content: string; line: number }, _last: number): { content: string; line: number } {
  return p;
}

function hasTerminalPunctuation(content: string): boolean {
  return /[.!?。！？]["'”’)\]」』»]*$/u.test(content);
}

function startsNewItem(content: string): boolean {
  return LIST_MARKER.test(content) || content.startsWith('@');
}

function canJoinCommentLines(prev: CommentLine, next: CommentLine): boolean {
  if (prev.group !== next.group || next.line !== prev.line + 1) return false;
  if (!hasTerminalPunctuation(prev.content) && !/^\p{Ll}/u.test(next.content)) return false;
  if (startsNewItem(next.content)) return false;
  return true;
}

function commentParagraphs(lines: CommentLine[]): CommentLine[][] {
  const paras: CommentLine[][] = [];
  let cur: CommentLine[] = [];
  const flush = (): void => {
    if (cur.length > 0) paras.push(cur);
    cur = [];
  };
  for (const line of lines) {
    if (!line.content || isDirective(line.content)) {
      flush();
      continue;
    }
    const prev = cur[cur.length - 1];
    if (prev !== undefined && canJoinCommentLines(prev, line)) cur.push(line);
    else {
      flush();
      cur.push(line);
    }
  }
  flush();
  return paras;
}

function sentencesFromParagraph(path: string, fileProv: Provenance, lines: CommentLine[]): Raw[] {
  let text = '';
  const lineAt: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) {
      text += ' ';
      lineAt.push(lines[i - 1]!.line);
    }
    const line = lines[i]!;
    text += line.content;
    for (let k = 0; k < line.content.length; k++) lineAt.push(line.line);
  }
  const out: Raw[] = [];
  for (const range of sentenceRanges(text, 0, text.length, true)) {
    const sentence = text.slice(range.start, range.end);
    if (!isWholeSentence(sentence)) continue;
    const a = lineAt[range.start]!;
    const b = lineAt[range.end - 1]!;
    out.push({ text: sentence, provenance: { ...fileProv, location: commentLocation(path, a, b) } });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public entry
// ---------------------------------------------------------------------------

function fieldProvenance(context: BudgetedChangeContext, location: 'title' | 'description'): Provenance {
  return (
    context.change.provenance.find((p) => p.location === location) ?? { provider: 'github', location }
  );
}

export function extractCandidates(context: BudgetedChangeContext): ExtractResult {
  const raw: Raw[] = [];
  const { change } = context;

  const push = (text: string, provenance: Provenance, declared = false): void => {
    if (!declared && isNonClaimText(text)) return;
    raw.push({ text, provenance });
  };

  for (const claim of change.claims) {
    const text = claim.text.trim();
    if (text) push(text, claim.provenance, true);
  }
  // Declared section items are emitted before the title. The rest of the
  // description stays where the description has always been, after the title.
  let descProv: Provenance | undefined;
  let tagged: ProsePiece[] = [];
  if (change.description) {
    descProv = fieldProvenance(context, 'description');
    tagged = splitProseTagged(change.description);
    for (const piece of tagged) {
      if (!piece.declared) continue;
      push(piece.text, { ...descProv, location: DECLARED_CLAIMS_LOCATION }, true);
    }
  }
  if (change.title) {
    const prov = fieldProvenance(context, 'title');
    for (const text of splitProse(change.title)) push(text, prov);
  }
  if (descProv) {
    for (const piece of tagged) {
      if (piece.declared) continue;
      push(piece.text, descProv);
    }
  }
  for (const commit of change.commits) {
    for (const text of splitProse(commit.message)) push(text, commit.provenance);
  }
  for (const file of change.files) {
    if (isSkippedCommentPath(file.path)) continue;
    for (const para of commentParagraphs(commentLines(file))) {
      for (const cand of sentencesFromParagraph(file.path, file.provenance, para)) {
        push(cand.text, cand.provenance);
      }
    }
  }

  const seen = new Set<string>();
  const unique: Raw[] = [];
  for (const r of raw) {
    if (seen.has(r.text)) continue;
    seen.add(r.text);
    unique.push(r);
  }

  const capped = unique.length > CANDIDATE_CAP;
  const kept = capped ? unique.slice(0, CANDIDATE_CAP) : unique;
  const candidates = kept.map((r, i) => ({ id: `c${i + 1}`, text: r.text, provenance: r.provenance }));
  return capped
    ? { candidates, truncated: { file: '<candidates>', reason: 'candidate-cap' } }
    : { candidates };
}
