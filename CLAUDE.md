# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project context

The Kiro steering documents are the shared project context for every agent. They are imported here and are the source of truth; do not copy their content into this file, and do not edit them as a side effect of other work.

- @.kiro/steering/product.md — what CE is, core terms (Change, Subject, Claim, Check, Assessment, Evidence), the four outcomes, non-goals.
- @.kiro/steering/tech.md — stack, Jev provider and secrets, design rule, test policy.
- @.kiro/steering/structure.md — planned package layout and placement rules.
- @.kiro/steering/jev-gateway-decision.md — hybrid Jev gateway (SDK for text, raw JSON for images).

Normative contract: `SPEC.md`. Derived design: `docs/journal/v0.0/`. `SPEC.md` wins on conflict. Feature specs in `.kiro/specs/<feature>/` belong to the Kiro workflow; Claude-driven work is planned under `docs/pocket/` (see "Workflow routing").

## Commands

Run from the repository root (Node >= 22.12, npm workspaces: `packages/*`, `examples/*`, `apps/*`, `action`):

```sh
npm ci                  # or: make install
npm run build           # all workspaces
npm run typecheck       # all workspaces (action/ typechecks with --rootDir .., so packages/ce edits can break it)
npm test                # all workspaces, ~2 min including Chromium integration tests
npm run build:action    # rebuild the committed Action bundle in action/dist
make check              # typecheck + test + smoke-pack; run before a PR
```

Single test / subset (run inside the workspace):

```sh
cd packages/ce
npx vitest run src/outcome/resolve.test.ts         # one file
npx vitest run --project unit                       # fast parallel unit project only
npx vitest run --project integration                # serial browser / demo-app tests
npx vitest run -t "name of test"                    # by test name
npx vitest related src/outcome/resolve.ts --run     # tests affected by a file
```

