# Requirements Document

## Introduction

This feature implements GitHub issue #15 in rfxlamia/ce, "[M4] E2E scenarios + public demo" (labels `polish`, `runtime`; milestone "M4 Memikat"). It covers R12.3 of `docs/journal/v0.0/requirements.md`. `SPEC.md` is normative (sections 3.2, 4.5, 5.5 and 7.1) and wins on any conflict with this document or the journal.

R12.3 asks for an end-to-end test that runs CE against `examples/demo-app` for at least one `SKIPPED`, one `EVIDENCED` and one `UNSUPPORTED` scenario, with Jev replaced by a recorded fake. The issue adds three things: the scenarios must run in CI, the demo-app and a pre-generated report must be reachable at a public URL, and the milestone ends with a feature freeze. The note on the issue says the dropdown-in-modal scenario was added to the demo-app by issue #10. The issue's "Done when" line is: all three scenarios pass in CI and the public URL works.

The issue has four checklist items. All of them are in scope. Requirement 10 maps each one, and the "Done when" line, to the requirements that cover them.

### Facts verified in the repository

- F1. `packages/ce/src/run/pipeline.e2e.test.ts` already runs `run()` against a real build of `examples/demo-app` with real Chromium, a temporary `cwd`, a `ce.yml` written for a `vite preview` Subject, and a scripted fake gateway. It covers one scenario: the claim "the theme dropdown is fully visible inside the settings modal" resolves to `EVIDENCED`. It reuses `packages/ce/src/jev/fixtures/runtime-dropdown-modal.recordings.json`. No test in the repository runs `run()` on the demo-app for a `SKIPPED` or an `UNSUPPORTED` scenario.
- F2. `ResolveReason` (`outcome/types.ts`) includes `not-required` (the `SKIPPED` reason), `surface-unsupported` (the `UNSUPPORTED` reason) and `evidence-collected` (the `EVIDENCED` reason). `V0_SUPPORTED_SURFACES` is `['browser_ui']`. The Outcome is decided only in `outcome/resolve.ts` (steering "Placement rules").
- F3. The Assessment is decided in deterministic code from Jev probabilities (`assessment/combine.ts`). A claim needs runtime Evidence when `runtimeObservable` is at or above the observable threshold and `checksAdequate` is below the adequate threshold, with an uncertainty band that favors collecting Evidence. The scripted gateway in F1 answers `surface`, `runtime_observable` and `checks_adequate` by question name.
- F4. `examples/demo-app` is a Vite application (`@ce/demo-app`, `vite ^6.0.0`) with a menu toggle, a counter, and a settings modal with a theme dropdown (stays inside the modal) and a language dropdown (extends past the bottom edge of the modal). It has no `vite.config.*`, so its Vite `base` is `/`. Its source has no reference to CE, and `runtime/demo-app.scenario.integration.test.ts` guards that. It has no backend and no unit tests of its own.
- F5. `ChangeContext` inputs come from providers (`git`, `github`, `cli`, `junit`). The test in F1 replaces them through `contextProviders`, so a scenario's Change (changed files with patches), Claims (`--claim`) and Checks (`junit`) are fixed data, not a live git diff. A live git diff defeats recorded answers (run-vertical-slice F11).
- F6. `packages/ce/vitest.config.ts` splits tests into `unit` and `integration` projects. Any test that launches a real browser or spawns the demo-app MUST be named `*.integration.test.ts` or `*.e2e.test.ts`, and `src/test-layout.test.ts` enforces it. `.github/workflows/ci.yml` installs Chromium and runs `npm test` on Node 22.12.0, 24.x and 26.x, so a new `*.e2e.test.ts` runs in CI without a workflow change.
- F7. CI never holds a Jev key for tests. Tests use `jev/fake.ts` (`FakeJevGateway`) or a scripted gateway. `run()` accepts an injected `gateway`, so no `OPENROUTER_API_KEY` or `TYPESAFE_API_KEY` is read.
- F8. `.github/workflows/pages.yml` builds `apps/site` (Vite `base` `/ce/`) and deploys `apps/site/dist` to GitHub Pages at `https://rfxlamia.github.io/ce/`. It already publishes the latest CE report for the site at `/ce/evidence/latest/`. Pages must be enabled once by a repository administrator, because `GITHUB_TOKEN` cannot enable it. The demo-app is not deployed anywhere, and no pre-generated demo-app report exists.
- F9. `run()` writes `run.json`, screenshots and, after a successful bundle write, one self-contained offline `report.html` into `<cwd>/.ce/runs/run-<iso>/` (spec `report-html-evidence-page`). The report loads no network resource. A `SKIPPED` or `UNSUPPORTED` run also writes a bundle and a report.
- F10. `packages/ce/src/jev/catalog.snapshot.json` is checked by `catalog.snapshot.test.ts`, so a catalog change fails CI unless the snapshot is regenerated on purpose. Config keys are in `schemas/ce.schema.json`, generated from the strict zod schema.
- F11. The milestone "M4 Memikat" has a due date of 2026-12-03 and its description states "Feature freeze at the end". No document in `docs/` or `docs/decisions/` defines what the freeze forbids or allows. The latest ADR is `0010-no-progress-stop.md`.

