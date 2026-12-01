# Continuous Evidence: Architecture

[Back to the README](../README.md) · [Demo guide](./DEMO.md) · [Hackathon overview](./HACKATHON.md) · [Technical assessment](./TECHNICAL_ASSESSMENT.md)

This document describes the structure that exists in the repository on
2026-12-01. It does not describe planned components. The normative contract is
[SPEC.md](../SPEC.md). Where this document and SPEC.md disagree, SPEC.md wins.
Design drafts in [`docs/journal/v0.0/`](./journal/v0.0/) are historical: for
example, `design.md` lists a `ce report` command that the CLI does not have.

> [!TIP]
> **TL;DR.** One pipeline (config, context, assessment, runtime, evidence)
> sits behind a CLI and a GitHub Action. A hosted classifier returns
> probabilities. Only `outcome/resolve.ts` decides the Outcome.

| Layer | Responsibility | Where |
| --- | --- | --- |
| Entry points | CLI and GitHub Action | `packages/ce/src/cli.ts`, `action/` |
| Pipeline | Config, context, assessment | `packages/ce/src/` |
| Runtime | Bounded browser loop | `packages/ce/src/runtime/` |
| Decision | One Outcome, in code | `packages/ce/src/outcome/resolve.ts` |
| Evidence | `run.json`, `report.html`, summaries | `packages/ce/src/evidence/` |

## Contents

