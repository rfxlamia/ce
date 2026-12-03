# Implementation Plan: Final image opaque export experiment (issue #91)

## Overview

This plan follows `requirements.md` (R1 to R16) and `design.md` (revision 2) in this directory. It is ordered by the five human approval gates of R14. A task never starts before the Gate it names is recorded by a human in an Approval_Record. An agent or a script does not mark a Gate as passed (R14.6).

Current state (2026-12-02): the specification is written, Gate 1 is complete for offline tooling in `spike/`, the offline benchmark tooling is implemented under `spike/image-format-benchmark/` (tasks 2.1 to 2.5, 3.1 to 3.3, 4.1 to 4.3 and 6.1), and the synthetic dry-run passes on Windows and Linux. No file under `packages/` changed, no dependency was added (`npm ci` installed the locked set), and no real Jev request was sent. No real request is authorized until Gate 2.

Core numbers (from `design.md`):

| Part | Requests |
| --- | --- |
| Core: P1, P2, N1, N2 x A, A′, B, C x 10 | 160 |
| Control: K1 x Control, A-identity x 10 | 20 |
| Preflight allowance | at most 5 |
| Cap, including preflight and every network attempt | 185 |

Gate summary:

| Gate | Approves | Tasks it unlocks |
| --- | --- | --- |
| 1 | The Experiment_Design, the Ground_Truth labels, amendments C1 to C9, the governance reading of ADR 0011 for `spike/` | Phases 2 to 4 |
| 2 | Real execution, the 185-request cap, the verified maximum cost and per-request bound | Phase 5 and the live part of Phase 6 |
| 3 | The measured results and the format decision (or "no change") | Phase 7 results, the design of Phase 8 |
| 4 | The production implementation and any dependency | Phases 8 and 9 |
| 5 | The tests and the acceptance criteria | Opening the pull request (10.4) |

Conventions for every task:

- Tests use the Fake_Gateway. No test and no CI step makes a real Jev request (R1.5, R1.6, R14.10).
- Tests that launch Chromium are named `*.integration.test.ts` (R15.5, `src/test-layout.test.ts`).
- Generated files are regenerated with their documented command and never edited by hand. If a freeze guard test fails (catalog snapshot, `ce.schema.json`, `run.schema.json`), stop and ask the maintainer for a `freeze-exception` (ADR 0011).
- Experiment tooling lives only in `spike/image-format-benchmark/` (design.md, "Implementation location"). No production module imports it (R15.4). Where a task below names `packages/ce/src/scripts/image-benchmark/`, read `spike/image-format-benchmark/`.
- No credential value is written to any file (R10.6). The agent never writes `gate2-approval.json`.
- No new dependency (design, "Existing infrastructure reviewed").

Requirement coverage:

| Requirement | Tasks |
| --- | --- |
| R1 | 1.1, 5.3, 6.3, 8.2, 9.1, 10.2 |
| R2 | 1.2, 1.4 |
| R3 | 2.2, 2.4, 2.5, 5.3 |
| R4 | 1.4, 2.2, 2.3 |
| R5 | 2.3, 2.4, 6.2 |
| R6 | 2.1, 2.4, 4.2 |
| R7 | 2.5, 3.1, 5.3 |
| R8 | 6.1, 6.2, 7.1 |
| R9 | 1.2, 6.1, 6.2 |
| R10 | 2.5, 3.1, 5.1, 10.3 |
| R11 | 2.5, 4.2, 5.4 |
| R12 | 8.1, 8.2, 8.3, 9.3 |
| R13 | 8.2, 9.1, 9.2 |
| R14 | every task names its Gate |
| R15 | 2.1, 3.1, 3.2, 3.3 |
| R16 | 7.2, 10.1, 10.2 |

## Tasks

### Phase 1. Specification completion

- [x] 1.1 Write `requirements.md`
  - Description: Translate the acceptance criteria of issue #91 and the human constraints into 16 EARS requirements.
  - Requirements: R1 to R16
  - Dependencies: none
  - Deliverables: `requirements.md`
  - Validation: Format validated when the tool was available. Not edited since.
  - Gate: none (documentation)
  - Checklist:
    - File exists (done)
    - Not edited in revision 2 (amendments are proposals only) (done)
- [x] 1.2 Write `design.md` (revision 2)
  - Description: Experiment_Design and Analysis_Plan with the human's decisions applied: variants A, A′, B, C, Control, A-identity; D1 deferred, D2 excluded; comprehensive configuration; 185-request cap; Case proposals; inspection requirements; Case-level analysis; cost controls; freeze review; conflicts and amendments.
  - Requirements: R2, R9
  - Dependencies: 1.1
  - Deliverables: `design.md`
  - Validation: Every section the human requested exists. Conflicts C1 to C8 listed with exact text and a minimal amendment.
  - Gate: none to write. Gate 1 to approve (1.4).
  - Checklist:
    - Variants and factor separation written (done)
    - Cases, labels, reasons, source references and a capture procedure written, with no invented screenshot file (done)
    - Threshold verified in source (done)
    - Request count and normalized cost model written, with no unverified price (done)
    - Package exposure verified (done)
