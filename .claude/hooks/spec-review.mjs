#!/usr/bin/env node
// Stop hook: Claude Code port of .kiro/hooks/spec-review.json.
//
// When code under packages/, examples/, or action/ differs from HEAD, ask the
// agent to review the change against the MUST / MUST NOT lines of SPEC.md and
// to report findings only. To avoid repeating the review on every turn, the
// hook fires once per distinct working-tree state: it stores a hash of the diff
// and the untracked file list in the git directory and stays quiet while that
// hash is unchanged.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

const ROOT = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
const PATHS = ['packages', 'examples', 'action'];
// action/dist is a generated bundle; reviewing it against SPEC.md is noise.
const EXCLUDES = [':(exclude)action/dist'];

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch {
  process.exit(0);
}
if (input.stop_hook_active === true) process.exit(0);

const git = (args) => {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

const status = git(['status', '--porcelain', '--', ...PATHS, ...EXCLUDES]);
if (status === null || status.trim() === '') process.exit(0);

const diff = git(['diff', 'HEAD', '--', ...PATHS, ...EXCLUDES]) ?? '';
const hash = createHash('sha256').update(status).update('\0').update(diff).digest('hex');

const gitDirRaw = git(['rev-parse', '--git-dir'])?.trim();
const gitDir = gitDirRaw ? (isAbsolute(gitDirRaw) ? gitDirRaw : join(ROOT, gitDirRaw)) : null;
const stateFile = gitDir ? join(gitDir, 'claude-spec-review.hash') : null;
if (stateFile && existsSync(stateFile) && readFileSync(stateFile, 'utf8').trim() === hash) {
  process.exit(0);
}
if (stateFile) writeFileSync(stateFile, `${hash}\n`);

const reason = [
  'SPEC conformance review (Stop hook, port of .kiro/hooks/spec-review.json).',
  'Code under packages/, examples/, or action/ changed. Do the following and report findings only; do not edit any file:',
  '(1) Read SPEC.md and extract every line that contains the capitalized keyword MUST or MUST NOT, keeping the section number of each line.',
  '(2) Read the changed code: `git diff HEAD -- packages examples action` (ignore action/dist) plus untracked files under those directories.',
  '(3) Compare the changed code against each extracted MUST and MUST NOT line.',
  '(4) For each conflict, report the SPEC.md section number, the quoted requirement, the file path, and the line range of the conflicting code.',
  '(5) If you find no conflict, report that no conflict was found and list the SPEC.md sections you checked.',
  '(6) Treat SPEC.md as the authority over docs/journal/v0.0/; if the two disagree, follow SPEC.md.',
  '(7) Report findings only. Do not edit any file.',
].join('\n');

process.stdout.write(JSON.stringify({ decision: 'block', reason }));
process.exit(0);
