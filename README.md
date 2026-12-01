<div align="center">

<img src="docs/img/logo-transparent.png" alt="Continuous Evidence logo: the letters CE in blue rounded lettering above the words 'continuous evidence'" width="160">

# Continuous Evidence

**Runtime evidence for the changes your tests don't cover.**

Continuous Evidence (CE) decides whether a Change needs additional runtime
proof and, when it does, drives a real browser to produce screenshots and a
report you can inspect.

[![CI](https://github.com/rfxlamia/ce/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rfxlamia/ce/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/continuous-evidence)](https://www.npmjs.com/package/continuous-evidence)
[![License: MIT](https://img.shields.io/github/license/rfxlamia/ce)](./LICENSE)
[![Node.js version](https://img.shields.io/node/v/continuous-evidence)](./packages/ce/package.json)

**[See the sample report](https://rfxlamia.github.io/ce/sample-report/)** ·
**[Live demo app](https://rfxlamia.github.io/ce/demo/)** ·
**[Project site](https://rfxlamia.github.io/ce/)** ·
**[npm package](https://www.npmjs.com/package/continuous-evidence)** ·
**[Documentation](#documentation)**

</div>

| Release | Runtime surface | Outcomes | Live runs need |
| :---: | :---: | :---: | :---: |
| `0.1.1` on npm, Action `@v0` | `browser_ui` (Chromium) | `SKIPPED` · `EVIDENCED` · `UNSUPPORTED` · `ERROR` | Node.js 22.12+ and a Jev API key |

> [!IMPORTANT]
> The public sample report is a **replay**. The browser run is real (Chromium
> against the built demo app), but the classifier answers are scripted or
> recorded, not a live Jev run. See [Project evidence](#project-evidence).

### Start here

| I want to... | Go to |
| --- | --- |
| **See it work in a minute** | [Sample report](https://rfxlamia.github.io/ce/sample-report/) (recorded) and [demo app](https://rfxlamia.github.io/ce/demo/) |
| **Understand the idea** | [The problem](#the-problem), then [How it works](#how-it-works) |
| **Judge the engineering** | [Hackathon overview](./docs/HACKATHON.md), [How Kiro was used](./docs/KIRO.md), [Architecture](./docs/ARCHITECTURE.md), [Technical assessment](./docs/TECHNICAL_ASSESSMENT.md) |
| **Run it on my project** | [Try it without an API key](#try-it-without-an-api-key), [Quick start](#quick-start), [GitHub Action](#github-action) |
| **Know what it cannot do yet** | [Known limitations](#known-limitations) |

Read [`SPEC.md`](./SPEC.md) for the full v0 specification.
Milestone 4 feature freeze: [`docs/decisions/0011-feature-freeze-m4.md`](./docs/decisions/0011-feature-freeze-m4.md).

## What is Continuous Evidence?

A pull request can pass every automated Check and still leave one question
open: does the changed feature work when someone runs the app? CE reads what
already describes the Change (the diff, the pull request text, commit
messages, test results) and asks whether the passing Checks really show the
Change working. If they do, CE steps aside. If they do not, CE opens the app
in a browser, tries the behavior, and saves what it saw.

Technically, CE is a Node.js CLI and a GitHub Action over one pipeline:
config, context, assessment, capability runtime, evidence bundle. A hosted
classifier (Jev) answers bounded questions with probabilities. Deterministic
code combines them and resolves exactly one of four Outcomes: `SKIPPED`,
`EVIDENCED`, `UNSUPPORTED` or `ERROR` ([SPEC §7.1](./SPEC.md)).

<details>
<summary><strong>Core terms</strong> (SPEC §3.2), used the same way in every document</summary>

| Term | Meaning |
| --- | --- |
| **Change** | The software change that is the reason verification is performed. |
| **Subject** | The software, component or runtime behavior that is observed. |
| **Claim** | A statement about the behavior expected from the Change. |
| **Check** | A verification that already exists, such as unit tests, integration tests or builds. |
| **Assessment** | The determination of whether the Change requires additional runtime Evidence. "Not required" is a valid result. |
| **Evidence** | Proof obtained from runtime observation that can be inspected to evaluate a Claim. It is the primary CE output. |

</details>

## The problem

Imagine a Change that touches a dropdown and the modal that contains it. The
build passes and the unit tests pass, but none of them renders the dropdown
open inside the modal, so none of them shows whether the list is visible or
clipped. [SPEC §3.4](./SPEC.md) describes exactly this case.

| Term | In this example |
| --- | --- |
| **Change** | A pull request that touches a dropdown and its modal |
| **Subject** | The Settings modal in the running app |
| **Claim** | The dropdown list is fully visible inside the modal |
| **Check** | Build and unit tests pass, but none renders the open dropdown |
| **Assessment** | Existing Checks are inadequate, so runtime Evidence is warranted |
| **Evidence** | Screenshots and a step timeline from a real browser |

[`examples/demo-app`](./examples/demo-app) reproduces it. Its Settings modal
has two dropdowns: the theme list flows inside the modal, while the language
list is positioned below a container with `overflow: hidden`, so it is clipped
by design. A passing build and passing unit tests do not show which of the two
a user sees.

The opposite case is just as real. A calculation Change that deterministic
tests already cover may need nothing more, and `SKIPPED` is a valid result
([SPEC §3.4](./SPEC.md)). Verifying every Change by hand is inefficient, and
running a general-purpose agent on every Change adds cost, latency and
complexity ([SPEC §1.2](./SPEC.md)).

This is an illustration from the specification and the demo app. It is not a
measurement of how often the gap occurs.

## The solution

CE fills the gap selectively, and it complements the verification you already
have.

| 1. Assess | 2. Run only if needed | 3. Record |
| --- | --- | --- |
| Read the Change and existing Check results. Decide whether runtime Evidence is warranted. | Drive Chromium through a bounded loop, only when a capability covers the surface. | Write `run.json`, `report.html` and screenshots that anyone can inspect. |

In detail:

- It **assesses** the Change first: is runtime Evidence warranted, given the
  Claims and the existing Checks?
- It **runs a browser only when needed** and when a capability exists for the
  surface the Change affects. In v0 that surface is `browser_ui`.
- It **does not replace** builds, unit tests, integration tests or
  deployments ([SPEC §4.4](./SPEC.md)). It reads Check results (JUnit XML and
  test-file patches in the diff) so it does not repeat what they already show.
- It is **advisory by default**: the exit code is 0 unless `output.fail-on`
  lists the condition.

| Outcome | Meaning | Default exit code | Written to the run directory |
| --- | --- | --- | --- |
| `SKIPPED` | The Assessment found that additional Evidence is not required. | 0 | `run.json`, `report.html`, no screenshots |
| `EVIDENCED` | Runtime Evidence was collected. The final state is `reached` or `not_reached`. | 0 (3 for `not_reached` when `output.fail-on` lists `evidenced-not-reached`) | `run.json`, `report.html`, screenshots, step timeline |
| `UNSUPPORTED` | Evidence was required, but no capability covers the dominant surface. | 0 (2 when `output.fail-on` lists `unsupported`) | `run.json`, `report.html`, no screenshots |
| `ERROR` | The CE process failed to complete. | 1 | A minimal bundle |

`EVIDENCED` means Evidence was collected. It does not mean the Claim is proven
([SPEC §5.6](./SPEC.md)).

## How it works

```mermaid
flowchart TD
  chg["Change: diff, pull request text, commits, declared Claims"] --> ctx["Context: redact, budget, Claim candidates"]
  chk["Existing Checks: JUnit results, test-file patches"] --> ctx
  ctx --> asm["Assessment: Jev probabilities and deterministic thresholds"]
  asm --> req{"Evidence required?"}
  req -- "no" --> res
  req -- "yes" --> cap{"Capability for the dominant surface?"}
  cap -- "no" --> res
  cap -- "yes: browser_ui" --> rt["Runtime: bounded observe, decide, execute loop"]
  rt --> res
  err["Failure in any stage (StageError)"] --> res
  res["resolveOutcome in outcome/resolve.ts"] --> out["SKIPPED, EVIDENCED, UNSUPPORTED or ERROR"]
  out --> bun["Evidence bundle: run.json, report.html, screenshots"]
  classDef input fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a
  classDef step fill:#f1f5f9,stroke:#475569,color:#0f172a
  classDef gate fill:#fef9c3,stroke:#a16207,color:#713f12
  classDef decider fill:#e0e7ff,stroke:#4338ca,color:#1e1b4b
  classDef result fill:#dcfce7,stroke:#15803d,color:#14532d
  classDef failure fill:#fee2e2,stroke:#b91c1c,color:#7f1d1d
  class chg,chk input
  class ctx,asm,rt step
  class req,cap gate
  class res decider
  class out,bun result
  class err failure
```

| Stage | What it does | Module |
| --- | --- | --- |
| Config | Loads and validates `ce.yml` | [`config/`](./packages/ce/src/config) |
| Context | Redacts, budgets and splits the Change into Claim candidates | [`context/`](./packages/ce/src/context) |
| Assessment | Scores Claims against Checks with Jev, applies thresholds | [`assessment/`](./packages/ce/src/assessment) |
| Runtime | Bounded observe, decide, execute loop in Chromium | [`runtime/`](./packages/ce/src/runtime) |
| Outcome | Resolves exactly one Outcome in code | [`outcome/`](./packages/ce/src/outcome) |
| Evidence | Writes `run.json`, `report.html`, summaries | [`evidence/`](./packages/ce/src/evidence) |

The classifier never decides the Outcome. It returns probabilities, and
[`resolveOutcome`](./packages/ce/src/outcome/resolve.ts) applies eight ordered
rules in code. A failure in any stage becomes an `ERROR` with a minimal bundle
instead of an unhandled exception. Details are in
[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

## Architecture at a glance

```mermaid
flowchart LR
  user["Developer or CI"] --> cli["ce CLI (packages/ce)"]
  gha["GitHub Action (action/)"] -- "spawns the bundled CLI" --> cli
  cli --> pipe["run(): config, context, assessment, runtime, evidence"]
  pipe -- "bounded questions" --> jev[("Jev classifier via OpenRouter")]
  pipe --> chr["Chromium via Playwright"] --> subj["Subject: your web app"]
  pipe --> out[("Run directory: run.json, report.html, screenshots")]
  gha --> gh[("GitHub: artifact, PR comment, optional ce-evidence branch")]
  classDef actor fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a
  classDef core fill:#f1f5f9,stroke:#475569,color:#0f172a
  classDef external fill:#fef3c7,stroke:#b45309,color:#78350f
  classDef store fill:#dcfce7,stroke:#15803d,color:#14532d
  class user,gha actor
  class cli,pipe core
  class jev,chr,subj external
  class out,gh store
```

| Layer | Technology |
| --- | --- |
| Language and runtime | TypeScript on Node.js 22.12 or newer |
| Packaging | npm workspaces |
| Browser | Playwright, Chromium only |
| Configuration | zod schemas, generated JSON Schema |
| Tests | vitest and fast-check |
| Classifier | Jev, reached through OpenRouter |

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the component diagram,
the sequence of a run and the security boundaries.

## Why Continuous Evidence is different

| Differentiator | What it means |
| --- | --- |
| **Context-aware Assessment** | CE uses the Change itself and the existing Check results. It needs no special metadata, and Claims can come from the pull request description or a `Claims` section ([ADR 0002](./docs/decisions/0002-declared-claims-section.md)). |
| **Evidence only when warranted** | This is the design objective, and `SKIPPED` is a first-class result. Whether the Assessment achieves it on real pull requests is not yet demonstrated: see [Known limitations](#known-limitations). |
| **Bounded runtime actions** | The loop chooses among options built from elements it observed, refuses anything outside the target origin (including redirects), fills fields only from configured fixture keys, and stops after a step or time budget (12 steps and 90 seconds by default). |
| **Classifier decisions are separate from Outcomes** | Jev chooses among options and never writes text. Only `outcome/resolve.ts` may produce an Outcome, and architecture tests enforce that rule. |
| **Inspectable Evidence** | Each run writes `run.json` (schema version 3, with a published JSON Schema), a self-contained `report.html`, screenshots and a call log that holds hashes and probabilities, not state text. |
| **Safeguards enforced by tests** | Module boundaries, the single Outcome decider and the rule that `run()` never throws are checked in CI. |

### What CE does, and what Jev does

| CE (deterministic code) | Jev (hosted classifier) |
| --- | --- |
| Context resolution, redaction and budgeting | Whether a candidate is a behavior Claim |
| Claim candidate extraction without generating text | Whether it is observable at runtime |
| Deterministic threshold combination | Whether existing Checks are adequate |
| Bounded runtime and its action guards | Which surface the Claim affects |
| Outcome resolution | Which option moves the page toward the Claim |
| Evidence bundle, report and PR comment | Whether the final state was reached |
| Secret handling and architecture checks | |

A neutral comparison with automated tests, full E2E suites, visual regression
and general-purpose AI browser agents is in
[docs/HACKATHON.md](./docs/HACKATHON.md#differentiation-matrix).

## Project evidence

Verified on 2026-12-01.

| Evidence | Where | Nature |
| --- | --- | --- |
| Project site | [rfxlamia.github.io/ce](https://rfxlamia.github.io/ce/) | Live landing page |
| Demo app | [rfxlamia.github.io/ce/demo](https://rfxlamia.github.io/ce/demo/) | Live. Built from `examples/demo-app`, the Subject used by the sample report |
| Sample report | [rfxlamia.github.io/ce/sample-report](https://rfxlamia.github.io/ce/sample-report/) | **Recorded** classifier answers with a real Chromium run, generated by [`generate-sample-report.ts`](./packages/ce/src/sample-report/generate-sample-report.ts) |
| npm package | [continuous-evidence](https://www.npmjs.com/package/continuous-evidence) | Version 0.1.1 is `latest`. Published from GitHub Actions with a provenance attestation |
| Release | [v0.1.1](https://github.com/rfxlamia/ce/releases/tag/v0.1.1) | Tagged release. The `v0` Action tag points to the same commit |
| CI | [ci.yml runs](https://github.com/rfxlamia/ce/actions/workflows/ci.yml) | Linux, Node 22.12.0, 24.x and 26.x, plus a tarball smoke test. The badge above shows the current state |
| Dogfooding | [`.github/workflows/ce.yml`](./.github/workflows/ce.yml) | The Action runs on this repository's pull requests. Example: the `EVIDENCED` [comment on pull request #99](https://github.com/rfxlamia/ce/pull/99#issuecomment-7305214871) (2026-12-01 08:21 UTC), shown below. The screenshot is the lasting record, because a bot comment can be edited or deleted |
| Demo video run | [`docs/demo-video/`](./docs/demo-video/) | **Live** run from 2026-12-01 shown in the demo video: `run.json`, offline report, screenshots and the pull request event. The Subject is a staged app that is not in this repository |
| Evaluation records | [`docs/journal/v0.0/`](./docs/journal/v0.0/) | Historical measurements with stated limits. See [Known limitations](#known-limitations) |

### A CE comment on a real pull request

<img src="docs/img/screenshot-readme.png" width="720" alt="CE bot comment on pull request 99. It reads Outcome: EVIDENCED, lists the Claims taken from the pull request, says the final state was reached after 1 step and that the evidence is for inspection and is not a verdict, and ends with the final screenshot of the project site.">

The comment lists the Claims CE read from the pull request, the reason for
the Outcome, and the final screenshot. It says the Evidence is for inspection
and is not a verdict.

### What the sample report shows

```mermaid
flowchart LR
  s1["Step 1: click Open settings"] --> s2["Step 2: click Choose theme"] --> s3["Step 3: done, not executed. Stop reason: reached"]
  classDef step fill:#f1f5f9,stroke:#475569,color:#0f172a
  classDef result fill:#dcfce7,stroke:#15803d,color:#14532d
  class s1,s2 step
  class s3 result
```

| Item | Recorded value |
| --- | --- |
| Outcome | `EVIDENCED` |
| Claim c1 | "the theme dropdown is fully visible inside the settings modal" |
| `runtime_observable` | 0.95 |
| `checks_adequate` | 0.05 |
| `state_reached` | 0.93 |

These numbers are recorded answers, not a live measurement.

> [!NOTE]
> **Recorded versus live.** In the sample report, the Assessment answers are
> scripted stubs, the step decisions replay recordings of earlier Jev answers,
> and the final-image answers are fixed test values. The page itself says it
> is not a live Jev run. A live run needs an API key; see
> [docs/DEMO.md](./docs/DEMO.md), Path B.

## Try it without an API key

> [!TIP]
> Steps 1 and 2 need only a browser. Step 3 needs Node.js but no API key.

1. Open the [sample report](https://rfxlamia.github.io/ce/sample-report/). It
   shows the Outcome, the Claim, the Assessment numbers, the step timeline with
   the alternatives considered, the final screenshot and the raw `run.json`.
2. Open the [demo app](https://rfxlamia.github.io/ce/demo/) to see the Subject
   that the report describes.
3. To regenerate the sample report on your machine, or to run the `SKIPPED`
   and `UNSUPPORTED` scenarios, follow Path A in
   [docs/DEMO.md](./docs/DEMO.md). Those commands read no API key.

## Quick start

CE requires Node.js 22.12 or newer. Install it in your project and run the
setup command:

```sh
npm i -D continuous-evidence
npx ce init
```

Set `OPENROUTER_API_KEY` in your shell, or in a `.env` file that you never
commit. Then install the Chromium browser and run CE:

```sh
npx playwright install chromium
npx ce run
```

Other ways to start:

```sh
npm i -g continuous-evidence && ce init
```

```sh
npx continuous-evidence init
```

> **Warning:** bare `npx ce` without the package installed resolves to the
> unrelated `ce` package on npm, not to CE. Install `continuous-evidence`
> first, as shown above, or run `npx continuous-evidence <command>`.

For a guided walkthrough, including a path that needs no API key, see
[docs/DEMO.md](./docs/DEMO.md).

## Status

Last verified on 2026-12-01 against the repository, the npm registry and the
public GitHub pages.

| Fact | Status |
| --- | --- |
| **Package** | `continuous-evidence` **0.1.1** is the `latest` version on npm. Published from GitHub Actions through trusted publishing, with a provenance attestation. |
| **GitHub Action** | `rfxlamia/ce@v0`. The `v0` tag points to the same commit as the `v0.1.1` release. |
| **Public site and demo** | Deployed with GitHub Pages ([`pages.yml`](./.github/workflows/pages.yml)). |
| **Scope** | Browser-first v0. `browser_ui` is the only supported runtime surface ([SPEC §5](./SPEC.md)). |
| **Feature freeze** | Milestone M4 is under the freeze recorded in [ADR 0011](./docs/decisions/0011-feature-freeze-m4.md). Defect fixes, tests and documentation are allowed; new Outcomes, surfaces, questions, configuration keys, Action inputs and `run.json` fields are not. |
| **Specification** | SPEC v0.1. Its section 2 (Terminology) is still a placeholder, and the Core Terms are defined in section 3.2. |

Component status:


| Area | Status | Notes |
| --- | --- | --- |
| `ce run`, `ce init`, `ce eval`, programmatic `run()` | Implemented | [`packages/ce/src/cli.ts`](./packages/ce/src/cli.ts) |
| `ce.yml` configuration with a JSON Schema | Implemented | [`schemas/ce.schema.json`](./schemas/ce.schema.json) |
| `run.json` evidence record with a JSON Schema | Implemented | [`schemas/run.schema.json`](./schemas/run.schema.json) |
| Offline `report.html` | Implemented | Self-contained, loads no network resource |
| GitHub Action: PR comment, artifact, outputs | Implemented | [GitHub Action](#github-action) |
| Opt-in screenshot publishing (`publish: branch`) | Implemented, opt-in | Rendering in private repositories is unverified |
| Chromium capability for `browser_ui` | Implemented | The only runtime surface in v0 |
| Direct `typesafe` classifier provider | Experimental | Unverified ([issue #25](https://github.com/rfxlamia/ce/issues/25)) |
| Selectivity of the Assessment on real pull requests | Under measurement | See [Known limitations](#known-limitations) |
| Sign-in before the loop starts | Planned, open issue | [#65](https://github.com/rfxlamia/ce/issues/65) |
| Structured JSON state for classifier requests | Planned, open issue | [#32](https://github.com/rfxlamia/ce/issues/32) |
| Additional classifier providers | Planned, open issues | [#90](https://github.com/rfxlamia/ce/issues/90), [#95](https://github.com/rfxlamia/ce/issues/95) |
| Other runtime surfaces (HTTP API, CLI, native) | Planned | A v0 limitation, not a statement that those Changes need no Evidence (SPEC §5.5) |

Open issues are proposals, not commitments. No dates are promised.

## Known limitations

> [!WARNING]
> Read this section before relying on CE. The most important item is that
> selectivity (evidence only when warranted) is **not yet demonstrated** on
> real pull requests.

| Limitation | Detail |
| --- | --- |
| **One runtime surface** | Only `browser_ui` (Chromium through Playwright) is supported. When Evidence is required for a Change whose dominant surface is something else, the Outcome is `UNSUPPORTED` (SPEC §5.5). |
| **External classifier required** | Live runs need Jev through OpenRouter and an `OPENROUTER_API_KEY`. v0 has no keyless mode. The direct `typesafe` provider is unverified. Images travel through a separate JSON transport because the SDK sends them as multipart, which OpenRouter rejects; the exit plan is documented in [`jev/gateway.ts`](./packages/ce/src/jev/gateway.ts). |
| **Selectivity is not yet demonstrated** | Historical records from 2026-11-26 ([`eval-calibration-precision.md`](./docs/journal/v0.0/eval-calibration-precision.md), 30 pull requests, one repeat, one repository) show documentation, CI and lockfile changes ending `SKIPPED` 10 of 10 times, but pull requests that change application source ending `SKIPPED` 1 of 20 times, with 90 of 93 Claims flagged. The earlier [troupe record](./docs/journal/v0.0/eval-calibration-troupe.md) flagged about 85% of all Claims. These records pre-date the work tracked in issues #38 (uncertainty band, [ADR 0006](./docs/decisions/0006-flip-capable-uncertainty-band.md)) and #39 (Check input), so they are not a statement about the current build. Re-measurement is pending and the default thresholds are unchanged. |
| **Existing-Check input is limited** | CE judges whether Checks cover a Claim from JUnit test names and test-file patches in the diff only. See [CI requirements](#ci-requirements). |
| **`EVIDENCED` is not proof** | It records that Evidence was collected. The final state may be `not_reached`, and the default exit code stays 0 unless `output.fail-on` says otherwise. |
| **Requirements for live runs** | Node.js 22.12 or newer, Chromium (`npx playwright install chromium`) and a Jev API key. |
| **Environments** | CI runs on Linux (Ubuntu) only. macOS and Windows have no automated coverage. The `target.start` mode stops the Subject through POSIX process groups, so behavior on native Windows is unverified. WSL2 is a reasonable choice for contributors. |
| **No sign-in flows** | The loop starts from the configured URL ([#65](https://github.com/rfxlamia/ce/issues/65)). |
| **Runtime judgments can be wrong** | The classifier reads page structure, visible text and one final screenshot. ADRs [0003](./docs/decisions/0003-page-text-in-decision-state.md), [0004](./docs/decisions/0004-final-image-on-start-page.md), [0008](./docs/decisions/0008-blank-first-page-error.md), [0009](./docs/decisions/0009-final-image-signal-wins.md) and [0010](./docs/decisions/0010-no-progress-stop.md) record failures found while CE ran on this repository and the changes that followed. |
| **Recorded sample** | The public sample report is a replay (see [Project evidence](#project-evidence)). |
| **Published screenshots are permanent** | See the warning under [Publishing screenshots](#publishing-screenshots-publish-branch). |
| **Security boundaries** | Read the `pull_request_target` warning under [CI requirements](#ci-requirements) and [docs/TECHNICAL_ASSESSMENT.md](./docs/TECHNICAL_ASSESSMENT.md) for the full list of open findings. |

## Built with Kiro

CE was built with Kiro IDE and Kiro CLI, from specs, steering and hooks that
are committed in [`.kiro/`](./.kiro/):

- 17 specs in [`.kiro/specs/`](./.kiro/specs/), each with requirements, a
  design with numbered correctness properties, and a task list.
- 5 steering files in [`.kiro/steering/`](./.kiro/steering/), whose placement
  rules are also enforced by architecture tests.
- 2 agent hooks in [`.kiro/hooks/`](./.kiro/hooks/): typecheck and tests on
  save, and a review of each change against the `MUST` lines of `SPEC.md` when
  the agent stops.
- Playwright MCP in [`.kiro/settings/mcp.json`](./.kiro/settings/mcp.json).
- 129 property test files with fast-check.

The full write-up, including what Claude Code did and which skills are
copies of existing work, is in [docs/KIRO.md](./docs/KIRO.md).

## Documentation

| Document | Audience | Purpose |
| --- | --- | --- |
| [docs/HACKATHON.md](./docs/HACKATHON.md) | Judges, reviewers | Submission overview, innovation, differentiation matrix, FAQ |
| [docs/DEMO.md](./docs/DEMO.md) | Judges, evaluators | Reproducible demonstration: no-key path, live path, the demo video |
| [docs/KIRO.md](./docs/KIRO.md) | Judges | How Kiro was used: specs, steering, hooks, MCP, property-based tests, and what other tools did |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Engineers, contributors | System context, components, workflow, security boundaries, extensibility |
| [docs/TECHNICAL_ASSESSMENT.md](./docs/TECHNICAL_ASSESSMENT.md) | Engineers, security reviewers | Findings, risks and their current status |
| [SPEC.md](./SPEC.md) | Everyone | Normative specification v0.1 |
| [docs/decisions/](./docs/decisions/) | Contributors | Architecture decision records (0001 to 0011) |
| [docs/journal/v0.0/](./docs/journal/v0.0/) | Contributors | Design, requirements and evaluation records |
| [.kiro/specs/](./.kiro/specs/) | Contributors | Feature specifications driven by Kiro |
| [Releasing](#releasing) | Maintainers | Maintainer runbook |

## Repository layout

```
ce/
├── SPEC.md              # Continuous Evidence SPEC v0.1 (normative)
├── packages/ce/         # continuous-evidence: core + CLI (TypeScript, Node.js)
├── action/              # GitHub Action source; the bundle is committed in action/dist
├── action.yml           # GitHub Action metadata (node24)
├── apps/site/           # React landing page, deployed with GitHub Pages
├── examples/demo-app/   # Minimal web app used as the Subject (knows nothing about CE)
├── schemas/             # Generated JSON Schemas for ce.yml and run.json
├── fixtures/            # Labelled datasets for `ce eval`
├── docs/                # Guides, ADRs, engineering journal, plans
├── scripts/             # Build, packaging and release helpers
├── spike/               # Early experiments with Jev providers
└── .kiro/               # Kiro steering, hooks, settings and specifications
```

The monorepo uses plain npm workspaces, with no build orchestration framework.
The demo app is deliberately independent of CE to keep verification
non-invasive (SPEC.md §4.5).

## Development

```bash
npm install
npm run build        # build all workspaces
npm run typecheck    # typecheck all workspaces
```

Run the demo app:

```bash
npm run dev --workspace @ce/demo-app   # serves http://localhost:5173
```

Build the CE CLI and check its version:

```bash
npm run build --workspace continuous-evidence
npx ce --version
```

Inside the workspace, `npx ce` runs the local build. To use CE in your own
project, follow [Quick start](#quick-start).

## CI requirements

CE reads the Change from Git, so the CI checkout must contain the history
of the base branch.

- **`fetch-depth: 0`**: set it on `actions/checkout`. Without it the base
  ref and the merge base may not exist, and the Git provider reports
  `base-unresolved` or `merge-base-missing`.

  ```yaml
  - uses: actions/checkout@v4
    with:
      fetch-depth: 0
  ```

- **`pull_request_target`**: this event checks out the base branch by
  default, so the pull request head commit is not in the repository and the
  diff is empty. Check out the head commit explicitly, with full history:

  ```yaml
  - uses: actions/checkout@v4
    with:
      ref: ${{ github.event.pull_request.head.sha }}
      fetch-depth: 0
  ```

  If the workflow does not do this, the run records the Git provider as
  `used` with the reason `head-missing`. That reason marks a run whose diff
  was taken from the wrong commit.

> [!WARNING]
> **`pull_request_target` runs with privileges. Do not combine it with
> pull request code.**
>
> - The event runs in the context of the base repository. The job can receive
>   repository secrets and a token that may have write permissions, even for
>   a pull request from a fork.
> - Checking out the pull request head commit, as shown above, and then
>   running anything from it lets the pull request author execute code with
>   those privileges. Install scripts (`npm ci`), `npm run` scripts, test code,
>   a `ce.yml` or `.env` file from the checkout, and the `target-start` command
>   all count. GitHub's security guidance calls this the "pwn request" pattern.
> - CE reads its configuration from the working directory, loads a `.env` file
>   there when it runs as a CLI, and starts the Subject through a shell. In
>   this setup, treat CE as a program that runs untrusted code.
> - Setting `persist-credentials: false` on `actions/checkout` removes one
>   place where a token can be read. It does not make the pattern safe:
>   secrets in step environments, tokens passed as inputs, and caches stay
>   reachable.
> - Prefer the `pull_request` event. For pull requests from forks, GitHub
>   withholds secrets and gives a read-only token, so CE has no classifier key
>   and cannot post a comment there. This repository's own workflow reports
>   that CE did not run on forks instead of switching to
>   `pull_request_target`.
> - If a privileged workflow is unavoidable, do not run pull request code in
>   it. Run untrusted code in an unprivileged workflow, pass validated data as
>   artifacts, and let a separate privileged `workflow_run` workflow consume
>   only that data. Protected environments with required reviewers add a human
>   gate.
> - The sample workflows in this README use version tags and default checkout
>   credentials for brevity. In your own workflows, pin actions to full commit
>   SHAs and set `persist-credentials: false`. This repository's workflows do
>   both.
>
> See GitHub Security Lab, [Preventing pwn requests](https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/).

- **`context.checks`** (JUnit XML): the value must be a path or glob
  relative to the working directory. An absolute path, such as
  `${{ github.workspace }}/reports/junit.xml`, or a path with a `..`
  segment is rejected, the JUnit provider is recorded as `unavailable` with
  the reason `source-malformed`, and no file is read. Write
  `reports/junit.xml` or `reports/**/*.xml` instead.

  Known limitation: CE judges whether the existing Checks already cover a
  Claim from two inputs only, the JUnit test case names and the test file
  patches in the diff. It does not read test source outside the diff or
  coverage data. Without `context.checks`, CE has no test names, so it
  usually finds the Checks not adequate and collects Evidence for more
  Claims. Run your tests with a JUnit reporter (for example
  `vitest --reporter=junit --outputFile=reports/junit.xml`) and pass that
  file before CE runs. A test name that states the behavior, such as
  `returns 429 after 100 requests in one minute`, gives CE the most
  signal.

## GitHub Action

The Action runs CE on a pull request and posts one evidence comment. Copy
this workflow to `.github/workflows/ce.yml`:

```yaml
name: CE
on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

jobs:
  evidence:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - uses: rfxlamia/ce@v0
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
        with:
          target-start: npm run dev
          target-ready-path: /
```

To test an app that is already running, use `target-url` instead of
`target-start`. Store the key as a repository secret named
`OPENROUTER_API_KEY`. Reference it only through `${{ secrets.* }}`, never
write its value in a file. For `pull_request_target`, see the checkout rule in
[CI requirements](#ci-requirements).

### Permissions

| `publish` | `permissions` |
| --- | --- |
| `none` (default) | `contents: read` and `pull-requests: write` (to create or update the comment) |
| `branch` | `contents: write` (to push the `ce-evidence` branch) and `pull-requests: write` |

### Inputs

Every input is optional. An empty value means the `ce.yml` value or the CE
default applies. List inputs are split at `,`.

| Input | Default | Meaning |
| --- | --- | --- |
| `target-url` | `''` | `target.url`: URL of the running Subject. |
| `target-start` | `''` | `target.start`: command that starts the Subject. |
| `target-ready-path` | `''` | `target.ready.path`: path polled until the Subject is ready. |
| `target-ready-timeout` | `''` | `target.ready.timeout`: readiness timeout. |
| `target-routes` | `''` | `target.routes`: comma-separated routes. |
| `context-base` | `''` | `context.base`: Git base ref. |
| `context-include` | `''` | `context.include`: comma-separated include globs. |
| `context-exclude` | `''` | `context.exclude`: comma-separated exclude globs. |
| `context-redact` | `''` | `context.redact`: comma-separated redaction patterns. |
| `context-checks` | `''` | `context.checks`: comma-separated existing Check paths. |
| `assessment-thresholds-claim` | `''` | `assessment.thresholds.claim`. |
| `assessment-thresholds-observable` | `''` | `assessment.thresholds.observable`. |
| `assessment-thresholds-adequate` | `''` | `assessment.thresholds.adequate`. |
| `assessment-uncertainty-band` | `''` | `assessment.uncertainty-band`. |
| `assessment-on-uncertain` | `''` | `assessment.on-uncertain`. |
| `runtime-max-steps` | `''` | `runtime.max-steps`. |
| `runtime-timeout` | `''` | `runtime.timeout`. |
| `runtime-viewport-width` | `''` | `runtime.viewport.width`. |
| `runtime-viewport-height` | `''` | `runtime.viewport.height`. |
| `jev-provider` | `''` | `jev.provider`: `openrouter` or `typesafe`. |
| `jev-model` | `''` | `jev.model`. |
| `output-dir` | `''` | `output.dir`: parent directory of the run directory. |
| `output-fail-on` | `''` | `output.fail-on`: comma-separated conditions that fail the step. |
| `config` | `''` | Path to a `ce.yml` config file (passed as `--config`). |
| `base` | `''` | Git base ref (passed as `--base`). |
| `claim` | `''` | Claims, one per line (each passed as `--claim`). |
| `working-directory` | `''` | Working directory for the CE run. Empty means the workspace root. |
| `token` | `''` | Token for the Git push and the comment calls. Empty falls back to `github-token`, then to the workflow token. |
| `github-token` | `''` | Alias of `token`, kept for earlier workflows. `token` wins when both are set. |
| `default-token` | `${{ github.token }}` | Internal. Carries the workflow token into the Action. Do not set it. |
| `comment` | `'true'` | Post the pull request comment. Set to `false` to skip it. |
| `comment-author` | `'github-actions[bot]'` | Login of the account that owns the CE comment. |
| `artifact-name` | `''` | Artifact name. Empty builds a unique name per invocation. |
| `publish` | `''` (none) | Evidence publishing mode: `none` or `branch`. Empty defers to `ce.yml`, and the effective default is `none`. The `ce.yml` key is `publish`. See [Publishing screenshots](#publishing-screenshots-publish-branch). |
| `publish-max-images` | `''` (6) | `publish-max-images`: most screenshots published per run (1 to 50). Empty means 6. |
| `publish-max-image-bytes` | `''` (5242880) | `publish-max-image-bytes`: largest published screenshot in bytes (5 MiB by default, at most 20 MiB). |

### Declaring claims in the pull request description

The `claim` input above is set by the workflow. A pull request author can name the same kind of claim in the description, with a `Claims` section. CE treats each item in that section as a declared claim: it does not ask the classifier whether the item is a claim. The rest of the description is still classified. This applies to every pull request, including pull requests from forks.

```md
## Claims

- Saving shows a toast.
- The list refreshes.
```

The heading is `Claim` or `Claims`, ignoring case, at level 1 to 4, with an optional colon. `## Claims`, `### claim:`, and `# CLAIM` all open a section. The section ends at the next heading of the same or a higher level. A deeper heading does not end it. An unchecked task (`- [ ] ...`) is skipped. These are ordinary prose, not a section: `## Claim reviewers`, `## **Claims**`, and `##Claims`.

### Outputs

| Output | Meaning |
| --- | --- |
| `outcome` | `SKIPPED`, `EVIDENCED`, `UNSUPPORTED` or `ERROR`, or empty when unknown. |
| `run-dir` | Absolute path of the run directory, or empty. |
| `artifact-url` | URL of the uploaded evidence artifact, or empty. |
| `comment-url` | URL of the pull request comment, or empty. |
| `exit-code` | Exit code of the CE CLI. |

### Behavior notes

- **Fork pull requests**: the token is read-only, so the comment step
  degrades to a warning and a job summary. With `publish: branch`, a fork
  pull request publishes nothing and the comment says `publish skipped: fork PR`.
- **No pushes with `publish: none`**: the Action pushes nothing to Git. It
  writes only the artifact upload, the cache save and the comment.
- **`publish: branch`** is described in
  [Publishing screenshots](#publishing-screenshots-publish-branch).
- **`context-redact`**: a pattern that contains a comma cannot pass through
  this input, because the list is split at `,`. Set such patterns in
  `ce.yml`.
- **`base` and `context-base`**: when both are set, `base` wins.
- **Comment author**: the Action finds its comment by the author
  `github-actions[bot]`. A workflow that posts with a personal access token
  must set `comment-author` to that account's login, or the Action creates a
  new comment on each run.
- **`artifact-name`**: when set, it must be unique per step in the job.
  Leave it empty to get a unique name automatically.

### Optional: run CE under your own bot identity

By default the CE comment and the `ce-evidence` pushes come from
`github-actions[bot]`. To show them under your own bot name and avatar, create
a GitHub App and pass a short-lived installation token to `token`. CE runs no
server and needs no webhook; the App is only an identity.

1. Create a GitHub App in your account settings (Developer settings → GitHub
   Apps). Turn the webhook off. Give it the repository permissions Contents
   (read and write) and Pull requests (read and write); Metadata (read) is
   added automatically. Nothing else.
2. Generate a private key (Credentials → Key pairs) and install the App on the
   repositories that run CE.
3. In each repository, add the App's Client ID as the variable
   `CE_APP_CLIENT_ID` and the full private key file as the secret
   `CE_APP_PRIVATE_KEY`. Keep the key in secrets only.
4. Mint the token in the job and pass it with the matching comment author:

```yaml
- uses: actions/create-github-app-token@v3
  id: app
  with:
    client-id: ${{ vars.CE_APP_CLIENT_ID }}
    private-key: ${{ secrets.CE_APP_PRIVATE_KEY }}
    permission-contents: write
    permission-pull-requests: write
- uses: rfxlamia/ce@v0
  env:
    OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
  with:
    publish: branch
    token: ${{ steps.app.outputs.token }}
    comment-author: ${{ steps.app.outputs.app-slug }}[bot]
```

Set `comment-author` to `<app-slug>[bot]`; otherwise CE does not find its
earlier comment and posts a new one on each run. Switching identity on an open
pull request leaves the old `github-actions[bot]` comment in place, and CE
starts a new comment. The token-minting action masks the token and revokes it
when the job ends. Fork pull requests get no secrets, so they cannot mint a
token either. A push made with an App token can start workflows, so keep the
`ce-evidence` branch out of your other workflows' triggers (see
[Publishing screenshots](#publishing-screenshots-publish-branch)).

### Publishing screenshots (`publish: branch`)

`publish` takes `none` (the default) or `branch`. In `ce.yml` the key is
`publish`. With `publish: branch`, the Action copies the final screenshot and
the step screenshots of the run to Git and shows the final screenshot inline in
the pull request comment. The step screenshots appear as thumbnails in a
`<details>` block. Set these permissions and the input:

```yaml
permissions:
  contents: write
  pull-requests: write
```

```yaml
- uses: rfxlamia/ce@v0
  env:
    OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
  with:
    publish: branch
```

How it works:

- **Where it pushes**: only to the orphan branch `ce-evidence`, under
  `pr-<n>/<run-id>/`. It never pushes to a code branch and never force-pushes.
  CE uses the system `git` binary of the runner.
- **Image URLs**: each image links to the pushed commit SHA, so the link does
  not change when the branch moves.
- **Image cap**: at most 6 images per run by default (`publish-max-images`).
  The final screenshot is kept first, then the last steps. The comment states
  how many were skipped.
- **Per-image limit**: 5 MiB by default (`publish-max-image-bytes`). An
  oversize image stays in the Artifact and counts as skipped.
- **Concurrent runs**: when a push is rejected because another run pushed
  first, the Action fetches, rebuilds its commit and pushes again, at most 3
  retries. After that the comment falls back to the Artifact link.
- **Protected branch or ruleset**: if a branch protection rule or ruleset
  blocks the push, the run does not fail. The comment keeps the Artifact link
  and says why nothing was published.
- **Fork pull requests**: they never publish (`publish skipped: fork PR`).
- **`comment: false`**: `publish: branch` with `comment: false` publishes
  nothing.

> **Warning: published images are permanent.** Images stay on the
> `ce-evidence` branch until a maintainer prunes it. This feature has no
> deletion. Artifacts expire (about 90 days by default), but these images do
> not. A screenshot can show sensitive data of the Subject, such as user
> names, tokens on screen, or personal data, and text redaction does not cover
> an image. In a public repository the images are public. Do not use
> `publish: branch` when the Subject can show sensitive data.

Clone weight: a plain clone, and `actions/checkout` with `fetch-depth: 0` as
the dogfood workflow uses, fetch every branch, including `ce-evidence` and its
PNG files. The branch makes every such clone larger as it grows. The Action
itself fetches only that branch, with `--depth 1`. To avoid the weight, use a
shallow checkout, a `single-branch` clone, or a refspec that excludes
`ce-evidence`.

Other workflows: exclude `ce-evidence` from your other workflows, for example
with `branches-ignore: [ce-evidence]`. A GitHub App token passed as `token` can
trigger workflows on the pushed branch. CE guards against its own loop: when
the ref is `ce-evidence`, the Action does nothing and exits with code 0.

#### Private repositories

**Status: unverified (check deferred).** Whether the inline images render
for people with read access to a private repository, and what a reader without
access sees, has not been checked. The check is tracked as a follow-up and the
result will be recorded in
[`private-repo-image-verification.md`](./.kiro/specs/inline-screenshot-in-pr/private-repo-image-verification.md).
Until then, do not rely on inline images in a private repository. If you need
certainty, set `publish: none`: the comment then links the workflow Artifact and
CE writes nothing to Git.

## Releasing

This section is for maintainers. Pushing one tag releases the GitHub Action and the npm package together.
Action users pin `rfxlamia/ce@v0`, so the `v0` major tag must also move (step 5).

1. Run `npm login` with an account that can publish `continuous-evidence`.
2. After the PR is merged, publish the first release by hand from the
   repository root:

   ```sh
   npm publish --workspace continuous-evidence --access public
   ```

3. On npmjs.com, add a trusted publisher to the package: publisher GitHub
   Actions, repository `rfxlamia/ce`, workflow filename `release.yml`.
4. Bump the version, open a PR and merge it. Then tag `main` with the semver
   tag `vX.Y.Z` (for example `v0.1.1`). Push the tag soon after step 3,
   because a trusted publisher configuration may expire if it goes unused.
   The release workflow fails when the tag and the version in
   `packages/ce/package.json` differ.

   ```sh
   make bump VERSION=X.Y.Z   # updates package.json, version.ts, action/dist
   make check
   # commit, open a PR, merge it, then on an up-to-date main:
   make tag VERSION=X.Y.Z    # asks before pushing vX.Y.Z
   ```

5. After the Release workflow succeeds, move the `v0` major tag to the same
   release so `rfxlamia/ce@v0` users get it. Skip this for prereleases.

   ```sh
   make move-major VERSION=X.Y.Z
   ```

   Without make, the equivalent is:

   ```sh
   git tag -f -a v0 -m "v0: moving major tag (currently vX.Y.Z)" "vX.Y.Z^{}"
   git push --force-with-lease=refs/tags/v0:<old v0 sha> origin refs/tags/v0
   ```

6. Create the GitHub Release for the tag, with generated notes. Prereleases
   are marked as prereleases and not as the latest release.

   ```sh
   make gh-release VERSION=X.Y.Z
   ```

7. Optionally, in the package settings on npmjs.com, select "Require 2FA and disallow tokens".

Pushing a tag runs `.github/workflows/release.yml`. It publishes with OIDC trusted publishing, so the repository stores no npm token. Stable versions go to the `latest` dist-tag. Prerelease versions (for example `0.2.0-rc.1`) go to the `next` dist-tag.

## License

[MIT](./LICENSE)
