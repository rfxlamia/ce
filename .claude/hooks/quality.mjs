#!/usr/bin/env node
// PostToolUse hook (Edit|Write|MultiEdit): Claude Code port of
// .kiro/hooks/quality-on-save.json.
//
// When a TypeScript file under a workspace is edited, run the repository-wide
// typecheck and then the vitest tests related to that file in its workspace.
// The full `npm test` (about 2 minutes, with Chromium integration tests) is too
// slow to run after every edit, so this hook runs the related unit tests only.
// Run `npm test` or `make check` before a pull request.
//
// On failure it exits 2 and writes a summary to stderr, which Claude Code
// feeds back to the session. It never needs a Jev credential.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
const MAX_OUTPUT = 4000;

// Workspace directory -> extra vitest args for `vitest related`.
const WORKSPACES = [
  { dir: 'packages/ce', args: ['--project', 'unit'] },
  { dir: 'action', args: [] },
  { dir: 'apps/site', args: [] },
  { dir: 'examples/demo-app', args: null }, // no tests; typecheck only
];

let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch {
  process.exit(0);
}

const filePath = input?.tool_input?.file_path;
if (typeof filePath !== 'string' || !/\.tsx?$/.test(filePath)) process.exit(0);

const abs = isAbsolute(filePath) ? filePath : resolve(ROOT, filePath);
const rel = relative(ROOT, abs).split(sep).join('/');
if (rel.startsWith('..') || /(^|\/)(node_modules|dist)\//.test(rel)) process.exit(0);

const workspace = WORKSPACES.find((w) => rel.startsWith(`${w.dir}/`));
if (!workspace) process.exit(0);

const tail = (text) => (text.length > MAX_OUTPUT ? `...\n${text.slice(-MAX_OUTPUT)}` : text);
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, CI: '1' } });
  return { status: r.status ?? 1, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

const typecheck = run('npm', ['run', 'typecheck', '--silent'], ROOT);
if (typecheck.status !== 0) {
  process.stderr.write(`Typecheck failed after editing ${rel}:\n${tail(typecheck.output)}\n`);
  process.exit(2);
}

if (workspace.args) {
  const wsDir = join(ROOT, workspace.dir);
  const wsRel = relative(wsDir, abs);
  const tests = run(
    'npx',
    ['vitest', 'related', wsRel, '--run', '--passWithNoTests', ...workspace.args],
    wsDir,
  );
  if (tests.status !== 0) {
    process.stderr.write(
      `Related tests failed in ${workspace.dir} after editing ${rel}:\n${tail(tests.output)}\n`,
    );
    process.exit(2);
  }
}

process.exit(0);