### Design implications

- I1. The three scenarios differ in the Change and Checks that the test supplies, not in the demo-app. `SKIPPED` needs a Change whose Claim is covered by an adequate Check. `UNSUPPORTED` needs a Change whose dominant Surface is not `browser_ui`. `EVIDENCED` is the existing dropdown-in-modal scenario. The Change fixtures name demo-app paths and patches; they do not require new demo-app behavior, which keeps SPEC 4.5 (CE-unaware Subject) intact.
- I2. A `SKIPPED` or `UNSUPPORTED` run ends before the capability runtime. It does not need the Subject, so its test does not need to start the demo-app. R12.3 still names the demo-app as the target, so the scenario's `ce.yml` points at the demo-app and the test asserts the Subject was not started.
- I3. The public demo is static. The demo-app is a client-only Vite build, and the report is one offline HTML file, so both can be served as files from the existing Pages deployment, under a sub-path of `/ce/`, with no server.
- I4. A report generated in CI from the fake gateway is a replay of recorded answers, not a live Jev run. The public page must say so. The pre-generated report also must not depend on `OPENROUTER_API_KEY`, so Pages deployments from `main` never skip it for lack of a key.
- I5. Feature freeze is a process rule, not product code. It is expressed as a recorded decision plus checks that already exist (catalog snapshot, schema staleness tests) and a milestone state that a reviewer can inspect.

## Glossary

