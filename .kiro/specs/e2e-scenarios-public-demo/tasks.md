# Implementation Plan: E2E scenarios + public demo

## Overview

Implements issue #15 (rfxlamia/ce, "[M4] E2E scenarios + public demo") in TypeScript. Work has three independent parts: (1) two new `*.e2e.test.ts` files for the `SKIPPED` and `UNSUPPORTED` scenarios plus an order-independence check, next to the existing `EVIDENCED` scenario; (2) a sample-report generation script and changes to `.github/workflows/pages.yml` that publish the Demo_App at `/ce/demo/` and the Sample_Report at `/ce/sample-report/`, with a post-deploy URL check; (3) ADR 0011 for the M4 feature freeze, linked from the README.

The design has no Correctness Properties section, so no property-based test tasks are included. Tests are example-based. Nothing is written to `examples/demo-app/`, the catalog, or any schema. `run/pipeline.e2e.test.ts` is not modified.

## Tasks

- [x] 1. Add the Skipped scenario E2E test
  - [x] 1.1 Create `packages/ce/src/run/pipeline.skipped.e2e.test.ts`
    - Model it on `run/pipeline.e2e.test.ts` but start no Subject and launch no browser: no `ce.yml` target, no `buildDemoApp`/`startPreview`
    - Use a temp `cwd`, a fixed `now`, and literal `contextProviders` (git: one changed file `examples/demo-app/src/main.ts` with a counter patch; cli: Claim "the counter increments by one per click"; junit: one passing Check)
    - Use a scripted gateway answering `checks_adequate: 0.95` and `runtime_observable: 0.1`, with a default `noul: 0.01` fallback for unknown questions
    - Remove `OPENROUTER_API_KEY` and `TYPESAFE_API_KEY` from the env passed to `run()`
    - Assert `outcome === 'SKIPPED'`, `reason === 'not-required'`, `exitCode === 0`, `outcome !== 'UNSUPPORTED'`, no `error`, and empty `stderr`
    - Assert `run.json` parses with `RunRecordSchema.safeParse`, the Run_Dir has exactly one `report.html`, and no screenshot file exists
    - Put the scenario name and outcome in the test title; use the 180 000 ms timeout; clean up temp dirs in `afterAll`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 4.1, 4.2, 4.3, 4.4, 4.7, 5.5_