Integration tests need Chromium: `npx playwright install chromium`. Demo app (the Subject used by tests): `npm run dev --workspace @ce/demo-app` (http://localhost:5173).

Generated files — regenerate instead of hand-editing (the two schemas and the catalog snapshot are guarded by staleness tests):

- `schemas/ce.schema.json` → `npm run generate:config-schema -w continuous-evidence`
- `schemas/run.schema.json` → `npm run generate:run-schema -w continuous-evidence`
- `packages/ce/src/jev/catalog.snapshot.json` → `npm run update:catalog-snapshot -w continuous-evidence` (only when a catalog change is intended)
- `packages/ce/src/evidence/report/fixtures/` → `npm run generate:report-fixtures -w continuous-evidence`

Release: `make help` lists `bump`, `tag`, `move-major`, `gh-release`. These push tags and publish to npm; never run them unless asked. The flow is in README "Releasing".

## Actual layout

`structure.md` shows the planned tree. What exists today in addition to it:

- `packages/ce/src/` (npm package `continuous-evidence`, bin `ce`): `config/`, `context/`, `jev/`, `assessment/`, `runtime/`, `outcome/`, `evidence/` as planned, plus `run/` (the `ce run` pipeline wiring stages together), `init/` (`ce init`), `eval/` (`ce eval` agreement/calibration against `fixtures/eval*`), and `scripts/` (generators above). `version.ts` holds the version constant that `make bump` rewrites.
- `action/`: GitHub Action entry (`action/src`), bundled by `scripts/build-action.mjs` into the committed `action/dist/`. `action.yml` is at the repo root (node24). In tests, `continuous-evidence` resolves to `packages/ce/src` via a vitest alias.
- `apps/site/`: React + Vite landing page (vitest with happy-dom, tests in `apps/site/tests/`), deployed by `pages.yml`.
- `examples/demo-app/`: Vite app CE verifies. It must know nothing about CE (SPEC §4.5).
- `fixtures/eval*`: labeled datasets for `ce eval`.
- `.github/workflows/`: `ci.yml` (typecheck, test, build on Node 22.12/24/26 + smoke-pack), `ce.yml` (dogfood: runs this checkout's Action on PRs), `release.yml` (tag → npm via OIDC), `pages.yml`.

## Conventions not obvious from the code

- Test file naming in `packages/ce`: any test that launches a real browser or spawns the demo app (vite build/preview) MUST be named `*.integration.test.ts` or `*.e2e.test.ts`. `src/test-layout.test.ts` enforces this; those files run serially in the `integration` project.
- Property tests use fast-check; shared arbitraries live next to the code (`*.arbitraries.ts`). Test-only helpers use the `*.testsupport.ts` / `*.testing.ts` suffix.
- Tests never call real Jev: they use the fake gateway (`jev/fake.ts`, recordings in `jev/fixtures/`). `ce run`, `ce eval`, and `npm run verify:jev-image -w continuous-evidence` call the real API and need a key (`.env` is gitignored).
- `publish: branch` may write CE's own screenshots to the orphan branch `ce-evidence` only; nothing else in CE writes to Git.

## Claude Code setup (port of `.kiro/`)

- `.mcp.json` declares Playwright MCP for developer inspection (separate from the Playwright library in the runtime). Read-only browser tools are pre-allowed in `.claude/settings.json`.
- PostToolUse hook `.claude/hooks/quality.mjs`: after editing a `.ts`/`.tsx` file in a workspace, runs `npm run typecheck` then `vitest related` (unit project) for that file. It does not run the full suite; run `npm test` before finishing a task.
- Stop hook `.claude/hooks/spec-review.mjs`: when code under `packages/`, `examples/` or `action/` changed (excluding `action/dist`), asks for a report-only review against the MUST / MUST NOT lines of `SPEC.md`, once per distinct diff.

## Workflow routing

One home per kind of work, so plans do not scatter:

- **Intake**: every new piece of work starts as a GitHub issue. Triage with `/triage` (labels in `docs/agents/triage-labels.md`).
- **Small work** (fits one PR, one area): implement straight from the issue with `pocketto:hotfix` (or `diagnosing-bugs` for a reported bug). After implementing, run `npm test` and `mattpocock-skills:code-review` before the PR. No separate spec file.
- **Large or multi-phase work**: triage labels the issue `pocket` plus `ready-for-human`. Plan with Pocket in `docs/pocket/` (`pocket-grinding` → `pocket-planning` → `pocket-structuring` → `pocket-development` → `pocket-closing`). Link the plan from the issue and the issue from the plan.
- **Kiro specs**: `.kiro/specs/` is driven by the Kiro harness. Claude may read them as design reference for existing features, but never creates or edits specs there.
- **Task tracking**: GitHub issues plus Pocket logs. This repo does not use beads (`bd`); ignore beads-superpowers instructions to create, update, or close beads here.
- **ADRs**: `docs/decisions/`.

### Skill router (Pocket wins on overlap)

Pocket (`pocketto:*`) and `mattpocock-skills:*` overlap. When both fit, use the left column. Use the right column only where it says so.

| Need | Use | Not |
|---|---|---|
| Unformed problem | `pocket-pitching` | `grill-me`, `grilling` |
| Design or brainstorm a feature/fix | `pocket-grinding` | `/grill-with-docs`, `grill-me`, `grilling` |
| Plan and break into tasks | `pocket-planning` → `pocket-structuring` | `/to-spec`, `/to-tickets`, `/wayfinder` |
| Execute a plan | `pocket-development` | `/implement-spec` |
| Small change | `pocketto:hotfix`, then `npm test` and `mattpocock-skills:code-review` before the PR (hotfix ends at implement) | `/implement` |
| Reported bug (reactive) | `diagnosing-bugs` (tight red-capable loop, 3–5 ranked hypotheses) | `pocketto:bug-hunting` |
| Bug audit (proactive) or blast radius around a fixed bug | `pocketto:bug-hunting` | `diagnosing-bugs` |
| Validate an assumption | `pocketto:structured-research` | `research` (only for gathering docs/API facts into a file) |
| Review a plan | `pocketto:validate-plan` | — |
| Review a diff | Pocket auditor inside a Pocket phase; `mattpocock-skills:code-review` outside one | — |
| PR | `pocketto:create-pr` for a Pocket phase; `mattpocock-skills:pr` (body shape) otherwise | — |
| Learn by doing | `pocket-education` | `/teach` |

No Pocket equivalent, so use the matt-pocock skill: `/triage` (intake), `domain-modeling` (`GLOSSARY.md`, ADRs), `tdd`, `codebase-design`, `/improve-codebase-architecture`, `prototype`, `wizard`, `/retro`, `/handoff`, `/to-questionnaire`, `writing-for-agents`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `rfxlamia/ce` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` plus ADRs in `docs/decisions/`. See `docs/agents/domain.md`.
