# Design Document

## Overview

This design implements `requirements.md` for issue #15, "[M4] E2E scenarios + public demo" (milestone "M4 Memikat", due 2026-12-03, "Feature freeze at the end"). It has three independent parts:

1. Two new `*.e2e.test.ts` files that call `run()` from `packages/ce/src/run/pipeline.ts` against `examples/demo-app` fixture Changes, producing the `SKIPPED` and `UNSUPPORTED` scenarios the suite is missing. The `EVIDENCED` scenario already exists (`run/pipeline.e2e.test.ts`, issue #10) and is kept, not duplicated.
2. A change to `.github/workflows/pages.yml` that builds the Demo_App under a sub-path, runs a new sample-report generation step with a scripted fake gateway, and publishes both to the existing GitHub Pages deployment, plus a URL check appended to the `deploy` job.
3. A new ADR, `docs/decisions/0011-feature-freeze-m4.md`, recording what the M4 feature freeze forbids and allows, linked from the README.

`SPEC.md` (sections 3.2, 4.5, 5.5, 7.1) is normative. Nothing here changes the Outcome vocabulary, the catalog, the config schema or the run schema: the three scenarios select Outcomes `resolveOutcome` already produces, and the public demo publishes files the pipeline already writes.

### Research summary

Findings come from reading the code in `packages/ce/src` and the existing specs:

- `run/pipeline.e2e.test.ts` (verified, see requirements F1) is the template to follow: a `beforeAll` that builds the Demo_App into a temp dir with `buildDemoApp`/`vitePreviewCommand` from `runtime/demo-app.testsupport.ts`, a scripted `assessor: JevGateway` answering `surface`, `runtime_observable`, `checks_adequate` by question name, fixed `providers` built inline (not through live git), and a fixed `now`. The `SKIPPED` and `UNSUPPORTED` scenarios need none of the Subject-building steps (I2), only the scripted gateway and `contextProviders`.
- `assessment/combine.ts` reads thresholds from `ConfigDefaults` (`config/defaults.ts:10`): `{ claim: 0.6, observable: 0.6, adequate: 0.7 }`. The existing `EVIDENCED` scenario answers `runtime_observable: 0.95` and `checks_adequate: 0.05`. For `SKIPPED`, `checks_adequate` must be ≥ 0.7; the design uses `0.95`. For `UNSUPPORTED`, `checks_adequate` must be < 0.7 (design uses `0.05`) while `surface` answers a non-`browser_ui` label with probability 1.
- `jev/catalog.ts` `SURFACE_LABELS` is `['browser_ui', 'http_api', 'cli', 'backend_internal', 'native_app', 'non_runtime']`. `backend_internal` is the label for a "backend-only" Change (Requirement 3), matching the issue's own wording.
- `run/pipeline.test.ts:224` already proves `UNSUPPORTED`/`surface-unsupported`/exit code `2` through a unit-level empty-registry path; the new E2E test exercises the same resolution path through the full `run()` pipeline on the Demo_App's real capability registry (`browser_ui` only), so no registry change is needed — the scripted `surface` answer, not an empty registry, drives `UNSUPPORTED` here.
- `packages/ce/vitest.config.ts` runs `src/**/*.{integration,e2e}.test.ts` in the `integration` project with `fileParallelism: false` (one Chromium/preview server at a time). `src/test-layout.test.ts` enforces the naming rule. The `SKIPPED` and `UNSUPPORTED` scenarios start no Subject, so they are cheap even serialized.
- `.github/workflows/ci.yml` already installs Chromium and runs `npm test` on Node `22.12.0`, `24.x`, `26.x` with no secret; a new `*.e2e.test.ts` file needs no workflow change (Requirement 5).
- `.github/workflows/pages.yml` (verified, F8) today: `build` job builds `@ce/site` (`vite.config.ts`: `base: '/ce/'` on `command === 'build'`) and downloads the latest real CE artifact for `/evidence/latest/` with a placeholder fallback (`apps/site/scripts/write-evidence-placeholder.sh`); `deploy` job runs `actions/deploy-pages` with no verification step. The Demo_App is never built or published today. `examples/demo-app/package.json` has `build`/`preview` scripts and no `vite.config.*`, so its implicit `base` is `/`.
- `examples/demo-app/index.html:121` has `<h1>Demo application</h1>`, the heading text Requirement 8.2 checks for.
- `apps/site/src/App.tsx:66` already links to `./evidence/latest/`; `apps/site/src/components/SampleReport.tsx` and `apps/site/src/content/outcomes.ts` are static content describing outcomes, not the generated Sample_Report file.
- The milestone's own description already says "report.html, E2E scenarios, public demo. Feature freeze at the end," confirming scope is this one issue; the issue body has no milestone-close date beyond the due date `2026-12-03`.
- `docs/decisions/0010-no-progress-stop.md` is the most recent ADR and the style template: `Status`, `Context`, `Decision`, `Consequences`.

### Design decisions

| Decision | Choice | Reason |
| --- | --- | --- |
| `Demo_Path` | `/ce/demo/` | Sub-path of the existing Public_Site (`https://rfxlamia.github.io/ce/`), distinct from the site's own routes and from `/evidence/`; `/demo/` names what it serves |
| `Sample_Report_Path` | `/ce/sample-report/` | Differs from `/evidence/latest/` (Requirement 7.7); named for what it is, not reused under `/evidence/` to avoid ever being treated as the "latest real" report |
| Demo_App build `base` for Pages | `/ce/demo/`, passed as `--base` to `vite build`, not a committed `vite.config.*` | Requirement 6.3 requires the **same build** to also work at `/` under `vite preview` in the E2E_Suite; `vite build --base <path>` overrides `base` per invocation without adding a config file the Demo_App would carry permanently (which would break the already-passing `pipeline.e2e.test.ts`, which serves the build at `/`) |
| Where the Sample_Report is generated | A new `sample-report` job in `pages.yml`, running after `build`, calling `ce run` via a small Node script with `FakeJevGateway` and recorded answers reused from `runtime-dropdown-modal.recordings.json` | Reuses the one fixture already proven to yield `EVIDENCED` (Requirement 7.2); keeps the Demo_App build artifact from the `build` job instead of rebuilding |
| How the Sample_Report run avoids a live git diff | The script calls `run()` directly (library entry point, not the CLI) with the same literal `contextProviders` the `EVIDENCED` E2E scenario uses | `run()` from `packages/ce` is already an importable library function (`index.ts` re-export); importing it in a short script run by `tsx` keeps the CI job from depending on a real git history match (F5) |
| URL check mechanism | A `verify-public-demo` step in the `deploy` job, plain `curl` with retry, no new dependency | Requirement 8 asks for status-code and body-substring checks with a bounded retry and no secret; `curl --retry` meets this without a new Action |
| Freeze enforcement | No new CI check; the freeze is a recorded human process (ADR 0011) plus the schema/catalog staleness tests that already exist (`catalog.snapshot.test.ts`, schema generation scripts) | Design implication I5; adding an enforcement job that detects "new scope" is not mechanically well-defined and is explicitly out of scope per Requirement 9.8 ("SHALL NOT change the behavior of CE") |

## Architecture

```mermaid
flowchart TD
    subgraph E2E_Suite["packages/ce/src/run/*.e2e.test.ts"]
        SK["pipeline.skipped.e2e.test.ts\n(new)"]
        EV["pipeline.e2e.test.ts\n(existing, unchanged)"]
        UN["pipeline.unsupported.e2e.test.ts\n(new)"]
    end
    SK --> RUN["run() — packages/ce/src/run/pipeline.ts"]
    EV --> RUN
    UN --> RUN
    RUN --> RES["resolveOutcome — outcome/resolve.ts"]
    RES -->|not-required| SKO["SKIPPED"]
    RES -->|evidence-collected| EVO["EVIDENCED"]
    RES -->|surface-unsupported| UNO["UNSUPPORTED"]

    subgraph CI["CI_Workflow (.github/workflows/ci.yml, unchanged)"]
        NPMTEST["npm test (Node 22.12.0 / 24.x / 26.x)"]
    end
    NPMTEST --> SK
    NPMTEST --> EV
    NPMTEST --> UN

    subgraph Pages["Pages_Workflow (.github/workflows/pages.yml, changed)"]
        BUILDSITE["build @ce/site (base /ce/)"]
        BUILDDEMO["build @ce/demo-app\n--base /ce/demo/\n(new step)"]
        SAMPLE["generate Sample_Report\nrun() + FakeJevGateway\n(new job: sample-report)"]
        LATEST["download latest real report\n(existing, unchanged)"]
        ARTIFACT["upload-pages-artifact"]
        DEPLOY["deploy-pages"]
        VERIFY["verify-public-demo\ncurl Demo_Path + Sample_Report_Path\n(new step)"]
    end
    BUILDSITE --> ARTIFACT
    BUILDDEMO --> ARTIFACT
    SAMPLE --> ARTIFACT
    LATEST --> ARTIFACT
    ARTIFACT --> DEPLOY --> VERIFY
```

### Scenario Changes relative to the Demo_App

The three E2E Scenarios differ only in the fixture Change/Claim/Check they feed `resolveContext`-equivalent `providers`, and in the scripted Jev answers — never in Demo_App behavior (I1):

| Scenario | Changed path (fixture) | Claim | Checks | Scripted key answers | Outcome |
| --- | --- | --- | --- | --- | --- |
| Skipped | `examples/demo-app/src/main.ts` (counter logic) | "the counter increments by one per click" | one passing JUnit check via `junit` provider | `checks_adequate: 0.95`, `runtime_observable: 0.1` | `SKIPPED` / `not-required` |
| Evidenced (existing) | `examples/demo-app/src/main.ts` + `index.html` (dropdown wiring) | "the theme dropdown is fully visible inside the settings modal" | none | `surface: browser_ui=1`, `runtime_observable: 0.95`, `checks_adequate: 0.05` | `EVIDENCED` / `evidence-collected` |
| Unsupported | a fixture backend path, e.g. `examples/demo-app/server/orders.ts` (invented path, not added to the real Demo_App — see below) | "the order total is recalculated server-side after a discount code is applied" | none | `surface: backend_internal=1`, `checks_adequate: 0.05` | `UNSUPPORTED` / `surface-unsupported` |

The Unsupported_Scenario's changed-file path does not need to exist in the real Demo_App tree: `providers.git` in the E2E test is a literal function returning an in-memory `files` array (exactly as the existing `EVIDENCED` test already does — see F5/I1), so the path is fixture data describing a hypothetical backend file, not a real one. This keeps Requirement 3.7 ("SHALL NOT add a backend ... to the Demo_App") trivially satisfied: nothing is written to `examples/demo-app/`.

## Components and Interfaces

### New file: `packages/ce/src/run/pipeline.skipped.e2e.test.ts`

Models `pipeline.e2e.test.ts` but starts no Subject:

```ts
// Skipped_Scenario (issue #15, Requirement 1): a Change already covered by an
// adequate Check resolves to SKIPPED. No Subject is started; no browser is launched.
import { run } from './pipeline.js';
import { FakeJevGateway } from '../jev/fake.js'; // not used; answers are scripted inline like pipeline.e2e.test.ts's `assessor`
// ... scripted gateway answering checks_adequate high, runtime_observable low
// ... providers.git returns a fixed single-file Change under examples/demo-app/src/main.ts
// ... providers.junit returns one passing check
// ... providers.cli returns the counter Claim
describe('run() resolves a covered-by-check Change to SKIPPED', () => {
  it('Skipped_Scenario → SKIPPED', async () => {
    const result = await run({ cwd, env, gateway, cliOptions: { claim: [CLAIM] }, contextProviders: providers, now: () => NOW, stderr });
    expect(result.outcome).toBe('SKIPPED');
    expect(result.reason).toBe('not-required');
    expect(result.exitCode).toBe(0);
    expect(result.outcome).not.toBe('UNSUPPORTED'); // Requirement 1.6
    // run.json validates against schemas/run.schema.json (RunRecordSchema.safeParse)
    // exactly one report.html; no screenshot file; no Subject process started
  });
});
```

Key implementation notes:

- No `ce.yml` `target:` is written and no `buildDemoApp`/`startPreview` call is made, so no browser launches and no port is opened (Requirement 1.5). The pipeline's capability hook is only invoked when `selectCapability` finds an entry for the Assessment's chosen Surface with Evidence required; when the Assessment resolves "not required" before capability selection, the Target_Manager step is never reached. This is the same short-circuit already proven for `SKIPPED` in `run/pipeline.test.ts`'s unit-level tests — the E2E file is the same path through the full `run()`, with real providers wiring instead of mocks.
- Validates `run.json` against `schemas/run.schema.json` using the same approach as `evidence/build.test.ts` (`RunRecordSchema.safeParse`).
- Test title includes the scenario name and resolved outcome, per Requirement 5.5, e.g. `'Skipped_Scenario (counter logic covered by a passing check) resolves to SKIPPED'`.

### New file: `packages/ce/src/run/pipeline.unsupported.e2e.test.ts`

Same shape as the Skipped file, but:

- `providers.git` returns one file whose path signals backend code (not a real demo-app file on disk — see Scenario table), with a patch describing a server-side recalculation.
- `providers.cli` supplies the backend Claim; `providers.junit` returns `{ checks: [], status: { name: 'junit', status: 'unavailable', reason: 'not-configured' } }` (no adequate Check), matching Requirement 3.1 ("no adequate Check").
- The scripted gateway answers `surface` with probability 1 on `backend_internal` and 0 elsewhere (mirrors the existing `assessor`'s `surface` branch, just a different label), and `checks_adequate: 0.05`.
- Assertions: `result.outcome === 'UNSUPPORTED'`, `result.reason === 'surface-unsupported'`, `result.capability === 'backend_internal'` (the Surface the Assessment selected — Requirement 3.3), `result.exitCode === exitCodeFor({ outcome: 'UNSUPPORTED', reason: 'surface-unsupported', capability: 'backend_internal' }, undefined)` which is `2` under the default `output.fail-on` (`outcome/exit-code.ts:20`, default `['error']`... — see note below).
- No Subject started, no screenshot (Requirement 3.4); `run.json` validates against `schemas/run.schema.json`; the rendered `report.html` states Evidence was required and could not be produced (the report's existing `UNSUPPORTED` content, already covered by `report-html-evidence-page`'s fixtures — this test asserts the specific wording appears, not full report structure).
- Asserts `result.outcome !== 'SKIPPED'` (Requirement 3.6).

Note on the default exit code: `DEFAULT_FAIL_ON` (`outcome/exit-code.ts`) is `['error']`, so with no `output.fail-on` override `UNSUPPORTED` returns exit code `0`, not `2` — only `fail-on: unsupported` yields `2` (as `run/pipeline.test.ts:224` sets explicitly). Requirement 3.3 says "an exit code that `exitCodeFor` returns for `UNSUPPORTED` with the default `output.fail-on`" — the design follows the code: the E2E test asserts `result.exitCode === 0` under the pipeline's actual default, and separately asserts `exitCodeFor(result, ['unsupported']) === 2` as a direct unit-style check on the resolution value, so both the default behavior and the configurable `fail-on` path are exercised without contradicting the existing `exitCodeFor` contract.

### Change: `.github/workflows/pages.yml`

Three changes to the `build` job and one new `sample-report` job, plus a new step on `deploy`:

1. **Build the Demo_App** (new step, after "Install dependencies", before "Build site" — order does not matter between the two builds since they are independent workspaces):

   ```yaml
   - name: Build demo-app for the public demo
     run: npm run build --workspace @ce/demo-app -- --base /ce/demo/ --outDir ../../apps/site/dist/demo --emptyOutDir
   ```

   This runs `vite build` with an explicit `--base` and `--outDir` that writes straight into the site's `dist/` tree, so one `upload-pages-artifact` step (already present, unchanged) picks it up. No `vite.config.*` is added to `examples/demo-app` (Requirement 6.4 — source stays untouched); the override is purely a CLI flag for this one Pages build, while `vite preview`/`vite build` invocations in the E2E_Suite and local dev keep the implicit `base: '/'` (Requirement 6.3).

2. **New job `sample-report`**, running in parallel with `build` is unnecessary complexity since it needs the demo-app's built output; instead it runs as a second step sequence inside `build`, after the Demo_App build step and before "Upload Pages artifact":

   ```yaml
   - name: Generate sample report
     env:
       # Explicitly cleared, defense in depth: the job has no Jev secret anyway.
       OPENROUTER_API_KEY: ''
       TYPESAFE_API_KEY: ''
     run: npx tsx packages/ce/src/scripts/generate-sample-report.ts apps/site/dist/demo apps/site/dist/sample-report
   ```

   `packages/ce/src/scripts/generate-sample-report.ts` is a new script (alongside the existing `generate-config-schema.ts`, `generate-run-schema.ts`, `update-catalog-snapshot.ts` in the same directory) that:
   - imports `run` from `../run/pipeline.js` and `FakeJevGateway`/recordings from `../jev/fake.js` and `../jev/fixtures/runtime-dropdown-modal.recordings.json`, matching `pipeline.e2e.test.ts`'s approach exactly (same Claim text, same scripted assessor, same fixed `now`);
   - starts a `vite preview`-equivalent static server over the first CLI argument (the already-built demo dir) using the same `vitePreviewCommand`/port-picking helpers from `runtime/demo-app.testsupport.ts` (that file is `.testsupport.ts`, importable from a script — it is not a `.test.ts` file excluded from the build, and `prepack`'s `tsc -p tsconfig.build.json` already excludes `*.testsupport.ts` from the published package, which is irrelevant here since the script runs through `tsx` against `src/` directly, the same way `verify:jev-image` and `update:catalog-snapshot` already do);
   - calls `run()` with `cwd` set to a temporary directory, writes `run.json`/screenshots/`report.html` there, then copies `report.html` (only — Requirement 7.3's "single self-contained HTML file") to the second CLI argument as `index.html`;
   - exits non-zero (failing the step, and so the `build` job — Requirement 7.8) if the resolved outcome is not `EVIDENCED`, if `run()` throws, or if the copy fails, instead of writing any placeholder;
   - never reads `OPENROUTER_API_KEY`/`TYPESAFE_API_KEY` itself (it supplies a `gateway` to `run()`, so `createJevGateway`/`requireJevCredentials` are never reached — same mechanism `pipeline.e2e.test.ts` already relies on).

   A short banner line is injected into the copied report noting it is a pre-generated sample from recorded answers, not a live run (Requirement 7.5) — implemented as a small fixed HTML fragment inserted by the script right after the opening `<body>` tag of the rendered report, with a link to the Demo_Path, and the Demo_App's build step/Pages index gets a reciprocal link to the Sample_Report_Path (Requirement 7.9). Because `report.html` is otherwise generated by `evidence/report/render.ts` and must stay self-contained and offline (F9), the inserted fragment uses only inline content and relative links (`../demo/`, no absolute host), so it adds no network resource and no secret or absolute build-machine path (Requirement 7.3, 7.6).

3. **`verify-public-demo` step**, appended to the existing `deploy` job after "Deploy to GitHub Pages":

   ```yaml
   - name: Verify the public demo and sample report
     run: |
       base="${{ steps.deployment.outputs.page_url }}"
       check() {
         for i in $(seq 1 24); do
           body="$(curl -fsS "$base$1" || true)"
           if [ -n "$body" ] && printf '%s' "$body" | grep -qF "$2"; then
             echo "ok: $1"; return 0
           fi
           sleep 5
         done
         echo "::error::public demo check failed for $1"; return 1
       }
       check "ce/demo/" "Demo application"
       check "ce/sample-report/" "EVIDENCED"
   ```

   24 retries × 5 s is a 120 s bound (Requirement 8.5). `curl` sends no credential and the step reads no secret (Requirement 8.4). This step runs after `actions/deploy-pages`, which already exposes `page_url`.

No change is made to `CI_Workflow`'s pinned action SHAs or `permissions: contents: read` (Requirement 5.6 does not apply — only `pages.yml` is touched, and its existing `permissions` blocks are unchanged by this design).

### New file: `docs/decisions/0011-feature-freeze-m4.md`

Follows the `0010-no-progress-stop.md` template (`Status` / `Context` / `Decision` / `Consequences`), stating:

- Freeze date: the milestone due date, `2026-12-03` (Requirement 9.1), scope: all of `packages/ce`, `apps/site`, `examples/demo-app`, `action/` (none exists yet), and the repository's workflow files.
- Forbidden during the freeze (Requirement 9.2): a new Outcome value, a new Surface or capability entry, a new or reworded Jev question in `jev/catalog.ts`, a new `ce.yml` config key, a new GitHub Action input, a new `run.json` field.
- Allowed during the freeze (Requirement 9.3): defect fixes, tests, documentation, dependency security updates, Site/Public_Demo content changes.
- Mechanism already in place that keeps the forbidden list honest (Requirement 9.4): `packages/ce/src/jev/catalog.snapshot.test.ts` and the schema-generation staleness checks already fail a PR that edits `catalog.snapshot.json`, `schemas/ce.schema.json` or `schemas/run.schema.json` without regenerating from source — no new CI job is added.
- Exception process (Requirement 9.5): an issue labelled `freeze-exception` with the reason, linked from the PR that relies on it.
- A closing note that every open M4 issue is triaged to closed / deferred to a later milestone / relabelled as a defect fix once this ADR merges (Requirement 9.6) — a one-time manual step recorded in the ADR's `Consequences`, not automated.
- A link added from the project README (a new line under its existing links section) to the ADR (Requirement 9.7).
- An explicit statement that the ADR itself changes no runtime behavior (Requirement 9.8).

## Data Models

No new persisted data model. The design reuses:

- `RunRecord` / `schemas/run.schema.json` (existing, `evidence/schema.ts`) for every scenario's `run.json`, validated with `RunRecordSchema.safeParse` exactly as `evidence/build.test.ts` already does.
- The `report.html` document produced by `evidence/report/render.ts` (existing, unchanged) for both the E2E Scenarios and the Sample_Report. The Sample_Report build step copies this file verbatim and prepends one static HTML fragment (new, but not a schema — a literal string constant in `generate-sample-report.ts`).
- `Jev_Request` / `Jev_Response` (existing, `jev/types.ts`, `jev/gateway.ts`) for every scripted gateway answer in the new E2E tests and the sample-report script.

This feature adds no field to any schema and no new config key, consistent with the freeze's own forbidden list (self-consistency check: Requirement 9.2 vs. this design's scope).

## Testing Approach: Why No Correctness Properties Section

This feature is end-to-end test orchestration (fixed scripted scenarios, one Pages workflow change, one static ADR) and a GitHub Actions/CI deployment change, not a pure function with a wide input space. There is no parser, serializer, or business-logic transformation under test here: the three Scenarios are each a single fixed input exercising a known outcome path, the Pages workflow change is infrastructure configuration, and the ADR is documentation. None of this fits "for all inputs X, the behavior P(X) holds."

Property-based testing is inappropriate for this feature's surface, per the standard exclusions:

- The three E2E Scenarios are integration-classified: each is one fixed Change/Claim/Check/scripted-answer combination chosen to land on one specific Outcome; there is no meaningful input variation to generate (a Scenario that generated random Changes would stop reliably testing "this specific checklist item from issue #15"). Order-independence (Requirement 4.6) is checked by running the fixed set of three Scenarios in more than one order within the existing deterministic test suite, not by generating arbitrary orderings — a vitest sequential rerun with the three fixed scenarios in two orders is an example-based check, not a universal property.
- The Pages workflow and its URL check are integration/smoke-classified: deploying and then checking a known path for a known expected substring is deterministic infrastructure behavior, not logic whose output varies meaningfully with input.
- The ADR is documentation; it has no executable behavior to test.

The underlying pipeline logic this feature exercises (`resolveOutcome`, `exitCodeFor`, `assess`/`combine.ts`) already has its own property-based test suites in their owning specs (`outcome-resolver`, `run-vertical-slice`, `claims-assessment-eval`) — this design does not duplicate that coverage. The Correctness Properties section is therefore omitted, per the workflow's own PBT-applicability rule, and the Testing Strategy below uses example-based end-to-end, integration and smoke tests throughout.

## Error Handling

- **E2E test failure modes.** If a scripted gateway is asked a question it has no answer branch for, the existing pattern (`pipeline.e2e.test.ts`'s `assessor`, falling through to a default `{ type: 'noul', noul: 0.01 }`) is kept in the two new scripted gateways, so an unanticipated question name never throws `undefined`-shaped data into `run()`; it degrades to a low-probability noul answer, which the test's assertions would then catch as a wrong Outcome rather than a crash — matching Requirement 4.5's "fail that Scenario with the missing-recording error" intent for the `FIXTURE`-replaying Evidenced scenario (where `FakeJevGateway` already throws on a missing recording) while giving the two new scripted (not fixture-replaying) gateways an explicit, deterministic fallback instead of a thrown error, since they answer by rule rather than by recorded lookup.
- **Pipeline-level errors inside a Scenario.** `run()` never throws (design decision already established by `run-vertical-slice`); a stage failure becomes `ERROR` in the `ResolvedRun`. Each new E2E test asserts `result.error` is undefined and the specific expected Outcome, so a regression that turns a Scenario into `ERROR` fails loudly with the actual error stage in the assertion diff.
- **`generate-sample-report.ts` failures.** The script treats three cases as hard failures (non-zero exit, no placeholder written): `run()` throwing, `run()` resolving to any Outcome other than `EVIDENCED`, and the final `copyFile`/write of the Sample_Report failing. This directly implements Requirement 7.8. The script always stops its own preview server and removes its own temporary directory in a `finally` block, mirroring `DemoAppCleanup` from `runtime/demo-app.testsupport.ts`, so a failed run does not leave an orphaned process in the CI runner.
- **`verify-public-demo` failures.** A failed `check` function call exits non-zero and prints a `::error::` annotation naming which path failed, failing the `deploy` job (Requirement 8.1). The retry loop (24 × 5 s) only retries on a non-200 response or a missing substring, not on an unrelated `curl` exit status beyond "could not connect yet," which is treated the same as not-ready-yet (`|| true` on the `curl` call, then an empty-body check) rather than a distinct error path, keeping the script simple and matching the bounded-retry requirement.
- **Pages build failures.** The existing `build` job behavior (fail without deploying a partial site) is unchanged and now additionally covers the Demo_App build step and the sample-report generation step, since both run inside the same job before "Upload Pages artifact" — a failure in either stops the job before any artifact is uploaded, satisfying Requirement 6.7 and 7.8 with the job's existing all-or-nothing step ordering (no new `continue-on-error` is introduced).
- **Freeze exception handling.** Not a runtime error path; the ADR's exception process (an issue + PR link) is a human process, with no code path to fail.

## Testing Strategy

**Unit/example-based tests** (no property-based tests — see Correctness Properties):

- `packages/ce/src/run/pipeline.skipped.e2e.test.ts` (new): one `it` proving the Skipped_Scenario resolves to `SKIPPED`/`not-required`/exit `0`, no Subject started, no screenshot, `run.json` valid against `schemas/run.schema.json`, and `outcome !== 'UNSUPPORTED'` (Requirements 1.1–1.6).
- `packages/ce/src/run/pipeline.unsupported.e2e.test.ts` (new): one `it` proving the Unsupported_Scenario resolves to `UNSUPPORTED`/`surface-unsupported`/the selected Surface, the default-`fail-on` exit code and the `fail-on: unsupported` exit code `2` via a direct `exitCodeFor` call on the resolution, no Subject started, no screenshot, `run.json` valid, report text about required-but-unproducible Evidence present, and `outcome !== 'SKIPPED'` (Requirements 3.1–3.6).
- `run/pipeline.e2e.test.ts` (existing): kept as-is; Requirement 2.6 is satisfied by not touching this file.
- A small new scenario-order test (either a third describe block appended to one of the two new files, or a short `run/scenarios-order.e2e.test.ts`) that runs the three Scenarios (Skipped, Evidenced, Unsupported) in two different fixed orders within one test file and asserts each produces its expected Outcome in both orders, directly exercising Requirement 4.6 as an example-based check over the fixed, finite set of orderings relevant here (3! = 6 possible orders; checking 2 distinct orders that swap adjacent pairs is sufficient to catch any shared-mutable-state bug between Scenarios, since vitest already parallelizes nothing within the `integration` project — `fileParallelism: false`).
- Requirements 4.1–4.5, 4.7 (temp `cwd`/`ce.yml`/Run_Dir per Scenario, cleanup, fixed `now`, `contextProviders`-only Context construction, no live git read, injected Fake_Gateway with both Jev env vars removed, `*.e2e.test.ts` naming) are satisfied by each new test file following the exact structural pattern of `pipeline.e2e.test.ts` (`DemoAppCleanup`, `makeTempDir`, `now: () => NOW`, literal `providers`, `delete env['OPENROUTER_API_KEY']`/`delete env['TYPESAFE_API_KEY']`) — no new test asserts these mechanics directly beyond what the existing file's pattern already guarantees by construction, except Requirement 4.5 (missing-recording failure), which is covered by the fallback-answer behavior documented under Error Handling plus one explicit `it.fails`-free assertion that an intentionally-unscripted question name in a throwaway gateway variant still yields a *wrong, not crashing* resolution — added as a short unit test in whichever of the two new files is simplest to extend, or omitted if the fallback-noul behavior is judged by the implementer to make a dedicated test redundant with the existing `FakeJevGateway` missing-recording test already covering the fixture-replay path for the Evidenced scenario.
- `packages/ce/src/scripts/generate-sample-report.test.ts` or `.integration.test.ts` (new, named per the `*.integration.test.ts` convention since it spawns a preview server): runs the script's exported core function (not just the CLI entry) against a pre-built demo dir, asserting it writes a Sample_Report file, the file contains the pre-generated-sample banner text and a link to the Demo_Path, the file is self-contained (no remaining `http(s)://` reference apart from inert text), and that it exits/throws when the scripted gateway is made to answer a non-`EVIDENCED` path (simulating Requirement 7.8 at the unit level without needing the real Pages workflow).
- `docs/decisions/0011-feature-freeze-m4.md` has no executable test; its presence and the README link are checked manually as part of PR review, matching how `0010-no-progress-stop.md` was reviewed (no test file accompanies that ADR either).
- `pages.yml` changes are not executed by `npm test`; they are validated by the `verify-public-demo` step at deploy time (Requirement 8) and by a maintainer's manual review of the workflow diff before merge, consistent with how `pages.yml`'s existing placeholder-fallback logic has no unit test today.

**What stays unchanged and continues to guard this feature indirectly:**

- `src/test-layout.test.ts` enforces the `*.e2e.test.ts`/`*.integration.test.ts` naming on both new pipeline test files automatically.
- `outcome/architecture.test.ts` continues to forbid any Outcome literal outside `outcome/resolve.ts`; the new E2E tests only compare `result.outcome === 'SKIPPED'`/`'UNSUPPORTED'` with `===`, matching the existing `pipeline.e2e.test.ts`'s `'EVIDENCED'` comparison style, so no new source file risks tripping rule (d).
- `catalog.snapshot.test.ts` and the schema-staleness tests continue to be the freeze's practical enforcement; no new test is added for Requirement 9.4 because the existing ones already do this.