- [x] 2. Add the Unsupported scenario E2E test
  - [x] 2.1 Create `packages/ce/src/run/pipeline.unsupported.e2e.test.ts`
    - Same structure as the Skipped test; git provider returns a fixture backend path (e.g. `examples/demo-app/server/orders.ts`) as in-memory data only, and nothing is written to `examples/demo-app/`
    - cli provider supplies the Claim "the order total is recalculated server-side after a discount code is applied"; junit provider returns no checks with status `unavailable` / `not-configured`
    - Scripted gateway answers `surface` with probability 1 on `backend_internal` (0 elsewhere) and `checks_adequate: 0.05`
    - Assert `outcome === 'UNSUPPORTED'`, `reason === 'surface-unsupported'`, `capability === 'backend_internal'`, `outcome !== 'SKIPPED'`, and no `error`
    - Assert `result.exitCode` equals what the pipeline returns under the default `output.fail-on` (design notes that default is `0`), and `exitCodeFor(result, ['unsupported']) === 2` as a direct check
    - Assert `run.json` validates against `RunRecordSchema`, no screenshot exists, and `report.html` states that Evidence was required and could not be produced
    - Check the real wording in `evidence/report/render.ts` before asserting text, and check the real `exitCodeFor` signature in `outcome/exit-code.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 4.1, 4.2, 4.3, 4.4, 4.7, 5.5_

- [x] 3. Scenario order independence and missing-answer behavior
  - [x] 3.1 Add an order-independence test
    - Create `packages/ce/src/run/scenarios-order.e2e.test.ts` that runs the Skipped, Evidenced and Unsupported scenarios in two different fixed orders (adjacent swap) and asserts each yields its expected outcome in both orders
    - To reuse fixtures without duplication, extract the scenario fixtures (providers, scripted gateways, constants) from tasks 1.1 and 2.1 into a `*.testsupport.ts` helper (e.g. `run/scenarios.testsupport.ts`); do not change the assertions of `run/pipeline.e2e.test.ts`
    - Keep the Evidenced scenario using `runtime-dropdown-modal.recordings.json`, a real `vite preview` Subject, and the existing timeout
    - _Requirements: 2.1, 2.2, 2.5, 2.6, 4.5, 4.6_

  - [x] 3.2 Write a unit test for the scripted-gateway fallback
    - In the Skipped or Unsupported test file, assert that an unscripted question name resolves to the low-probability `noul` fallback and does not throw or make a network call
    - _Requirements: 4.4, 4.5_

- [x] 4. Checkpoint - Ensure all tests pass
  - Run `npx vitest run --project integration src/run` and `npx vitest run src/test-layout.test.ts` in `packages/ce`; ensure all tests pass, ask the user if questions arise.

- [x] 5. Implement the sample-report generation script
  - [x] 5.1 Create `packages/ce/src/scripts/generate-sample-report.ts`
    - Export a core function (e.g. `generateSampleReport({ demoDistDir, outDir })`) plus a CLI entry taking `<demoDistDir> <outDir>` so it is testable apart from the CLI
    - Call `run()` directly with the same Claim text, scripted assessor, `contextProviders`, fixed `now` and `runtime-dropdown-modal.recordings.json` as `pipeline.e2e.test.ts`; serve the built demo dir with the `vitePreviewCommand` and port helpers from `runtime/demo-app.testsupport.ts` (check how they handle `base` and a prebuilt dist)
    - Inject the gateway so `OPENROUTER_API_KEY` and `TYPESAFE_API_KEY` are never read
    - Run in a temp `cwd`; copy only `report.html` to `<outDir>/index.html`
    - Insert a fixed inline HTML banner after the opening `<body>` tag: it says the report is a pre-generated sample from recorded classifier answers and not a live Jev run, and links to the demo with a relative link (`../demo/`). It adds no network resource and no absolute path
    - Exit non-zero, and write no placeholder, if `run()` throws, the outcome is not `EVIDENCED`, or the copy fails
    - In a `finally` block, stop the preview server and remove the temp dir
    - Add an npm script `generate:sample-report` in `packages/ce/package.json` only if needed to call the script cleanly with `tsx`, matching how existing scripts are wired
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.8_

  - [x] 5.2 Write integration tests for the script
    - Create `packages/ce/src/scripts/generate-sample-report.integration.test.ts` (it spawns a preview server, so it needs the integration suffix) that builds the demo into a temp dir and calls the core function
    - Assert the output file exists, contains the banner text and the `../demo/` link, contains `EVIDENCED`, and references no `http(s)://` resource
    - Assert the function rejects when the scripted gateway forces a non-`EVIDENCED` outcome and that no output file is written
    - _Requirements: 7.2, 7.3, 7.5, 7.6, 7.8_

- [x] 6. Update the Pages workflow
  - [x] 6.1 Edit `.github/workflows/pages.yml` build job
    - Add a step "Build demo-app for the public demo": `npm run build --workspace @ce/demo-app -- --base /ce/demo/ --outDir ../../apps/site/dist/demo --emptyOutDir`. Run it after the site build, since the site build may clear `dist`. Check the step order and that the site build does not delete `dist/demo`
    - Add a step "Generate sample report" after the demo build and before "Upload Pages artifact", running `npx tsx packages/ce/src/scripts/generate-sample-report.ts apps/site/dist/demo apps/site/dist/sample-report` with both Jev env vars set to empty strings and no secrets
    - Add no `continue-on-error`, so a failed demo build or sample report fails the `build` job before upload
    - Do not add a `vite.config.*` to `examples/demo-app`, and keep existing permissions and pinned action SHAs
    - Keep `/ce/evidence/latest/` and the existing site paths unchanged
    - _Requirements: 6.1, 6.3, 6.4, 6.6, 6.7, 7.1, 7.4, 7.7, 7.8_

  - [x] 6.2 Add the `verify-public-demo` step to the `deploy` job
    - After "Deploy to GitHub Pages", add a `curl` check with 24 retries at 5 s intervals (120 s bound): `ce/demo/` must return 200 and contain "Demo application", and `ce/sample-report/` must return 200 and contain "EVIDENCED"
    - Use the `deployment` step's `page_url` output, check the step `id` in the existing workflow, send no credentials, read no secrets, and emit a `::error::` annotation naming the failed path
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