1. [Repository and package map](#repository-and-package-map)
2. [System context](#system-context)
3. [Component architecture](#component-architecture)
4. [End-to-end workflow](#end-to-end-workflow)
5. [Component responsibilities](#component-responsibilities)
6. [Assessment mechanism](#assessment-mechanism)
7. [Classifier integration](#classifier-integration)
8. [Deterministic Outcome resolution](#deterministic-outcome-resolution)
9. [Runtime execution](#runtime-execution)
10. [Browser action safeguards](#browser-action-safeguards)
11. [Evidence bundle generation](#evidence-bundle-generation)
12. [CLI and GitHub Action integration](#cli-and-github-action-integration)
13. [Error handling](#error-handling)
14. [Security architecture](#security-architecture)
15. [Architectural constraints](#architectural-constraints)
16. [Extensibility](#extensibility)
17. [Architectural decisions](#architectural-decisions)
18. [Source reference index](#source-reference-index)

## Repository and package map

The repository is an npm workspace monorepo (`packages/*`, `examples/*`,
`apps/*`, `action`) with no build orchestration framework.

| Workspace | Package | Role | Entry points | Notable dependencies |
| --- | --- | --- | --- | --- |
| [`packages/ce`](../packages/ce) | `continuous-evidence` (published) | Core pipeline, CLI and programmatic API | [`src/cli.ts`](../packages/ce/src/cli.ts) (bin `ce`), [`src/index.ts`](../packages/ce/src/index.ts) | `@typesafe-ai/sdk` 0.7.0 (pinned), `playwright`, `zod`, `yaml`, `fast-xml-parser` |
| [`action`](../action) | `ce-action` (private) | GitHub Action adapter | [`action/src/index.ts`](../action/src/index.ts), [`action.yml`](../action.yml) (`node24`) | `@actions/core`, `@actions/cache`, `@actions/artifact`, `@actions/http-client` |
| [`apps/site`](../apps/site) | `@ce/site` (private) | Landing page (React and Vite) | `index.html`, `src/main.tsx` | `react`, `react-dom` |
| [`examples/demo-app`](../examples/demo-app) | `@ce/demo-app` (private) | The Subject used in tests and the public demo | `index.html`, `src/main.ts` | `vite` (dev only) |

Boundaries between the workspaces:

- `action` imports the package by name (`continuous-evidence`) but resolves it
  to the source through three aliases: `paths` in
  [`action/tsconfig.json`](../action/tsconfig.json), `alias` in
  [`action/vitest.config.ts`](../action/vitest.config.ts) and `alias` in
  [`scripts/build-action.mjs`](../scripts/build-action.mjs). It is not a
  declared dependency. The Action also **spawns the bundled CLI** as a child
  process (`action/dist/ce-cli.js`), so the pipeline never runs in the Action
  process.
- `action/dist/` is committed. [`build-action.mjs`](../scripts/build-action.mjs)
  builds two esbuild entries (`index` and `ce-cli`) and ships a pruned copy of
  `playwright` and `playwright-core`.
- `examples/demo-app` must know nothing about CE ([SPEC §4.5](../SPEC.md)).
  `apps/site` must not reference CE packages; a test scans it
  ([`apps/site/tests/source-scan.test.ts`](../apps/site/tests/source-scan.test.ts)).
- The site and the demo are built together for the public deployment by
  [`pages.yml`](../.github/workflows/pages.yml), which also generates the
  sample report with
  [`generate-sample-report.ts`](../packages/ce/src/sample-report/generate-sample-report.ts).

Other top-level directories: [`schemas/`](../schemas/) (generated JSON Schemas
for `ce.yml` and `run.json`), [`fixtures/`](../fixtures/) (labelled datasets
for `ce eval`), [`scripts/`](../scripts/) (build, packaging and release
helpers), [`spike/`](../spike/) (early Jev experiments), and
[`.kiro/`](../.kiro/) (steering, hooks, settings and specifications).

## System context

```mermaid
flowchart LR
  dev["Developer or reviewer"]
  subgraph gh["GitHub (optional)"]
    pr["Pull request"]
    gha["CE GitHub Action"]
    art["Workflow artifact"]
    cm["Pull request comment"]
    eb["Branch ce-evidence (opt-in publish)"]
  end
  ce["Continuous Evidence CLI (continuous-evidence)"]
  jev[("Jev classifier via OpenRouter")]
  subj["Subject: web app (attached or started)"]
  chr["Chromium via Playwright"]
  out[("Run directory: run.json, report.html, screenshots")]
  dev --> ce
  pr --> gha --> ce
  ce -- "questions and probabilities" --> jev
  ce --> chr --> subj
  ce --> out
  gha --> art
  gha --> cm
  gha -. "publish: branch" .-> eb
  classDef actor fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a
  classDef core fill:#f1f5f9,stroke:#475569,color:#0f172a
  classDef external fill:#fef3c7,stroke:#b45309,color:#78350f
  classDef store fill:#dcfce7,stroke:#15803d,color:#14532d
  class dev,pr actor
  class ce,gha core
  class jev,chr,subj external
  class out,art,cm,eb store
```

Legend: blue is a person or an input event, grey is CE code, amber is an
external system or untrusted input (the Jev service, the browser and the
Subject), green is something CE or the Action writes.


External integrations: Jev through OpenRouter (the `typesafe` provider is
configurable but unverified), Chromium through Playwright, Git (read through
the system `git` binary), the GitHub event payload and API, and, only when
`publish: branch` is set, an orphan branch named `ce-evidence`.

## Component architecture

Arrows show imports that were verified in the source. Dotted arrows are
type-only imports.

```mermaid
flowchart TB
  subgraph entry["Entry points"]
    cli["cli.ts"]
    idx["index.ts (public API)"]
    cmd["run/command.ts"]
  end
  pipe["run/pipeline.ts: run()"]
  cfg["config/"]
  ctx["context/"]
  asm["assessment/"]
  caps["run/capabilities.ts"]
  rres["run/resolve.ts"]
  cap["runtime/capability.ts"]
  tgt["runtime/target.ts"]
  loop["runtime/loop.ts"]
  evd["evidence/"]
  out["outcome/"]
  subgraph jev["jev/"]
    cat["catalog.ts"]
    gw["gateway.ts"]
    tsdk["transport-sdk.ts"]
    tjson["transport-json.ts"]
    log["log.ts"]
  end
  cli --> cmd --> pipe
  idx --> pipe
  cmd --> evd
  pipe --> cfg
  pipe --> ctx
  pipe --> asm
  pipe --> caps
  pipe --> rres
  pipe --> cap
  pipe --> tgt
  pipe --> evd
  pipe --> out
  pipe --> gw
  pipe --> log
  cap --> tgt
  cap --> loop
  cap --> cfg
  asm --> cat
  asm --> cfg
  loop --> cat
  rres --> out
  caps --> out
  gw --> tsdk
  gw --> tjson
  gw --> log
  gw --> cfg
  asm -. "type" .-> gw
  loop -. "type" .-> gw
  out -. "type" .-> asm
  cap -. "type" .-> out
```

Rules that tests enforce on these edges:

- `outcome/` imports only types from `assessment/`, `context/` and `errors.ts`,
  and imports no file system, network, Playwright, SDK, `jev/` or `runtime/`
  code ([`outcome/architecture.test.ts`](../packages/ce/src/outcome/architecture.test.ts)).
- Only `jev/` imports `@typesafe-ai/sdk`, only `jev/transport-json.ts` calls
  `fetch`, and only `jev/catalog.ts` builds question text
  ([`jev/architecture.test.ts`](../packages/ce/src/jev/architecture.test.ts)).
- `runtime/` has no value import from `context/`
  ([`runtime/layering.test.ts`](../packages/ce/src/runtime/layering.test.ts)).
- No module that `index.ts` reaches through static imports imports
  `playwright`; the browser capability loads it with a dynamic `import()`.
- The Action imports nothing from `jev/`, does not use the SDK, and makes no
  `fetch` call for Jev ([`action/architecture.test.ts`](../action/architecture.test.ts)).

## End-to-end workflow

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

The stages in [`run/pipeline.ts`](../packages/ce/src/run/pipeline.ts) are
`config`, `context`, `assessment`, `runtime` and `evidence`. The first four
record a duration in `run.json`; the `runtime` duration is `null` when no
capability ran.

## Component responsibilities

| Module | Responsibility | Key files |
| --- | --- | --- |
| `run/` | Wires the stages. The only reader of `process.env`, the working directory, the clock and `stderr` (through `withDefaults`). Selects the capability and calls the resolver | [`pipeline.ts`](../packages/ce/src/run/pipeline.ts), [`command.ts`](../packages/ce/src/run/command.ts), [`capabilities.ts`](../packages/ce/src/run/capabilities.ts), [`resolve.ts`](../packages/ce/src/run/resolve.ts) |
| `config/` | Loads `ce.yml` (or `.ce.yml`), environment (`CE_*`) and flags, validates each source and the merge with zod, checks credentials, and builds a secret-free view for the bundle | [`load.ts`](../packages/ce/src/config/load.ts), [`schema.ts`](../packages/ce/src/config/schema.ts), [`defaults.ts`](../packages/ce/src/config/defaults.ts), [`credentials.ts`](../packages/ce/src/config/credentials.ts), [`secrets.ts`](../packages/ce/src/config/secrets.ts) |
| `context/` | Resolves the base and head refs, runs the Git, GitHub-event, CLI and JUnit providers, redacts, applies a token budget and extracts Claim candidates | [`resolve.ts`](../packages/ce/src/context/resolve.ts), [`candidates.ts`](../packages/ce/src/context/candidates.ts), [`budget.ts`](../packages/ce/src/context/budget.ts) |
| `assessment/` | Turns candidates into Claims, asks three questions per subject, and combines the probabilities deterministically | [`assess.ts`](../packages/ce/src/assessment/assess.ts), [`claims.ts`](../packages/ce/src/assessment/claims.ts), [`combine.ts`](../packages/ce/src/assessment/combine.ts), [`answers.ts`](../packages/ce/src/assessment/answers.ts) |
| `jev/` | The only access to the classifier: question catalog, gateway, two transports, call log and a fake gateway for tests | [`catalog.ts`](../packages/ce/src/jev/catalog.ts), [`gateway.ts`](../packages/ce/src/jev/gateway.ts), [`transport-sdk.ts`](../packages/ce/src/jev/transport-sdk.ts), [`transport-json.ts`](../packages/ce/src/jev/transport-json.ts), [`log.ts`](../packages/ce/src/jev/log.ts), [`fake.ts`](../packages/ce/src/jev/fake.ts) |
| `runtime/` | Starts or attaches to the Subject, drives Chromium through the bounded loop, captures screenshots | [`capability.ts`](../packages/ce/src/runtime/capability.ts), [`target.ts`](../packages/ce/src/runtime/target.ts), [`loop.ts`](../packages/ce/src/runtime/loop.ts), [`decide.ts`](../packages/ce/src/runtime/decide.ts), [`execute.ts`](../packages/ce/src/runtime/execute.ts), [`observe.ts`](../packages/ce/src/runtime/observe.ts) |
| `outcome/` | Decides the Outcome and the exit code. Pure code | [`resolve.ts`](../packages/ce/src/outcome/resolve.ts), [`exit-code.ts`](../packages/ce/src/outcome/exit-code.ts), [`evidence.ts`](../packages/ce/src/outcome/evidence.ts) |
| `evidence/` | Builds, redacts, validates and writes `run.json`; renders `report.html`, the terminal summary and the pull request comment | [`schema.ts`](../packages/ce/src/evidence/schema.ts), [`bundle.ts`](../packages/ce/src/evidence/bundle.ts), [`summary.ts`](../packages/ce/src/evidence/summary.ts), [`comment.ts`](../packages/ce/src/evidence/comment.ts) |
| `init/`, `eval/` | `ce init` writes a starter `ce.yml`. `ce eval` measures classifier agreement against labelled fixtures | [`init/`](../packages/ce/src/init/), [`eval/`](../packages/ce/src/eval/) |

## Assessment mechanism

Implemented in [`assessment/`](../packages/ce/src/assessment/). Defaults are
in [`config/defaults.ts`](../packages/ce/src/config/defaults.ts).

1. **Claims.** For every candidate, a declared candidate (`--claim`, or an item
   under a `Claims` heading in the pull request description, see
   [ADR 0002](./decisions/0002-declared-claims-section.md)) becomes a Claim
   directly with `probability: null` and is never sent to the classifier. Any
   other candidate gets one `claim.is_behavior` question and becomes a Claim
   when the probability is at least the claim threshold (0.6).
2. **Subjects.** The subjects are the Claims. With no Claim, the subject is
   the first non-blank line of the title, then the description, then a commit
   message, and no text at all is an error. With no Claim and a Change that
   touches only documentation files, there is no subject and the run resolves
   to `SKIPPED`.
3. **Three questions per subject.** `assess.runtime_observable`,
   `assess.checks_adequate` and `assess.surface`, with the diff, the changed
   files and the Check results as state. Oversized state is cut file by file
   and the cuts are recorded.
4. **Deterministic combination** ([`combine.ts`](../packages/ce/src/assessment/combine.ts)):

   ```text
   probabilityNeeded = runtimeObservable >= 0.6 AND checksAdequate < 0.7
   needed            = probabilityNeeded AND surface is not backend_internal or non_runtime
   uncertain         = a probability lies within the 0.1 band and the band hit could flip needed
   required          = anyNeeded OR (anyUncertain AND on-uncertain is "evidence")
   decidedBy         = "policy" if nothing is needed but something is uncertain, else "classifier"
   ```

   The dominant surface is the one with the highest surface confidence among
   the subjects that drive the decision. See
   [ADR 0006](./decisions/0006-flip-capable-uncertainty-band.md) for the band
   rule.
5. The Assessment records the questions asked, thresholds, model identifiers
   and cuts. It is stored as signals, not as a verdict on correctness
   ([SPEC §3.5](../SPEC.md)).

Existing Checks enter through the `junit` provider (`context.checks`) and
through test-file patches in the diff. CE does not read test source outside
the diff or coverage data, which is a documented limitation.

## Classifier integration

- **One interface.** `JevGateway.ask(request, options)` returns a validated
  response. [`createJevGateway`](../packages/ce/src/jev/gateway.ts) builds the
  production `HybridJevGateway`. `run()` also accepts an injected gateway, which
  is how tests and the sample-report generator avoid any network call.
- **Hybrid transport.** Text requests use the SDK. A request that carries an
  image uses a raw JSON `fetch` to `/v1/systemone`, because the SDK sends
  images as multipart, which OpenRouter rejects. Only `jev/` knows that two
  transports exist, and the exit plan is written in the header of
  [`gateway.ts`](../packages/ce/src/jev/gateway.ts) and in
  [`jev-gateway-decision.md`](../.kiro/steering/jev-gateway-decision.md).
- **Catalog.** All question text lives in [`jev/catalog.ts`](../packages/ce/src/jev/catalog.ts).
  Each entry has an id and a version, and
  [`catalog.snapshot.json`](../packages/ce/src/jev/catalog.snapshot.json) fails
  a test when text changes without a version change.
- **Pacing.** A first-in-first-out gate (default four concurrent calls), up to
  two retries for rate limits and up to two for timeouts, connection errors and
  server errors on text requests, and a retry delay above 60 seconds ends the
  retries. Default attempt timeouts are 10 seconds for text and 30 seconds for
  images.
- **One image request per gateway.** A second image request raises
  `JevUsageError`. The loop sends its single final image request with an abort
  signal tied to the time budget.
- **Failures.** Authentication failures and exhausted retries become
  `StageError`. An image failure raises `JevImageError`, which the loop treats
  as recoverable: the Outcome is resolved from text signals and the box is
  omitted.
- **Call log.** Every call appends one line to `jev-calls.jsonl` before any
  error is raised. The schema is closed and has no field for state text, image
  bytes or credentials ([`jev/log.ts`](../packages/ce/src/jev/log.ts)).
- **Models.** On OpenRouter the default model is `typesafe/jev-1.14`, and the
  dated model id the API returns is stored in `run.json` (`jevModels`).
- **Replay.** [`FakeJevGateway`](../packages/ce/src/jev/fake.ts) replays
  recordings keyed by question id, version and a hash of the state. A missing
  recording throws `FakeRecordingMissingError`; it never returns a default
  answer.

## Deterministic Outcome resolution

[`resolveOutcome`](../packages/ce/src/outcome/resolve.ts) is the only place
that returns an Outcome. It is pure, reads only the stage error, the
Assessment's `required` and `surface`, and the runtime result, and applies
eight ordered rules.

```mermaid
flowchart TD
  s(["resolveOutcome input"]) --> r1{"1. Stage error?"}
  r1 -- "yes" --> e1["ERROR: stage-error"]
  r1 -- "no" --> r2{"2. Assessment present?"}
  r2 -- "no" --> e2["ERROR: assessment-missing"]
  r2 -- "yes" --> r3{"3. Evidence required?"}
  r3 -- "no" --> o1["SKIPPED: not-required"]
  r3 -- "yes" --> r4{"4. Dominant surface supported?"}
  r4 -- "no" --> o2["UNSUPPORTED: surface-unsupported"]
  r4 -- "yes" --> r5{"5. Any observation?"}
  r5 -- "no" --> e3["ERROR: no-observation"]
  r5 -- "yes" --> r6{"6. First observation blank?"}
  r6 -- "yes" --> e4["ERROR: target-blank"]
  r6 -- "no" --> r7{"7. Minimum Evidence of SPEC 7.2 complete?"}
  r7 -- "no" --> e5["ERROR: evidence-incomplete"]
  r7 -- "yes" --> o3["EVIDENCED: evidence-collected, finalState reached or not_reached"]
```

`supportedSurfaces` comes from the capability registry, so adding a capability
widens `UNSUPPORTED` without changing the resolver. The exit code is derived
afterwards by [`exitCodeFor`](../packages/ce/src/outcome/exit-code.ts):

| Outcome | Exit code with the default `output.fail-on: [error]` | When other codes apply |
| --- | --- | --- |
| `ERROR` | 1 | 0 if `error` is not listed |
| `UNSUPPORTED` | 0 | 2 if `unsupported` is listed |
| `EVIDENCED` with `not_reached` | 0 | 3 if `evidenced-not-reached` is listed |
| `SKIPPED`, `EVIDENCED` with `reached` | 0 | none |

[ADR 0008](./decisions/0008-blank-first-page-error.md) explains the
`target-blank` rule.

## Runtime execution

The browser capability ([`runtime/capability.ts`](../packages/ce/src/runtime/capability.ts))
is registered by default for the `browser_ui` surface. It selects one Claim
(needed `browser_ui` Claims first, ranked by `is_behavior` times
`runtimeObservable`, with a declared Claim counting as probability 1; see
[ADR 0005](./decisions/0005-claim-selection-score.md)), opens the Subject,
launches headless Chromium with a 1280 by 800 viewport, goes to the base URL
and runs the loop.

**Target.** [`runtime/target.ts`](../packages/ce/src/runtime/target.ts)
supports two modes. In attach mode (`target.url` only) it polls the readiness
path. In start mode (`target.start`) it requires a loopback `target.url`,
refuses a URL that already answers before the start, runs the command through
a shell in a detached process group, polls readiness (default path `/`,
default timeout 30 seconds), captures output to `target.log` with the two CE
key values redacted, and on stop sends `SIGTERM` to the group and `SIGKILL`
after a grace period.

**Loop.** [`runtime/loop.ts`](../packages/ce/src/runtime/loop.ts) with
constants in [`constants.ts`](../packages/ce/src/runtime/constants.ts):

```mermaid
stateDiagram-v2
  [*] --> Observe0: step 0 settle, observe, screenshot
  Observe0 --> Decide
  Decide --> Finish: reached, done or give_up
  Decide --> Finish: budget or abort
  Decide --> Execute: click, fill or goto
  Execute --> Finish: refused action or page left the origin
  Execute --> Observe: settle and re-observe
  Observe --> Decide
  Observe --> Finish: no-progress on the second repeat
  Finish --> [*]: final screenshot and one image request
```

Stop reasons: `done`, `reached`, `give_up`, `max-steps`, `time-budget`,
`aborted`, `no-progress`. Defaults: 12 steps and a 90-second time budget; the
loop deadline is the budget minus a reserve of the smaller of 10 seconds and
20 percent of the budget, kept for the final screenshot and image request. A
`state_reached_dom` answer of at least 0.7 stops the loop as `reached`. The
final screenshot is full-page (capped at 3072 pixels) and may be taken after a
reload of the start page, see
[ADR 0004](./decisions/0004-final-image-on-start-page.md). When the image
request succeeds, its `state_reached` decides the final state
([ADR 0009](./decisions/0009-final-image-signal-wins.md)). A repeated action
that changes nothing stops the loop
([ADR 0010](./decisions/0010-no-progress-stop.md)). Page text enters the
decision state ([ADR 0003](./decisions/0003-page-text-in-decision-state.md))
but is not published.

```mermaid
sequenceDiagram
  autonumber
  participant P as run/pipeline.ts
  participant C as runtime/capability.ts
  participant T as runtime/target.ts
  participant B as Chromium page
  participant L as runtime/loop.ts
  participant G as jev/gateway.ts
  P->>C: entry.run(context, claims, assessment, config, gateway, runDir)
  C->>T: openTarget(target options)
  T-->>C: handle with baseUrl and stop()
  C->>B: launch browser, new page, goto(baseUrl)
  C->>L: runLoop(page, gateway, claim, budgets, fixtures)
  L->>B: settle, observe, screenshot step 0
  loop until a stop reason
    L->>G: ask(next_action and state_reached_dom), text only
    G-->>L: probabilities
    alt state_reached_dom at least 0.7
      L->>L: stop as reached
    else
      L->>B: guarded execute(click, fill or goto)
      L->>B: settle, observe, screenshot if changed
    end
  end
  L->>B: final full-page screenshot
  L->>G: ask(state_reached and locate_subject), one image request
  G-->>L: signals and box, or JevImageError
  L-->>C: LoopResult
  C-->>P: RuntimeResult (finalState, evidence, trace)
  C->>B: close browser (finally)
  C->>T: stop target (finally)
```

## Browser action safeguards

Enforced in [`runtime/decide.ts`](../packages/ce/src/runtime/decide.ts) and
[`runtime/execute.ts`](../packages/ce/src/runtime/execute.ts):

- Options are built only from elements that are visible, enabled and, for
  links, on the target origin, plus configured routes. They are ranked by
  overlap with terms from the Change and capped at 240.
- A `fill` option exists only for a configured fixture key. The fixture value
  never appears in an option, a prompt or a log, and fields filled from fixtures
  are masked in screenshots.
- The executor accepts a click or fill only for a reference present in the
  latest observation, only if the element is eligible, and only if its locator
  matches exactly one element. A `goto` must be a URL listed in the latest
  observation on the same origin.
- Every navigation during an action passes through a route guard that aborts
  requests to another origin, including each redirect hop. A blocked action is
  recorded as a refusal and the loop gives up.
- The final state is a function of the budgets, the stop reason and the signal
  rule above. The classifier cannot extend the budgets.

## Evidence bundle generation

[`evidence/`](../packages/ce/src/evidence/) produces, in `.ce/runs/run-<ISO>/`
(configurable through `output.dir`):

| File | Content |
| --- | --- |
| `run.json` | The full record, validated by `RunRecordSchema` (`SCHEMA_VERSION` 3, JSON Schema in [`schemas/run.schema.json`](../schemas/run.schema.json)). A discriminated union on `outcome` |
| `report.html` | Self-contained, offline report rendered from the record |
| `step-<n>.png`, `step-<n>-final.png` | Screenshots |
| `jev-calls.jsonl` | Per-call log with hashes and probabilities, written when the real gateway is used |
| `target.log` | Redacted Subject output in start mode |

The writer builds the record, redacts known secret values, validates it, and
writes `run.json.tmp` then renames it. If validation or writing fails, the
pipeline resolves a second and last time with a `StageError('evidence')` and
writes a minimal bundle that holds only top-level fields and the failing field
paths. The report is rendered afterwards and a rendering failure changes
neither the Outcome nor the exit code. The terminal summary
([`summary.ts`](../packages/ce/src/evidence/summary.ts)) prints at most ten
lines, four in practice: `Outcome`, `Claim`, `Why` and `Report`.

## CLI and GitHub Action integration

**CLI** ([`cli.ts`](../packages/ce/src/cli.ts)). `ce run [--config] [--base]
[--claim]`, `ce init [--force]` and `ce eval`. The CLI is the only code that
loads `.env` (from the working directory) and does not override variables that
are already set.

**Action** ([`action/src/index.ts`](../action/src/index.ts), `runAction`):

1. Exit with code 0 immediately on the `ce-evidence` branch.
2. Validate the `publish` input, resolve and mask the run token.
3. Translate inputs into CLI arguments and `CE_*` variables, and build the
   child environment without `INPUT_*`, `ACTIONS_*`, `GITHUB_TOKEN`,
   `GH_TOKEN` or any variable equal to the run token.
4. Restore the Chromium cache or install it, then Linux dependencies.
5. Snapshot the output folder, spawn the bundled CLI without a shell, and save
   the cache.
6. Find the new run folder, read and validate `run.json`, upload the folder as
   an artifact.
7. With `publish: branch`, apply a pre-publish decision table (publish mode,
   comment enabled, Outcome, pull request event, fork, evidence-branch ref)
   and, when it allows, push screenshots to the orphan branch with the system
   `git`.
8. Render and redact the comment, update the single marked comment, or write the
   job summary for forks, non-pull-request events and `comment: false`.
9. Set the outputs `outcome`, `run-dir`, `artifact-url`, `comment-url` and
   `exit-code`.

The Action reads the Outcome from `run.json` as data and never decides one.

## Error handling

| Mechanism | Where | Effect |
| --- | --- | --- |
| `StageError(stage, cause)` | [`errors.ts`](../packages/ce/src/errors.ts) | Names the stage (`config`, `context`, `assessment`, `runtime`, `evidence`) and the cause class, never the cause message, because messages can carry credentials |
| `run()` does not throw | [`run/pipeline.ts`](../packages/ce/src/run/pipeline.ts) | A failing stage or an unexpected exception becomes an `ERROR` with a bundle |
| Config failure is a run | `configFailureWithBundle` | An invalid configuration or a missing key resolves to `ERROR`, writes a minimal bundle, and reports field paths without values |
| Second resolution | `finishRunWithBundle` | A failed bundle write is resolved once more as an `evidence` stage error |
| Partial runtime data | `LoopStageError.partial` | A crash in the loop keeps the observations gathered so far |
| Recoverable image failure | `JevImageError` | The run resolves from text signals |
| Bounded retries | `HybridJevGateway` | Limited retries, then a stage error |
| Cleanup | `capability.ts` `finally` | The browser and the Subject are always stopped |

## Security architecture

**Trust boundaries.** The Change text (title, description, commits, diff, code
comments), the Claims, and the text and structure of the Subject's pages are
inputs that an attacker can influence. They reach the classifier. The
classifier returns probabilities that are combined by code, and the actions
that follow are bounded, but the probabilities themselves can be steered. CE's
output is advisory by default.

**Controls**

- **Secrets in context and output.** Secret values collected from the
  environment, and configured patterns, are redacted before the context is
  used and again before `run.json` is written. Error messages and the call log
  carry no state text.
- **Call log.** A closed schema with no field for state, image bytes or keys.
- **Provider endpoints.** The base URL of each provider is fixed in code.
- **Subject process.** In start mode, `OPENROUTER_API_KEY` and
  `TYPESAFE_API_KEY` are removed from its environment and redacted from
  `target.log`. In the Action, token variables are removed from the CLI's
  environment.
- **Git access for publishing.** The Git runner uses `execFile` without a
  shell, passes a fixed environment, sends the credential only in environment
  variables, pushes only to the orphan branch `ce-evidence`, never force-pushes,
  and refuses to act on that branch.
- **Browser actions.** See [Browser action safeguards](#browser-action-safeguards).
- **Supply chain.** Third-party actions in this repository's workflows are
  pinned by commit SHA, checkouts use `persist-credentials: false`, the SDK is
  pinned to an exact version, and releases are published with OIDC trusted
  publishing.

**Known gaps** are listed in the
[technical assessment](./TECHNICAL_ASSESSMENT.md): redaction is value-based
with name heuristics, screenshots are not redacted, the Subject process and
`target.log` handling cover only the two CE key names, and the
`pull_request_target` pattern (see the README warning) executes pull request
code with privileges.

## Architectural constraints

- Node.js 22.12 or newer; Chromium only; browser-first v0
  ([SPEC §5](../SPEC.md)).
- A Jev API key is required for live runs ([SPEC §4.3](../SPEC.md)).
- CE reads Git as a context provider and must not be required to manage Git.
  The only write to Git is the opt-in publication of CE's own screenshots to
  `ce-evidence`.
- The Subject must be CE-unaware ([SPEC §4.5](../SPEC.md)).
- Generated files are regenerated, never edited, and guarded by staleness
  tests: the catalog snapshot, both JSON Schemas and the version constant.
- The M4 feature freeze ([ADR 0011](./decisions/0011-feature-freeze-m4.md))
  forbids new Outcomes, surfaces, questions, configuration keys, Action inputs
  and `run.json` fields. Tests that guard generated files make such a change
  fail unless it is deliberate.
- SPEC.md outranks the journal and the Kiro specifications.

## Extensibility

These are design affordances. They are not shipped features.

- **Capabilities.** `createCapabilityRegistry` accepts entries of the form
  `{ name, surfaces, run }` and rejects duplicate names and surfaces outside
  `V0_SUPPORTED_SURFACES`. `selectCapability` returns the first entry that
  supports the Assessment's surface. A second capability would add an entry,
  extend `V0_SUPPORTED_SURFACES` in [`outcome/types.ts`](../packages/ce/src/outcome/types.ts),
  and probably need new catalog questions and tests.
- **Providers.** `JevGateway` and `CreateGateway` separate the pipeline from the
  vendor. A new provider means a gateway implementation and configuration; the
  open issues [#90](https://github.com/rfxlamia/ce/issues/90) and
  [#95](https://github.com/rfxlamia/ce/issues/95) track two candidates.
- **Invocation.** The same `run(options)` serves the CLI, the Action and other
  programs, with every environment dependency injectable.
- Under the current freeze, adding a surface or a question needs an exception
  granted by the maintainer.

## Architectural decisions

| Record | Decision |
| --- | --- |
| [ADR 0001](./decisions/0001-comment-candidate-filters.md) | Filter comment-sourced Claim candidates by path and directive (partly superseded by 0007) |
| [ADR 0002](./decisions/0002-declared-claims-section.md) | A `Claims` section in the pull request description declares Claims |
| [ADR 0003](./decisions/0003-page-text-in-decision-state.md) | Visible page text enters the decision state, never a question |
| [ADR 0004](./decisions/0004-final-image-on-start-page.md) | Take the final image on the start page when it scored better |
| [ADR 0005](./decisions/0005-claim-selection-score.md) | Select the runtime Claim by `is_behavior` times `runtimeObservable` |
| [ADR 0006](./decisions/0006-flip-capable-uncertainty-band.md) | Count a band hit as uncertain only when it can flip `needed` |
| [ADR 0007](./decisions/0007-comment-join-and-weak-label.md) | Join wrapped comment lines and label comment Claims as a weak source |
| [ADR 0008](./decisions/0008-blank-first-page-error.md) | A blank first page resolves to `ERROR` (`target-blank`) |
| [ADR 0009](./decisions/0009-final-image-signal-wins.md) | The final-image signal decides the final state |
| [ADR 0010](./decisions/0010-no-progress-stop.md) | Stop the loop on a repeated no-progress action |
| [ADR 0011](./decisions/0011-feature-freeze-m4.md) | Feature freeze at the end of milestone M4 |
| [Jev gateway decision](../.kiro/steering/jev-gateway-decision.md) | Hybrid gateway: SDK for text, raw JSON for images, with an exit plan |

ADRs 0003 to 0006, 0008 and 0010 record where the code now differs from a Kiro
specification. The specifications were left unedited by design.

## Source reference index

- Pipeline: [`run/pipeline.ts`](../packages/ce/src/run/pipeline.ts), [`run/types.ts`](../packages/ce/src/run/types.ts), [`run/capabilities.ts`](../packages/ce/src/run/capabilities.ts)
- Outcome: [`outcome/resolve.ts`](../packages/ce/src/outcome/resolve.ts), [`outcome/types.ts`](../packages/ce/src/outcome/types.ts), [`outcome/evidence.ts`](../packages/ce/src/outcome/evidence.ts), [`outcome/exit-code.ts`](../packages/ce/src/outcome/exit-code.ts)
- Assessment: [`assessment/assess.ts`](../packages/ce/src/assessment/assess.ts), [`assessment/combine.ts`](../packages/ce/src/assessment/combine.ts)
- Classifier: [`jev/gateway.ts`](../packages/ce/src/jev/gateway.ts), [`jev/catalog.ts`](../packages/ce/src/jev/catalog.ts), [`jev/log.ts`](../packages/ce/src/jev/log.ts)
- Runtime: [`runtime/loop.ts`](../packages/ce/src/runtime/loop.ts), [`runtime/decide.ts`](../packages/ce/src/runtime/decide.ts), [`runtime/execute.ts`](../packages/ce/src/runtime/execute.ts), [`runtime/target.ts`](../packages/ce/src/runtime/target.ts)
- Evidence: [`evidence/schema.ts`](../packages/ce/src/evidence/schema.ts), [`evidence/bundle.ts`](../packages/ce/src/evidence/bundle.ts)
- Action: [`action/src/index.ts`](../action/src/index.ts), [`action/src/env.ts`](../action/src/env.ts), [`action/src/publish/publisher.ts`](../action/src/publish/publisher.ts)
- Architecture tests: [`outcome`](../packages/ce/src/outcome/architecture.test.ts), [`jev`](../packages/ce/src/jev/architecture.test.ts), [`assessment`](../packages/ce/src/assessment/architecture.test.ts), [`runtime`](../packages/ce/src/runtime/layering.test.ts), [`action`](../action/architecture.test.ts)
