# Workflow

Kiro and Claude Code share one workflow. This file is the Kiro view of the routing in `CLAUDE.md`. Skills live in `.kiro/skills/` (copies of the Pocket and mattpocock skills). Load one with `load_resource` using `skill::<name>`.

## Commands

Run from the repository root (Node >= 22.12, npm workspaces: `packages/*`, `examples/*`, `apps/*`, `action`):

```sh
npm ci
npm run build
npm run typecheck       # action/ typechecks with --rootDir .., so packages/ce edits can break it
npm test                # ~2 min including Chromium integration tests
npm run build:action    # rebuild committed Action bundle in action/dist
make check              # typecheck + test + smoke-pack; run before a PR
```

Single test, run inside `packages/ce`:

```sh
npx vitest run src/outcome/resolve.test.ts
npx vitest run --project unit
npx vitest run --project integration
npx vitest run -t "name of test"
npx vitest related src/outcome/resolve.ts --run
```

Integration tests need Chromium: `npx playwright install chromium`.

Generated files: regenerate, never hand-edit.

- `schemas/ce.schema.json`: `npm run generate:config-schema -w continuous-evidence`
- `schemas/run.schema.json`: `npm run generate:run-schema -w continuous-evidence`
- `packages/ce/src/jev/catalog.snapshot.json`: `npm run update:catalog-snapshot -w continuous-evidence` (only for an intended catalog change)
- `packages/ce/src/evidence/report/fixtures/`: `npm run generate:report-fixtures -w continuous-evidence`

Release commands (`make bump`, `tag`, `move-major`, `gh-release`) push tags and publish to npm. Never run them unless asked.

## Conventions

- Tests that launch a real browser or spawn the demo app MUST be named `*.integration.test.ts` or `*.e2e.test.ts` (enforced by `src/test-layout.test.ts`).
- Property tests use fast-check. Shared arbitraries: `*.arbitraries.ts`. Test helpers: `*.testsupport.ts` / `*.testing.ts`.
- Tests never call real Jev. They use `jev/fake.ts`. `ce run`, `ce eval` and `verify:jev-image` need a key (`.env` is gitignored).
- `examples/demo-app` must know nothing about CE (SPEC section 4.5).

## Work routing

- Intake: every piece of work starts as a GitHub issue (`rfxlamia/ce`, via `gh`). Triage with the `triage` skill. Labels: `docs/agents/triage-labels.md`.
- Small work (one PR, one area): `hotfix` from the issue (or `diagnosing-bugs` for a reported bug). Then run `npm test` and the `code-review` skill before the PR. No spec file.
- Large or multi-phase work: labeled `pocket` plus `ready-for-human`. Plan in `docs/pocket/` with `pocket-grinding`, `pocket-planning`, `pocket-structuring`, `pocket-development`, `pocket-closing`. Link plan and issue to each other.
- Kiro specs: `.kiro/specs/<feature>/` belongs to Kiro. Claude only reads them.
- Task tracking: GitHub issues plus Pocket logs. This repo does not use beads (`bd`).
- ADRs: `docs/decisions/`. Glossary: root `GLOSSARY.md` (`domain-modeling` skill).

## Skill router

| Need | Use |
|---|---|
| Unformed problem | `pocket-pitching` |
| Design or brainstorm a feature/fix | `pocket-grinding` |
| Plan and break into tasks | `pocket-planning`, then `pocket-structuring` |
| Execute a plan | `pocket-development` |
| Small change | `hotfix`, then `npm test` and `code-review` |
| Reported bug | `diagnosing-bugs` |
| Bug audit or blast radius | `bug-hunting` |
| Validate an assumption | `structured-research` |
| Review a plan | `validate-plan` |
| Review a diff | `code-review` (Pocket auditor inside a Pocket phase) |
| PR | `create-pr` for a Pocket phase, `pr` otherwise |
| Learn by doing | `pocket-education` |
| Intake | `triage` |
| Domain terms, ADRs | `domain-modeling` |
| Test-first work | `tdd` |
| Stress-test a plan or idea | `adversarial-review` |
| Release | `releasing` (only when asked) |

## Differences from Claude Code

- Skills are loaded with `load_resource`, not the Claude `Skill` tool. Where a skill says "Skill tool" or "Task", use `load_resource` and `invoke_sub_agent`.
- Skills that mention `CLAUDE.md` refer to the project guide. In Kiro the equivalent is the files in `.kiro/steering/`.
- Slash commands (`/triage`) do not exist. Ask for the skill by name.
- Hooks: `.kiro/hooks/quality-on-save.json` and `spec-review.json` replace the Claude hooks in `.claude/hooks`.
