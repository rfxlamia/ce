<div align="center">

<img src="docs/img/logo-transparent.png" alt="Continuous Evidence logo" width="120">

# Contributing to Continuous Evidence

**Small, tested, well-scoped changes are the fastest way in.**

[![CI](https://github.com/rfxlamia/ce/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rfxlamia/ce/actions/workflows/ci.yml)
[![Node.js version](https://img.shields.io/node/v/continuous-evidence)](./packages/ce/package.json)
[![License: MIT](https://img.shields.io/github/license/rfxlamia/ce)](./LICENSE)

**[Setup](#1-set-up)** ·
**[Checks](#2-run-the-checks)** ·
**[Rules](#3-know-the-rules)** ·
**[Open a PR](#4-open-a-pull-request)** ·
**[Back to README](./README.md)**

</div>

> [!IMPORTANT]
> Milestone M4 is under a **feature freeze** ([ADR 0011](./docs/decisions/0011-feature-freeze-m4.md)).
> Defect fixes, tests and documentation are welcome. New Outcomes, runtime
> surfaces, questions, configuration keys, Action inputs and `run.json` fields
> are not.

## The path of a contribution

```mermaid
flowchart LR
  a["Open an issue"] --> b["Branch from main"] --> c["Change and test"] --> d["make check"] --> e["Open a PR"] --> f["Review and merge"]
  classDef step fill:#f1f5f9,stroke:#475569,color:#0f172a
  classDef gate fill:#fef9c3,stroke:#a16207,color:#713f12
  classDef result fill:#dcfce7,stroke:#15803d,color:#14532d
  class a,b,c,e step
  class d gate
  class f result
```

| I want to... | Start here |
| --- | --- |
| **Fix a bug** | Open an issue, then follow the [path above](#the-path-of-a-contribution) |
| **Improve the docs** | Edit the Markdown and send a PR. No code checks are needed beyond `npm test` for the README |
| **Understand the code first** | [Architecture](./docs/ARCHITECTURE.md) and the [specification](./SPEC.md) |
| **Find known weak spots** | [Technical assessment](./docs/TECHNICAL_ASSESSMENT.md) |

## 1. Set up

Requires Node.js 22.12 or newer and npm.

```sh
npm ci
npx playwright install chromium
npm run build
```

> [!TIP]
> On Windows, use WSL2. The `Makefile` targets use bash, and `target.start`
> stops the Subject through POSIX process groups. Native Windows is unverified.

## 2. Run the checks

| Goal | Command | Notes |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | `action/` typechecks with `--rootDir ..`, so edits in `packages/ce` can break it |
| All tests | `npm test` | Includes Chromium integration tests |
| Everything before a PR | `make check` | Typecheck, tests and smoke-pack |
| Rebuild the Action bundle | `npm run build:action` | Needed when `action/` or code it bundles changes |

Run a single test inside `packages/ce`:

```sh
npx vitest run src/outcome/resolve.test.ts
npx vitest run --project unit
npx vitest run -t "name of test"
```

<details>
<summary><strong>Generated files</strong>: regenerate, never hand-edit</summary>

| File | Command |
| --- | --- |
| `schemas/ce.schema.json` | `npm run generate:config-schema -w continuous-evidence` |
| `schemas/run.schema.json` | `npm run generate:run-schema -w continuous-evidence` |
| `packages/ce/src/jev/catalog.snapshot.json` | `npm run update:catalog-snapshot -w continuous-evidence` (only for an intended catalog change) |
| `packages/ce/src/evidence/report/fixtures/` | `npm run generate:report-fixtures -w continuous-evidence` |

</details>

## 3. Know the rules

| Rule | Why it exists |
| --- | --- |
| Only `outcome/resolve.ts` decides the Outcome | One place to audit. No classifier answer decides it |
| All Jev question text lives in `jev/catalog.ts`, and only `jev/` talks to Jev | The classifier boundary stays testable |
| Jev chooses among options and never generates text | Keeps Evidence inspectable |
| `examples/demo-app` knows nothing about CE (SPEC §4.5) | Verification stays non-invasive |
| Browser or app-spawning tests are named `*.integration.test.ts` or `*.e2e.test.ts` | Enforced by `src/test-layout.test.ts` |
| Tests use `jev/fake.ts`, never the real Jev | CI needs no API key |
| Secrets live in environment variables or a gitignored `.env` | Never commit a key |

Use the Core Terms from [SPEC §3.2](./SPEC.md) (Change, Subject, Claim, Check,
Assessment, Evidence) and the upper-case Outcomes `SKIPPED`, `EVIDENCED`,
`UNSUPPORTED` and `ERROR`. When a document disagrees with `SPEC.md`,
`SPEC.md` wins.

## 4. Open a pull request

- [ ] Branch from `main`, one area per PR
- [ ] No refactors mixed with fixes
- [ ] `make check` passes
- [ ] The description says what changed, shows evidence that it works, and says how easy it is to roll back

> [!WARNING]
> Do not run release commands (`make bump`, `tag`, `move-major`,
> `gh-release`). They push tags and publish to npm. Maintainers follow the
> [release runbook](./README.md#releasing).

## Where to read more

| Topic | Document |
| --- | --- |
| Architecture and module boundaries | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) |
| Running a demo | [docs/DEMO.md](./docs/DEMO.md) |
| Hackathon overview | [docs/HACKATHON.md](./docs/HACKATHON.md) |
| Decisions | [docs/decisions/](./docs/decisions/) |