- **E2E_Suite**: The set of `*.e2e.test.ts` files under `packages/ce/src/` that run `run()` on the Demo_App with a fake gateway. It includes the existing `run/pipeline.e2e.test.ts`.
- **Scenario**: One E2E_Suite test case, defined by a Change (changed files and patches), a set of Claims, a set of Checks, and the scripted Jev answers it uses.
- **Skipped_Scenario**: The Scenario in which a logic Change is covered by an adequate Check, so the run resolves to `SKIPPED`.
- **Evidenced_Scenario**: The Scenario in which the claim "the theme dropdown is fully visible inside the settings modal" is verified in a browser, so the run resolves to `EVIDENCED`. This is the Scenario of `run/pipeline.e2e.test.ts` (issue #10).
- **Unsupported_Scenario**: The Scenario in which a backend-only Change needs Evidence but no capability exists for its Surface, so the run resolves to `UNSUPPORTED`.
- **Demo_App**: The application in `examples/demo-app` (workspace `@ce/demo-app`).
- **Fake_Gateway**: A `JevGateway` that replays recorded or scripted answers (`FakeJevGateway`, or a scripted gateway like the one in `pipeline.e2e.test.ts`) and makes no network call.
- **Run_Pipeline**: The `run()` function in `packages/ce/src/run/pipeline.ts`.
- **Run_Dir**: The directory `<cwd>/.ce/runs/run-<iso>/` that one run writes.
- **Run_Record**: The `run.json` file in the Run_Dir.
- **Report_File**: The `report.html` file in the Run_Dir.
- **CI_Workflow**: The workflow `.github/workflows/ci.yml`.
- **Pages_Workflow**: The workflow `.github/workflows/pages.yml`.
- **Public_Site**: The GitHub Pages deployment at `https://rfxlamia.github.io/ce/`.
- **Demo_Path**: The sub-path of the Public_Site that serves the built Demo_App. Its value is fixed by the design.
- **Sample_Report_Path**: The sub-path of the Public_Site that serves the Sample_Report. Its value is fixed by the design and differs from `/evidence/latest/`.
- **Sample_Report**: The Report_File of one pre-generated run on the Demo_App, produced in CI with a Fake_Gateway and published at the Sample_Report_Path.
- **Public_Demo**: The Demo_App at the Demo_Path together with the Sample_Report at the Sample_Report_Path.
- **Feature_Freeze**: The state, from the end of milestone "M4 Memikat", in which no new feature is merged. It is recorded in the Freeze_Record.
- **Freeze_Record**: The decision document `docs/decisions/0011-feature-freeze-m4.md` that states what the Feature_Freeze forbids and allows.
- **Outcome**: One of `SKIPPED`, `EVIDENCED`, `UNSUPPORTED`, `ERROR` (SPEC section 7.1).

## Requirements

### Requirement 1: Skipped scenario, covered logic change

**User Story:** As a maintainer, I want an end-to-end test where a Change is already covered by an adequate Check, so that CE is shown to skip when additional Evidence is not required.

#### Acceptance Criteria

1. THE E2E_Suite SHALL contain the Skipped_Scenario, which calls the Run_Pipeline on a Change that modifies counter logic of the Demo_App (`examples/demo-app/src/main.ts`) with one Claim about the counter and one passing Check supplied through the `junit` provider.
2. WHEN the Skipped_Scenario runs, THE Run_Pipeline SHALL resolve to the Outcome `SKIPPED` with the reason `not-required` and the exit code `0`.
3. WHEN the Skipped_Scenario runs, THE Fake_Gateway SHALL answer `checks_adequate` with a probability at or above the adequate threshold of the default configuration and `runtime_observable` with a probability that makes the Assessment not required.
4. WHEN the Skipped_Scenario runs, THE Run_Record SHALL contain the Outcome `SKIPPED` and validate against `schemas/run.schema.json`, and THE Run_Dir SHALL contain one Report_File.
5. WHEN the Skipped_Scenario runs, THE Run_Pipeline SHALL start no Subject and launch no browser, and THE Run_Record SHALL contain no screenshot.
6. THE Skipped_Scenario SHALL assert that the Outcome is not `UNSUPPORTED`, so that `SKIPPED` and `UNSUPPORTED` stay distinct conditions (SPEC section 7.1).

### Requirement 2: Evidenced scenario, dropdown clipping in a modal

**User Story:** As a maintainer, I want the dropdown-in-modal scenario kept as an end-to-end test, so that CE is shown to collect runtime Evidence for a visual Change.

#### Acceptance Criteria

1. THE E2E_Suite SHALL contain the Evidenced_Scenario, which calls the Run_Pipeline on a real build of the Demo_App served by a `vite preview` Subject that the Target_Manager starts from `ce.yml`.
2. WHEN the Evidenced_Scenario runs, THE Run_Pipeline SHALL resolve to the Outcome `EVIDENCED` with the reason `evidence-collected`, the capability `browser_ui` and the exit code `0`.
3. WHEN the Evidenced_Scenario runs, THE Run_Dir SHALL contain at least three PNG screenshots whose first eight bytes are the PNG signature, one Run_Record and one Report_File.
4. WHEN the Evidenced_Scenario runs, THE Run_Pipeline SHALL send exactly one request that carries an image, and no runtime step request SHALL carry an image (decision `jev-gateway-decision`).
5. THE Evidenced_Scenario SHALL replay `runtime-dropdown-modal.recordings.json` for the runtime questions, so that a run needs no Jev key.
6. IF the Evidenced_Scenario test is changed, THEN THE E2E_Suite SHALL keep the existing assertions of `run/pipeline.e2e.test.ts` (outcome, capability, exit code, screenshots, one `run.json`, one `report.html`, empty `stderr`).

### Requirement 3: Unsupported scenario, backend-only change

**User Story:** As a maintainer, I want an end-to-end test where a Change needs Evidence but only a backend is affected, so that CE is shown to report a capability gap instead of a false skip or a false pass.

#### Acceptance Criteria

1. THE E2E_Suite SHALL contain the Unsupported_Scenario, which calls the Run_Pipeline on a Change that modifies only a backend file path (for example a server request handler under `examples/demo-app/`) with one Claim about backend behavior and no adequate Check.
2. WHEN the Unsupported_Scenario runs, THE Fake_Gateway SHALL answer `surface` with the highest probability on a Surface other than `browser_ui` and `checks_adequate` with a probability below the adequate threshold.
3. WHEN the Unsupported_Scenario runs, THE Run_Pipeline SHALL resolve to the Outcome `UNSUPPORTED` with the reason `surface-unsupported`, the Surface that the Assessment selected, and an exit code that `exitCodeFor` returns for `UNSUPPORTED` with the default `output.fail-on`.
4. WHEN the Unsupported_Scenario runs, THE Run_Pipeline SHALL start no Subject and launch no browser, and THE Run_Record SHALL contain no screenshot.
5. WHEN the Unsupported_Scenario runs, THE Run_Record SHALL contain the Outcome `UNSUPPORTED` and validate against `schemas/run.schema.json`, and THE Report_File SHALL state that the Evidence was required and could not be produced.
6. THE Unsupported_Scenario SHALL assert that the Outcome is not `SKIPPED`, so that `UNSUPPORTED` and `SKIPPED` stay distinct conditions (SPEC section 7.1).
7. THE Unsupported_Scenario SHALL NOT add a backend, a server file or a CE-specific test hook to the Demo_App, because the Change is supplied as fixture data (Design implication I1).

### Requirement 4: Scenario isolation and determinism

**User Story:** As a maintainer, I want the three Scenarios to be independent and repeatable, so that CI results do not depend on order, time or the network.

#### Acceptance Criteria

1. THE E2E_Suite SHALL run each Scenario in its own temporary `cwd`, with its own `ce.yml` and its own Run_Dir, and SHALL remove every temporary directory and every Subject process after the Scenario ends.
2. THE E2E_Suite SHALL pass a fixed `now` value to the Run_Pipeline, so that the Run_Dir name is the same on every execution of a Scenario.
3. THE E2E_Suite SHALL construct each Scenario's Change, Claims and Checks through `contextProviders`, and SHALL NOT read the repository's git history.
4. THE E2E_Suite SHALL inject a Fake_Gateway into the Run_Pipeline, and SHALL run with `OPENROUTER_API_KEY` and `TYPESAFE_API_KEY` removed from the environment it passes to `run()`.
5. WHEN any Scenario makes a Jev request that the Fake_Gateway cannot answer, THE E2E_Suite SHALL fail that Scenario with the missing-recording error and SHALL NOT fall back to a network call.
6. FOR ALL orders of the three Scenarios, THE E2E_Suite SHALL produce the same Outcome for each Scenario (order independence).
7. THE E2E_Suite SHALL name every new test file `*.e2e.test.ts`, so that `src/test-layout.test.ts` and the `integration` project of `vitest.config.ts` apply.

### Requirement 5: Scenarios run in CI

**User Story:** As a maintainer, I want all three Scenarios to run and pass in CI without an API key, so that a regression in any outcome path fails the build.

#### Acceptance Criteria

1. WHEN a pull request is opened or updated, or a commit is pushed to `main`, THE CI_Workflow SHALL run the E2E_Suite through `npm test` on every Node version of its matrix.
2. THE CI_Workflow SHALL run the E2E_Suite without a Jev key, and no step of the E2E_Suite SHALL read a repository secret.
3. WHEN any of the three Scenarios fails, THE CI_Workflow SHALL report the `verify` job as failed.
4. THE E2E_Suite SHALL complete each Scenario within the timeout that the existing `pipeline.e2e.test.ts` uses (180 000 ms), and the CI_Workflow SHALL complete the `verify` job within its `timeout-minutes` of 15.
5. THE E2E_Suite SHALL print the Scenario name and the resolved Outcome in the test title, so that a failing CI log names the failing Outcome path.
6. IF the CI_Workflow is changed by this feature, THEN THE CI_Workflow SHALL keep its pinned action commit SHAs and its `permissions: contents: read` setting.

### Requirement 6: Demo_App deployed to a public URL

**User Story:** As a visitor, I want to open the demo application at a public URL, so that I can see the Subject that CE verifies.

#### Acceptance Criteria

1. WHEN the Pages_Workflow runs on a push to `main`, THE Pages_Workflow SHALL build the Demo_App and include the build output at the Demo_Path of the Public_Site.
2. WHEN a visitor requests the Demo_Path, THE Public_Site SHALL respond with HTTP status 200 and the Demo_App page, and every script and stylesheet that the page references SHALL load with HTTP status 200 from under the Demo_Path.
3. THE Demo_App build for the Public_Site SHALL use a Vite `base` that makes its asset URLs resolve under the Demo_Path, and the same build SHALL keep working when served from `/` by `vite preview` in the E2E_Suite.
4. WHEN the Demo_App is deployed, THE Demo_App source SHALL still contain no reference to CE and no CE-only test hook (SPEC section 4.5).
5. WHEN the Public_Site serves the Demo_App, THE Demo_App SHALL keep the menu toggle, the counter and the settings modal with both dropdowns working, as `demo-app.scenario.integration.test.ts` asserts.
6. THE Public_Site SHALL keep serving the Site at its existing paths and `/evidence/latest/` after the Demo_App is added.
7. IF the Demo_App build fails, THEN THE Pages_Workflow SHALL fail the `build` job and SHALL NOT deploy a partial Public_Site.

### Requirement 7: Pre-generated report published

**User Story:** As a visitor, I want to open a real CE report for the demo application without running CE, so that I can see what Evidence looks like.

#### Acceptance Criteria

1. WHEN the Pages_Workflow runs on a push to `main`, THE Pages_Workflow SHALL produce a Sample_Report by running the Run_Pipeline on the Demo_App with a Fake_Gateway, and SHALL publish the Report_File at the Sample_Report_Path of the Public_Site.
2. THE Sample_Report SHALL come from a run whose Outcome is `EVIDENCED`, so that it shows the banner, claims, assessment, step timeline and final screenshot sections.
3. WHEN a visitor requests the Sample_Report_Path, THE Public_Site SHALL respond with HTTP status 200 and a single self-contained HTML file that loads no network resource.
4. THE Pages_Workflow SHALL produce the Sample_Report without `OPENROUTER_API_KEY`, `TYPESAFE_API_KEY` or any other repository secret.
5. THE Public_Demo SHALL state, on a page a visitor reaches from the Sample_Report_Path, that the report is a pre-generated sample built from recorded classifier answers and is not a live Jev run (Design implication I4).
6. THE Sample_Report SHALL contain no secret value and no absolute path of the build machine, as the report's existing no-secrets guarantees require.
7. THE Sample_Report_Path SHALL differ from `/evidence/latest/`, so that the sample and the latest real report of the Site never overwrite each other.
8. IF the Sample_Report cannot be produced, THEN THE Pages_Workflow SHALL fail the `build` job and SHALL NOT publish a placeholder in its place, so that the Public_Demo never serves a missing or stale sample without notice.
9. WHEN the Sample_Report is published, THE Public_Site SHALL provide a link from the Sample_Report_Path to the Demo_Path, and a link from the Demo_Path or the Site to the Sample_Report_Path.

### Requirement 8: Public URL verified

**User Story:** As a maintainer, I want the public URL checked automatically after deploy, so that "the public URL works" is a verified fact and not an assumption.

#### Acceptance Criteria

1. WHEN the `deploy` job of the Pages_Workflow finishes, THE Pages_Workflow SHALL request the Demo_Path and the Sample_Report_Path at the deployed `page_url` and SHALL fail the run when either response status is not 200.
2. WHEN the Pages_Workflow checks the Demo_Path, THE Pages_Workflow SHALL confirm that the response body contains the Demo_App heading text "Demo application".
3. WHEN the Pages_Workflow checks the Sample_Report_Path, THE Pages_Workflow SHALL confirm that the response body contains the Outcome text `EVIDENCED`.
4. THE URL check SHALL send no credential and SHALL read no secret.
5. THE URL check SHALL retry for a bounded time of at most 120 seconds before it fails, because a fresh Pages deployment can take a short time to serve.
6. IF Pages is not enabled for the repository, THEN THE Pages_Workflow SHALL fail with the message of the existing precondition (a repository administrator enables Pages with source "GitHub Actions" once), and THE issue SHALL record that precondition as a manual step.
7. WHEN the issue is closed, THE issue SHALL record the exact public URLs of the Demo_Path and the Sample_Report_Path and the run that verified them.

### Requirement 9: Feature freeze at the end of the milestone

**User Story:** As a maintainer, I want a recorded feature freeze at the end of milestone M4, so that the last phase of the milestone stabilizes what exists instead of adding scope.

#### Acceptance Criteria

1. THE repository SHALL contain the Freeze_Record, which states the freeze date (the due date of the milestone, 2026-12-03, or the date of the last merged M4 issue), the scope it covers and the people who may grant an exception.
2. THE Freeze_Record SHALL list what the Feature_Freeze forbids: a new Outcome, a new Surface or capability, a new Jev question or a change to an existing question text in `jev/catalog.ts`, a new `ce.yml` key, a new Action input, and a new `run.json` field.
3. THE Freeze_Record SHALL list what the Feature_Freeze allows: a fix for a defect in existing behavior, a test, documentation, a dependency security update, and a change to the Site or Public_Demo content.
4. WHEN the Feature_Freeze is in effect, THE CI_Workflow SHALL fail a pull request that changes `packages/ce/src/jev/catalog.snapshot.json`, `schemas/ce.schema.json` or `schemas/run.schema.json` without a matching change to the file that generates it (existing staleness and snapshot tests).
5. THE Freeze_Record SHALL state how an exception is requested and recorded: an issue labelled with the exception reason, linked from the pull request that uses it.
6. WHEN the Freeze_Record is merged, THE issues of milestone "M4 Memikat" that are not closed SHALL be either closed, or moved to a later milestone, or labelled as a defect fix, so that no open M4 issue describes new scope.
7. WHEN the Freeze_Record is merged, THE project README or contributor guide SHALL link to the Freeze_Record.
8. THE Freeze_Record SHALL NOT change the behavior of CE, the Action or the Demo_App.

### Requirement 10: Issue checklist traceability

**User Story:** As a reviewer, I want each checklist item of issue #15 mapped to the requirements that cover it, so that I can confirm nothing was dropped.

#### Acceptance Criteria

1. THE requirements document SHALL map the checklist item "demo-app scenarios: covered logic change → `SKIPPED`; dropdown clipping in modal → `EVIDENCED`; backend-only change → `UNSUPPORTED`" to Requirements 1, 2, 3 and 4.
2. THE requirements document SHALL map the checklist item "E2E tests with the Jev fake in CI" to Requirements 4 and 5.
3. THE requirements document SHALL map the checklist item "Deploy demo-app and a pre-generated report to a public URL" to Requirements 6, 7 and 8.
4. THE requirements document SHALL map the checklist item "Feature freeze at the end of this milestone" to Requirement 9.
5. THE requirements document SHALL map the "Done when" line "all three scenarios pass in CI and the public URL works" to Requirements 5 and 8.
6. THE requirements document SHALL map the reference R12.3 to Requirements 1 to 5, and the note "the dropdown-in-modal scenario is added to demo-app in #10" to Requirement 2.

| Issue item | Requirements |
| --- | --- |
| Scenarios: `SKIPPED`, `EVIDENCED`, `UNSUPPORTED` | 1, 2, 3, 4 |
| E2E tests with the Jev fake in CI | 4, 5 |
| Deploy demo-app and a pre-generated report to a public URL | 6, 7, 8 |
| Feature freeze at the end of this milestone | 9 |
| Done when: all three scenarios pass in CI and the public URL works | 5, 8 |
| Refs: R12.3; dropdown-in-modal added in #10 | 1 to 5; 2 |