- [x] 7. Link the demo and the sample report
  - [x] 7.1 Add cross links
    - Add a link from the Site (`apps/site/src/App.tsx`, near the existing `./evidence/latest/` link) to `./sample-report/` and `./demo/`; the site `base` is `/ce/`, so relative links resolve correctly
    - The sample report links back to the demo through the banner added in 5.1
    - Confirm the Demo_App source (`examples/demo-app`) is unchanged and `demo-app.scenario.integration.test.ts` still passes
    - _Requirements: 6.4, 6.5, 7.9_

  - [x] 7.2 Update site tests if any assert the link list
    - Check `apps/site` for tests that cover the link section and extend them for the two new links
    - _Requirements: 7.9_

- [x] 8. Checkpoint - Ensure all tests pass
  - Run `npm run typecheck` and `npm test` from the repository root; also run `npm run build` to confirm the site and demo-app still build. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Write the feature freeze ADR
  - [x] 9.1 Create `docs/decisions/0011-feature-freeze-m4.md`
    - Use the `Status` / `Context` / `Decision` / `Consequences` format of `0010-no-progress-stop.md`
    - State the freeze date (milestone due date 2026-12-03, or the date the last M4 issue merges), the scope (`packages/ce`, `apps/site`, `examples/demo-app`, `action/`, workflow files), and who may grant exceptions
    - List what is forbidden: a new Outcome, Surface or capability, a new or reworded Jev question in `jev/catalog.ts`, a new `ce.yml` key, a new Action input, a new `run.json` field
    - List what is allowed: defect fixes, tests, documentation, dependency security updates, Site and Public_Demo content changes
    - Name the existing enforcement (`catalog.snapshot.test.ts` and the schema staleness checks) and state that no new CI job is added
    - Describe the exception process: an issue labelled `freeze-exception`, linked from the PR that uses it
    - Record the one-time triage of open M4 issues (close, defer to a later milestone, or relabel as a defect fix) as a manual step in `Consequences`
    - State that the ADR itself changes no runtime behavior of CE, the Action or the Demo_App
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.8_

  - [x] 9.2 Link the ADR from the README
    - Add one line to the existing links or decisions section of the root `README.md` pointing to `docs/decisions/0011-feature-freeze-m4.md`
    - _Requirements: 9.7_

- [x] 10. Final checkpoint - Ensure all tests pass
  - Run `make check` (typecheck, test, smoke-pack). Ensure all tests pass, ask the user if questions arise. Manual steps stay outside the code tasks: enabling GitHub Pages once (source "GitHub Actions"), triaging open M4 issues, and recording the public URLs and verifying run in issue #15 on close (Requirements 8.6, 8.7, 9.6).

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Requirement 10 (issue checklist traceability) is documentation inside `requirements.md` and needs no code task. The issue checklist maps as follows: scenarios (tasks 1, 2, 3), E2E with Jev fake in CI (tasks 1 to 4; CI needs no workflow change because `npm test` already runs `*.e2e.test.ts`), public deploy (tasks 5 to 7), feature freeze (task 9). "Done when" is covered by tasks 4, 6.2 and 10
- Requirement 5 (CI) is met without a `ci.yml` change; do not edit `ci.yml`
- No property-based tests: the design omits a Correctness Properties section
- Do not hand-edit generated files (`schemas/*.json`, `catalog.snapshot.json`); this feature should not need to change them

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "9.1"] },
    { "id": 1, "tasks": ["2.1", "9.2"] },
    { "id": 2, "tasks": ["3.1"] },
    { "id": 3, "tasks": ["3.2"] },
    { "id": 4, "tasks": ["4"] },
    { "id": 5, "tasks": ["5.1"] },
    { "id": 6, "tasks": ["5.2", "6.1"] },
    { "id": 7, "tasks": ["6.2", "7.1"] },
    { "id": 8, "tasks": ["7.2"] },
    { "id": 9, "tasks": ["8"] },
    { "id": 10, "tasks": ["10"] }
  ]
}
```