- [x] 1.3 Write `tasks.md` (revision 2)
  - Description: This file.
  - Requirements: R14
  - Dependencies: 1.2
  - Deliverables: `tasks.md`
  - Validation: Each task has an id, traceability, dependencies, deliverables, validation, a Gate and a checklist.
  - Gate: none
  - Checklist:
    - Ten phases present (done)
    - Every task names its Gate (done)
- [x] 1.4 Gate 1: approve the Experiment_Design (complete for offline tooling in `spike/` only; see the Gate 1 record in `design.md`)
  - Description: The human reads `design.md`, verifies the Ground_Truth labels after viewing S1 and S2 (captured offline outside the repository during pre-Gate 1 preparation), obtains the maintainer's freeze confirmation, and records the approval. Amendments C1 to C8 were approved and applied on 2026-12-02 (see the "Amendment record" in `requirements.md`).
  - Requirements: R2, R4, R9, R14.1, R14.6
  - Dependencies: 1.2, 1.3
  - Deliverables: An Approval_Record naming Gate 1, its author and date. If amendments are approved, the human updates `requirements.md` or instructs an update. A maintainer comment on issue #91 about the freeze, or an open `freeze-exception` issue.
  - Validation: Every item of the Gate 1 checklist in `design.md` is ticked by the human.
  - Gate: Gate 1 (the task is the gate)
  - Status (2026-12-02): Gate 1 is complete for offline experimental tooling in `spike/image-format-benchmark/` only. It is not authorization of live API execution (Gate 2), of any production change (Gate 4), or of anything under `packages/`. Human: approved Gate 1, the labels P1, N1, P2, N2 and K1, C1 to C8, C9 (the spike location, a human design decision), the design, the analysis plan, the architecture, the 185-attempt maximum and the cost methodology (methodology only, no approval to spend). Maintainer: `rfxlamia` approved PR #104 (review 6146298105, commit 0472dc1, empty body), which covers the three documentation files at that commit and nothing else. It is not an approval of C9, of the tooling or of its location. Governance reading: ADR 0011 scopes the freeze to `packages/ce`, `apps/site`, `examples/demo-app`, `action/` and workflows. `spike/` is outside it, and the ADR requires a maintainer exception only for forbidden changes, so no separate maintainer approval applies to tooling in `spike/`. The maintainer has not confirmed this reading.
  - Note: The Ground_Truth of P1, N1, P2 and N2 is verified on S1 and S2, which do not exist until captured. The capture needs no key and no network, but it is benchmark code. The human chooses either (a) to capture S1 and S2 by hand following the procedure in `design.md` and attach them, or (b) to grant Gate 1 conditionally on label confirmation after task 2.3, which then returns to the human before any later task.
  - Checklist:
    - Amendments C1 to C8 approved and applied (2026-12-02) (done)
    - Labels confirmed on the actual images (2026-12-02) (done)
    - Maintainer freeze confirmation: not required for the `spike/` location (ADR 0011 scope analysis, recorded in `design.md`); the PR #104 review is recorded as documentation approval only. It is required again at Gate 4 for anything under `packages/`. (done)
    - Approval_Record written by a human (the human's session messages of 2026-12-02, transcribed in the Gate 1 record of `design.md`) (done)
### Phase 2. Benchmark tooling implementation

All tasks in this phase need Gate 1. Nothing under `packages/` changes. Implemented under `spike/image-format-benchmark/`, which is outside the ADR 0011 freeze scope by the agent's reading of the ADR (the maintainer has not confirmed it). Five source files plus `capture.ts`.

- [x] 2.1 `inspect.ts` and `inspect.test.ts`
  - Status (2026-12-02): done. Evidence: 12 tests in `inspect.test.ts` pass.
  - Description: Pure PNG and JPEG reader. Verify the signature, chunk order and CRCs, inflate and unfilter IDAT, report color type, bit depth, interlace, ancillary chunks, dimensions, SHA-256, alpha minimum and maximum, and the count of pixels with alpha below 255. For JPEG read SOI, EOI, SOF precision, components and dimensions. Export `decodePng()` returning RGBA or RGB pixels. Never infer the format from an extension or a MIME type.
  - Requirements: R5.2, R6.1, R6.2, R6.4, R6.5, R15.3
  - Dependencies: 1.4
  - Deliverables: `inspect.ts`, `inspect.test.ts`
  - Validation: Tests with generated RGB, RGBA (all 255), RGBA with one non-opaque pixel, a bad CRC, `gAMA`/`sRGB`/`iCCP` chunks, a JPEG, and a PNG with a `.jpg` name. Written first, failing before the code.
  - Gate: Gate 1
  - Checklist:
    - Color type and bit depth read from bytes
    - Alpha statistics correct
    - CRC and chunk-order check tested
    - Format by content, not by name
- [x] 2.2 `run.ts`: config, schedule, budget guard, counting fetch, writer
  - Status (2026-12-02): done. Evidence: 30 tests in `run.test.ts` pass (Fake_Gateway runs, the 185 cap, the budget guard, the secret canary, the CI and key checks). CLI refusals checked without any network: no approval gives exit 2, CI set gives exit 2, key missing gives exit 3 and names only the variable.
  - Description: A zod schema and loader for `experiment.json` (Cases, claims, labels, source SHA-256, JPEG quality, `n`, seed, encoder settings), failing on a hash mismatch or a missing label. A seeded schedule that shuffles all cells each round. A budget guard with the normalized per-million cost formula, a per-request bound, the stop-before-exceed rule and the cap that counts every network attempt. A counting `fetch` wrapper passed to `sendFinalImage()`. A `--dry-run` stub `fetch`. A record writer that appends one JSON line before the next request, imports `REACHED_THRESHOLD`, writes failed Samples with a null probability, keeps only the `state_reached` probability, and scans each line for the key value. The CI refusal, missing-key error and approval-file check run before the key is read.
  - Requirements: R3.1 to R3.7, R7.1 to R7.6, R10.1 to R10.5, R15.1
  - Dependencies: 1.4, 2.1
  - Deliverables: `run.ts`, `run.test.ts`
  - Validation: Unit tests with the Fake_Gateway cover: the record fields, the failed-request record (`image-timeout`, `image-rate-limit`, `image-multipart-400`), stop at the cap of 185 including preflight, stop before a request that could exceed the remaining budget, a failed request charged at the bound, a request cost above the bound stopping the run, the arithmetic of 1,000,000 tokens at a per-million price, the boundary `p = 0.7` resolving `reached`, CI refusal, missing-key message naming the variable only, a canary key never appearing in output, and the same seed giving the same schedule with each (Case, variant) appearing exactly `n` times.
  - Gate: Gate 1
  - Checklist:
    - Every attempt counted, including failed ones
    - No retry by the runner
    - No second threshold constant
    - Live mode impossible without `--approval`
    - Costs use per-million normalization
- [x] 2.3 `variants.ts`, `variants.integration.test.ts` and the `capture` step
  - Status (2026-12-02): done. Evidence: 3 Chromium tests in `variants.integration.test.ts` pass. `generate` wrote 18 variant files with dimensions and RGB equality verified. `capture` reproduced the approved S1 and S2 SHA-256 values.
  - Description: `capture` builds `examples/demo-app` with `buildDemoApp()`, serves it with `startPreview()`, opens a 1280x1967 viewport at device scale factor 1, produces S1 (open settings, open theme list) and S2 (open settings, open language list) through `measureFullPageClip()` and `takeScreenshot()`, and prints dimensions, color type and SHA-256. `generate` produces A through `resizePngInBrowser()`, A′ and B through a small `node:zlib` encoder (color types 6 and 2, level 6, filter 0, no ancillary chunks), C and A-identity through one in-page canvas helper (C at quality 0.92, drawn 1:1 from A's pixels). The K1 image is the existing fixture, referenced by path and SHA-256.
  - Requirements: R3.2, R3.4, R4.1, R4.5, R5.1 to R5.3, R5.6, R11.3, R11.4, R11.5
  - Dependencies: 2.1, 1.4
  - Deliverables: `variants.ts`, `variants.integration.test.ts`, `sources/S1.png` and `sources/S2.png` (after the human's check), `experiment.json`
  - Validation: Integration test on a small generated page: A is color type 6, A′ is 6, B is 2, C is JPEG, all tall variants have the `fitWithin()` size, A, A′ and B have equal RGB values, A-identity keeps the source size. The same inputs give the same SHA-256 for A′ and B on one platform. Captured S1 and S2 are reported with their real dimensions. The expected 1280x1967 is confirmed or corrected.
  - Gate: Gate 1
  - Checklist:
    - No re-capture between variants
    - RGB equality asserted by decoding
    - Capture uses the production screenshot path
    - Offline and runs on Windows and Linux (Linux verified in task 4.3) (done)
- [x] 2.4 `inspect` subcommand over the experiment
  - Status (2026-12-02): done. Evidence: `inspect` ran on the real sources and variants (`inspection/inspection.md` and `.json`). RGB(A) = RGB(A_prime) = RGB(B) holds for P1, N1, P2 and N2. The optional `alpha: false` probe was measured once by a throwaway preparation script (color type 6) and is not part of the CLI.
  - Description: Run the inspection of design section "Image inspection requirements" over every source and variant: original screenshot color type, canvas export color type, alpha across all pixels, RGB equality of A, A′ and B, dimensions, PNG validity, JPEG MIME and dimensions, the no-resize or resize path per source, and the optional `alpha: false` canvas probe.
  - Requirements: R5.2, R6.1 to R6.5
  - Dependencies: 2.1, 2.3
  - Deliverables: `cli.ts` subcommand `inspect`, `inspection/inspection.json`, `inspection/inspection.md`
  - Validation: The report states measured values only and does not name the alpha channel as the root cause. A single differing RGB value fails the run.
  - Gate: Gate 1
  - Checklist:
    - Every item of the inspection list covered
    - No network, no key
- [x] 2.5 `cli.ts`, the npm script and the package boundary
  - Status (2026-12-02): done. Evidence: The spike typecheck and the root `npm run typecheck` pass. No file under `packages/`, `action/`, `examples/`, `apps/` or `.github/` references the spike. Location changed to `spike/image-format-benchmark/` (design.md, "Implementation location"). No `package.json` script was added in `packages/ce`.
  - Description: Argument parsing for `capture`, `generate`, `inspect`, `run` (`--dry-run`, `--config`, `--approval`, `--allow-ci`) and `analyze`. Add one `experiment:image-format` script to `packages/ce/package.json` in the style of `verify:jev-image`. Add a guard test that no file outside `scripts/` imports `scripts/image-benchmark/`. Confirm `tsconfig.build.json` still excludes `src/scripts/**` and `npm pack` output contains no benchmark file. Confirm `npm run typecheck` at the root passes, since `action/` type-checks against `packages/ce`.
  - Requirements: R11.1, R14.9, R15.4
  - Dependencies: 2.2, 2.3, 2.4, 6.1
  - Deliverables: `cli.ts`, the script line, the guard test
  - Validation: `npm run typecheck` and the guard test pass. The pack listing has only `dist`.
  - Gate: Gate 1
  - Checklist:
    - Boundary guard test
    - Pack output checked
    - Root typecheck green
### Phase 3. Fake gateway testing

- [x] 3.1 Runner tests with the Fake_Gateway
  - Status (2026-12-02): done. Evidence: Part of the 30 tests in `run.test.ts`. No network, no key.
  - Description: Complete the tests of 2.2 using `FakeJevGateway` with Recordings built from small generated images and keyed through `stateHash`.
  - Requirements: R1.5, R7, R10, R15.1
  - Dependencies: 2.2
  - Deliverables: `run.test.ts`, green
  - Validation: `npx vitest run src/scripts/image-benchmark` in `packages/ce` passes. No test reads an environment key. No test uses the network.
  - Gate: Gate 1
  - Checklist:
    - Suite green
    - No network or key in tests
- [x] 3.2 Analysis tests with fixed Sample_Records (written before 6.1)
  - Status (2026-12-02): done. Evidence: 21 tests in `analyze.test.ts` pass. They were written after `analyze.ts`, not before it.
  - Description: Fixtures of `samples.jsonl` with known results: a failed Sample, byte-identical repeats, zero spread in every cell (the cache caveat), a variant whose mean rises while its false positives rise, a variant that is correct everywhere when A is also correct everywhere ("No difference detected" at best), a Case where the candidate is worse with an interval including 0 (Inconclusive), and a mixed live and dry-run file (refused). Property tests: the mean lies between minimum and maximum, Wilson intervals lie in [0, 1].
  - Requirements: R8, R9.8, R15.2
  - Dependencies: 1.4
  - Deliverables: `analyze.test.ts`, fixtures
  - Validation: Tests fail before 6.1 and pass after. The same file gives byte-identical output twice.
  - Gate: Gate 1
  - Checklist:
    - Four decision classes covered
    - A higher mean never raises the class
    - Zero-spread suffix tested
- [x] 3.3 Chromium integration tests
  - Status (2026-12-02): done. Evidence: `variants.integration.test.ts`: 3 tests pass in Chromium 159.0.8154.6.
  - Description: Run `variants.integration.test.ts` and confirm the `*.integration.test.ts` naming.
  - Requirements: R6, R11.4, R15.5
  - Dependencies: 2.3
  - Deliverables: Green integration suite
  - Validation: `npx playwright install chromium`, then `npx vitest run --project integration` passes the new file. `src/test-layout.test.ts` passes.
  - Gate: Gate 1
  - Checklist:
    - Naming rule satisfied
    - Color types asserted by decoding
### Phase 4. Dry-run validation

- [x] 4.1 Dry-run through the real transport
  - Status (2026-12-02): done. Evidence: `run --dry-run` completed: 180 main + 5 preflight records, 185 attempts and 185 HTTP calls, no stop. The report carries the synthetic-data banner. The mixed-mode refusal is tested in `analyze.test.ts`.
  - Description: `run --dry-run` runs the schedule, the guard, the writer and `analyze` with a stub `fetch`. Every record is tagged `mode: "dry-run"`, goes to `dry-run/`, and the report carries "SYNTHETIC DATA, NOT A MEASUREMENT". `analyze` refuses mixed files. `run` refuses to start live when dry-run records are present. The dry-run prints the planned count against 185 and exercises the budget stop with a synthetic bound.
  - Requirements: R10, R14.10
  - Dependencies: 2.2, 3.1, 6.1
  - Deliverables: The `--dry-run` path
  - Validation: A test shows no key read and no network. The planned count is 180 plus up to 5 preflight, never above 185.
  - Gate: Gate 1
  - Checklist:
    - No key, no network
    - Banner present
    - Mixed-mode refusal tested
- [x] 4.2 Offline inspection run and dry-run report
  - Status (2026-12-02): done. Evidence: Inspection report written. O8: a fresh Playwright capture is color type 2. O9: a canvas with `alpha: false` still exports color type 6. The dry-run count is 180 + 5 = 185.
  - Description: Run `capture` (or use the human's files), `generate`, `inspect` and `run --dry-run` on the approved configuration. Save the Input_Inspection. Report the original capture's color type (supports or weakens the fixture-based hypothesis), the canvas export color type, and whether `alpha: false` changes it.
  - Requirements: R6.3, R11.1, R11.3
  - Dependencies: 4.1, 2.4
  - Deliverables: `inspection/inspection.json`, `inspection/inspection.md`, a dry-run transcript without secrets
  - Validation: The inspection ran before any real request. The dry-run request count equals the design (180 plus up to 5).
  - Gate: Gate 1
  - Checklist:
    - Inspection committed
    - Hypotheses O8 and O9 answered or reported open
    - Result reported to the human before Gate 2 is requested
- [x] 4.3 Offline modes on Windows and Linux
  - Status (2026-12-02): done. Evidence: Docker container `mcr.microsoft.com/playwright:v1.65.1-noble` (Ubuntu 24.04.5, Chromium `chromium-1255`, npm 11.20.0), repository copy built from `git archive` with LF line endings and mounted read-only, no key and no CI variable. Two Node versions: v22.12.0 (the `engines` floor, downloaded from nodejs.org as `.tar.gz` and verified against `SHASUMS256.txt`; the first attempt with `.tar.xz` failed because `xz` is missing, so that run used Node 26 and is not counted as Node 22) and v26.13.1 (in the CI matrix). Under Node 22.12.0: `npm ci` exit 0, spike `tsc` exit 0, all 6 spike test files and 82 tests passed (including the Chromium integration tests, `approval.test.ts` and `experiment.config.test.ts`), `check-approval` exit 0 for the proposed values, exit 2 for a placeholder and exit 2 for a missing `providerKeyLimitUsd`, `generate` exit 0 with 18 variant files whose SHA-256 values are all identical to the Windows run (18 of 18), `inspect` exit 0, `run --dry-run` exit 0 with 180 records, 5 preflight records, 185 attempts and 185 HTTP calls, live refusals exit 2 (no approval), 3 (no key) and 2 (CI set), no `runs/` directory, `packages/ce` guard tests 33 passed on the LF tree. Under Node 26.13.1: `tsc` exit 0, 3 test files and 46 tests passed (`approval`, `experiment.config`, `run`), `check-approval` exit 0; an earlier full run on Node 26 passed 82 tests with 18 of 18 identical hashes and a root `npm run typecheck` exit 0. Not covered on Linux: the root typecheck under Node 22.12.0.
  - Description: Run `generate`, `inspect` and `analyze` on both platforms. Compare SHA-256 per platform only.
  - Requirements: R11.3, R11.5
  - Dependencies: 4.2
  - Deliverables: A note of platforms, Node and Chromium versions
  - Validation: Offline modes succeed on both. Determinism holds per platform.
  - Gate: Gate 1
  - Checklist:
    - Windows run recorded (done)
    - Linux run recorded (done)
### Phase 5. Real Jev measurement

Nothing in this phase starts without Gate 2.

- [x] 5.1 Gate 2: approve real execution and the budget (approved by the human on 2026-12-03; the live run has not happened)
  - Status (2026-12-03): Gate 2 is approved by the human, within the limits of the human-written `gate2-approval.json` (185 attempts, 2.04 USD modeled total, 0.01102 USD modeled per request, `providerKeyLimitUsd` 2.04, four disclosed unverified charges) and the session message of 2026-12-03. The approval does not turn the modeled budget into a guaranteed maximum provider charge, and the disclosed uncertainties and the possible overshoot of the provider-side limit stay visible. Validated offline before any request: `check-approval` exit 0, approval file present and human-authored, 18 of 18 variants match the manifest, source hashes match, official catalog pricing unchanged (0.000000042 per input token, completion 0), no change under `packages/`, `examples/` or `action/`. The agent's terminal has no `OPENROUTER_API_KEY`, so the live run was not started. `spike/image-format-benchmark/live-run.ps1` is the human's single command: it checks the key metadata (limit, reset, remaining), runs `check-approval`, runs the experiment, analyzes, and reconciles cost.
  - Preparation (2026-12-02, not an approval): official pricing, the conservative bound, the budget safety review, the provider key limit semantics and a proposed approval file are written up in the Gate 2 preparation section of `design.md`. The approval schema requires `pricing.unverifiedCharges` (unknown charges disclosed, never read as zero) and `providerKeyLimitUsd` (a number, or null). `check-approval` reviews a human-written file offline. The approval file itself does not exist.
  - Description: The agent prepares the request: the 185-request cap, the verified price per million input and output tokens with its source and date, any per-image fee and minimum charge, whether failed requests are billed, `maxRequestCostUsd` (conservative), and `maxTotalCostUsd`. The human verifies these and writes `gate2-approval.json`. The preflight is part of the approved numbers and is not a separate authorization.
  - Requirements: R2.5, R10.5, R14.2, R14.7
  - Dependencies: 4.2, 4.3
  - Deliverables: A human-written Approval_Record naming Gate 2 and `gate2-approval.json` with the numbers
  - Validation: The record gives numbers, not "approved" alone. `maxTotalCostUsd` is at or above 185 times `maxRequestCostUsd`, or the human accepts early stopping by the guard.
  - Gate: Gate 2 (the task is the gate)
  - Checklist:
    - Price from the provider's own source
    - Per-request bound is conservative and justified
    - Maximum cost and cap written
    - Key present in the human's environment only
- [ ] 5.2 Preflight
  - Description: Send at most 5 requests (A, A′, B and C on P1, and Control on K1) as the first requests. Confirm the key works, read `usage`, confirm each cost is within `maxRequestCostUsd`, and check whether repeated identical requests look cached. Stop if any check fails.
  - Requirements: R3.5, R10.5
  - Dependencies: 5.1
  - Deliverables: Records marked `phase: "preflight"`, excluded from the analysis
  - Validation: Counts toward the 185 cap. Projected total is within `maxTotalCostUsd`.
  - Gate: Gate 2
  - Checklist:
    - Usage returned
    - Cost within the per-request bound
    - Cache or determinism caveat noted
- [ ] 5.3 Run the live benchmark
  - Description: Run `run` with `--approval`, from an environment that has the key. Sequential, interleaved by seed. Each Sample is written before the next request. No retry by the runner. A failure is recorded and counted.
  - Requirements: R1.1, R3, R7, R10, R11
  - Dependencies: 5.2
  - Deliverables: `runs/<stamp>-live/samples.jsonl`
  - Validation: Attempts do not exceed 185 including preflight. The header names the Pinned_Model, versions and the approval numbers. A scan finds no key.
  - Gate: Gate 2
  - Checklist:
    - At least 10 Samples per cell assigned by the design
    - Failed Samples kept as records
    - No key in any output
    - Output not edited by hand
- [ ] 5.4 Reproducibility record
  - Description: Record platform, Node, Playwright and Chromium versions, the commit, the seed, the exact commands and the date.
  - Requirements: R11.6, R2.4
  - Dependencies: 5.3
  - Deliverables: Header record and the commands section of the report
  - Validation: Another contributor can rerun `generate`, `inspect` and `analyze` from the committed files.
  - Gate: Gate 2
  - Checklist:
    - Commands listed
    - Versions recorded
### Phase 6. Statistical analysis

- [x] 6.1 `analyze.ts`
  - Status (2026-12-02): done. Evidence: Covered by the 21 tests in `analyze.test.ts`.
  - Description: Per-cell statistics, within-case and between-case variation, paired differences with a seeded 95 percent bootstrap interval conditional on the Case, correct rates with Wilson intervals, false positive and false negative counts per Case, the distinct-value and latency cache diagnostics, the flip margin (diagnostic), fidelity, payload and latency, the hard gates, the FP, FN and stability flags, and the four decision classes. The report is Markdown and concise. A pure function of `samples.jsonl`.
  - Requirements: R8, R9
  - Dependencies: 3.2
  - Deliverables: `analyze.ts`, `analysis.json`, `report.md` generator
  - Validation: The tests of 3.2 pass. Output is deterministic.
  - Gate: Gate 1 for the code. Analysis of live data needs Gate 2.
  - Checklist:
    - The Case is the unit of evidence, stated in the report
    - Sample-level intervals labelled "conditional on this Case"
    - No claim of general accuracy
    - 2-sigma rule reported as a diagnostic only
- [ ] 6.2 Analyze the live run and write the report
  - Description: Run `analyze` on the live file. Label every comparison pair with its single factor or "confounded". State resampling as "not tested". Include inconclusive results as inconclusive.
  - Requirements: R5.7 to R5.9, R8, R9, R16.1, R16.2
  - Dependencies: 5.3, 6.1
  - Deliverables: `analysis.json`, `report.md`
  - Validation: The report states the achieved interval widths, the noise floor, the caching caveat if any, and whether any variant raised false positives on negative Cases.
  - Gate: Gate 2
  - Checklist:
    - Every pair labelled
    - False positive comparison against A stated
    - Measured and inferred statements separated
- [ ] 6.3 Reconcile with the issue acceptance criteria
  - Description: Check issue #91 acceptance 1: at least 10 Samples per variant, same claims, same pixels.
  - Requirements: R1.1, R1.2
  - Dependencies: 6.2
  - Deliverables: A checklist section in `report.md`
  - Validation: Each criterion is met or not met, with evidence by hash and count.
  - Gate: Gate 2
  - Checklist:
    - Sample counts verified from the records
    - Claim and pixel identity verified by hash
### Phase 7. Human format selection

- [ ] 7.1 Gate 3: review results and select the format
  - Description: The human reviews `report.md` and `analysis.json`, including legibility if C is considered, and records the decision: a named variant, or "no change". The agent does not select a format. An "Inconclusive" or "no variant better" outcome is a valid decision (R9.7).
  - Requirements: R8.4, R9.7, R14.3
  - Dependencies: 6.2, 6.3
  - Deliverables: An Approval_Record naming Gate 3 with the decision and reason
  - Validation: The record cites the decision class and does not rest on a higher mean probability.
  - Gate: Gate 3 (the task is the gate)
  - Checklist:
    - False positive result read
    - Case-level table read, not only a pooled figure
    - Decision and reason recorded
- [ ] 7.2 Record the measurement
  - Description: Write the results to issue #91 or a new ADR under `docs/decisions/`. If the export changes, the ADR links ADR 0009 and states that the Reached_Threshold is unchanged. If the experiment is inconclusive, record that and the optional deferred D1 follow-up as a proposal only.
  - Requirements: R1.2, R16.1 to R16.7
  - Dependencies: 7.1
  - Deliverables: An issue comment or `docs/decisions/00NN-final-image-export.md`, with links to issues #91, #81, #50, #66 and the pull request, and to `samples.jsonl`
  - Validation: Platform, browser version, Pinned_Model and date stated. Measured and inferred separated. No key.
  - Gate: Gate 3
  - Checklist:
    - Preliminary evidence not described as confirmed
    - Links present
### Phase 8. Production implementation

Nothing in this phase starts without Gate 4. If Gate 3 says "no change", Phases 8 and 9 are skipped.

- [ ] 8.1 Gate 4: approve the production implementation
  - Description: Prepare the request: chosen format, files to change (`runtime/resize.ts` and related tests), measured payload and time of the encoder path, the freeze argument (defect fix or not, for the maintainer), and any dependency with its reason, size, license and platform support. The human, and the maintainer where the freeze requires it, record the decision. The agent does not self-authorize an exception.
  - Requirements: R12.7, R14.4
  - Dependencies: 7.1, 7.2
  - Deliverables: An Approval_Record naming Gate 4, and a maintainer decision on the freeze
  - Validation: The record lists the files allowed to change.
  - Gate: Gate 4 (the task is the gate)
  - Checklist:
    - Freeze argument stated and decided by the maintainer
    - No dependency, or one justified and approved
    - Allowed file list recorded
- [ ] 8.2 Write failing production tests first
  - Description: The resize integration test decodes the output and asserts no alpha (color type 2 or 0, or JPEG), the `fitWithin()` size and the 1536 limit. `loop.unit.test.ts` asserts original bytes when no resize is needed and when the resize fails or times out. For JPEG, add a longest-side test.
  - Requirements: R1.3, R1.4, R12.8, R13.1 to R13.3
  - Dependencies: 8.1
  - Deliverables: Changes to `runtime/resize.integration.test.ts` and `runtime/loop.unit.test.ts`
  - Validation: New assertions fail before 8.3.
  - Gate: Gate 4
  - Checklist:
    - Alpha assertion fails on current code
    - Fallback tests present
    - JPEG dimension test when relevant
- [ ] 8.3 Change the Export_Path
  - Description: Change `runtime/resize.ts` as approved. Keep the stored screenshot at full size and the fallback to original bytes. Do not change `REACHED_THRESHOLD`, `finish()`, `catalog.ts`, `outcome/resolve.ts`, `ce.yml`, Action inputs or `run.json`.
  - Requirements: R12.1 to R12.6, R12.9, R12.10
  - Dependencies: 8.2
  - Deliverables: The change to `runtime/resize.ts`, no unrelated refactoring
  - Validation: The tests of 8.2 pass. `git diff` shows only approved files.
  - Gate: Gate 4
  - Checklist:
    - Only approved files changed
    - Threshold and `finalState` untouched
    - Works on Windows and Linux
### Phase 9. Regression testing

- [ ] 9.1 Affected tests with the Fake_Gateway
  - Description: Run `runtime/resize.integration.test.ts`, `runtime/loop.unit.test.ts`, `runtime/capability.test.ts`, `jev/fake.test.ts` and `jev/transport-json.test.ts`. Regenerate fixtures keyed on image bytes with their documented command, never by hand.
  - Requirements: R13.3 to R13.5
  - Dependencies: 8.3
  - Deliverables: Green results, regenerated fixtures if needed
  - Validation: From `packages/ce`: `npx vitest run src/runtime/resize.integration.test.ts`, `npx vitest run src/runtime/loop.unit.test.ts`, `npx vitest run src/jev`, `npx vitest related src/runtime/resize.ts --run`.
  - Gate: Gate 4
  - Checklist:
    - Affected suites green
    - Fixtures regenerated by command, if any
- [ ] 9.2 Full checks
  - Description: `npm run typecheck` and `npm test` at the root, and `make check` before the pull request.
  - Requirements: R13.6, R13.7
  - Dependencies: 9.1
  - Deliverables: Green output
  - Validation: Zero failures. `src/test-layout.test.ts` passes.
  - Gate: Gate 4
  - Checklist:
    - `npm run typecheck`
    - `npm test`
    - `make check`
- [ ] 9.3 Freeze and boundary checks
  - Description: Confirm the catalog snapshot test, the `ce.schema.json` test and the `run.schema.json` staleness test pass with no regeneration. Confirm `git diff` shows no change to `catalog.ts`, schemas, `action.yml`, `outcome/resolve.ts` or `constants.ts`.
  - Requirements: R12.2, R12.3, R12.4
  - Dependencies: 9.2
  - Deliverables: A short note in the pull request
  - Validation: The three guard tests pass unchanged.
  - Gate: Gate 4
  - Checklist:
    - Guard tests pass without regeneration
    - No forbidden file in the diff
### Phase 10. Documentation and pull request preparation

- [ ] 10.1 Documentation
  - Description: Document the commands and the results location in the results document. Update other docs only if the human asks.
  - Requirements: R11.1, R16
  - Dependencies: 7.2
  - Deliverables: Commands and results location, no secret
  - Validation: A reader can find the commands, the raw data and the decision.
  - Gate: Gate 3 for results documents. Gate 4 if it describes production code.
  - Checklist:
    - Commands documented
    - No secret in any document
- [ ] 10.2 Acceptance criteria review
  - Description: Check issue #91 acceptance 1 to 3 and each requirement against evidence: the measurement (R1.2), the opaque export (R1.3), the fallback (R1.4), Fake_Gateway tests (R1.5), no real call in CI (R1.6).
  - Requirements: R1, R16
  - Dependencies: 9.3, or 7.2 when the decision is "no change"
  - Deliverables: A checklist in the pull request body
  - Validation: Each item has its evidence.
  - Gate: Gate 5 review
  - Checklist:
    - Each criterion mapped to evidence
    - Preliminary evidence not stated as confirmed
- [ ] 10.3 Secret and file scan
  - Description: Scan staged files for key-shaped strings, `Authorization`, `.env` content and personal data. Confirm `.env` is not staged and generated variants are git-ignored. `gate2-approval.json` holds numbers and a name, never a key.
  - Requirements: R10.2, R10.6, R10.7
  - Dependencies: 10.1
  - Deliverables: A clean scan in the pull request
  - Validation: No match. Source screenshots were human-checked.
  - Gate: Gate 5 review
  - Checklist:
    - No key or credential in staged files
    - `.env` not staged
- [ ] 10.4 Gate 5 and pull request
  - Description: The human reviews the tests and acceptance criteria. Only after the Gate 5 Approval_Record, follow the `pr` skill to write the body and open the pull request. Commit and push only when the human asks.
  - Requirements: R14.5
  - Dependencies: 10.2, 10.3, 9.2
  - Deliverables: An Approval_Record naming Gate 5, then the pull request
  - Validation: The pull request links issues #91, #81, #50, #66 and the ADR.
  - Gate: Gate 5 (the task is the gate)
  - Checklist:
    - Tests reviewed by the human
    - Acceptance criteria reviewed by the human
    - Gate 5 Approval_Record written
    - Pull request opened only after that
## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["2.1", "3.2"] },
    { "id": 5, "tasks": ["2.2", "2.3", "6.1"] },
    { "id": 6, "tasks": ["2.4", "3.1", "3.3"] },
    { "id": 7, "tasks": ["2.5", "4.1"] },
    { "id": 8, "tasks": ["4.2"] },
    { "id": 9, "tasks": ["4.3"] },
    { "id": 10, "tasks": ["5.1"] },
    { "id": 11, "tasks": ["5.2"] },
    { "id": 12, "tasks": ["5.3"] },
    { "id": 13, "tasks": ["5.4", "6.2"] },
    { "id": 14, "tasks": ["6.3"] },
    { "id": 15, "tasks": ["7.1"] },
    { "id": 16, "tasks": ["7.2"] },
    { "id": 17, "tasks": ["8.1", "10.1"] },
    { "id": 18, "tasks": ["8.2", "10.3"] },
    { "id": 19, "tasks": ["8.3"] },
    { "id": 20, "tasks": ["9.1"] },
    { "id": 21, "tasks": ["9.2"] },
    { "id": 22, "tasks": ["9.3"] },
    { "id": 23, "tasks": ["10.2"] },
    { "id": 24, "tasks": ["10.4"] }
  ]
}
```

Waves follow the Dependencies field of each task. A wave only shows what is technically unblocked. The Gate each task names still has to be recorded by a human first (R14.6). Phases 8 and 9 are skipped when Gate 3 says "no change".

## Notes

- The five human Gates are the real ordering. A wave never starts before the Gate its tasks name has an Approval_Record.
- No real Jev request is authorized until Gate 2. Tests and dry-runs use the Fake_Gateway and a stub `fetch`.
- Task 2.5 depends on 6.1, and 4.1 depends on 6.1 and 3.1, so the analysis code (written test-first in 3.2) is built inside Phase 2 to 4 work even though 6.1 sits in Phase 6. Analysis of live data still needs Gate 2.
- Generated files are regenerated with their documented command and never edited by hand. A failing freeze guard test means stop and ask the maintainer for a `freeze-exception` (ADR 0011).
- `requirements.md` and `design.md` win over this file on any conflict, and `SPEC.md` wins over both.
