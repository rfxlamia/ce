# Requirements Document

## Introduction

This feature implements GitHub issue #91 in rfxlamia/ce, "Final image is sent to Jev as RGBA; an opaque export may raise state_reached". It is related to issues #81, #50 and #66, to ADR 0009 (`docs/decisions/0009-final-image-signal-wins.md`: the final image signal decides `finalState`, with Reached_Threshold 0.7) and to ADR 0011 (`docs/decisions/0011-feature-freeze-m4.md`: the M4 feature freeze). The working branch is `fix/91-opaque-final-image`. `SPEC.md` is normative and wins on any conflict with this document or the journal.

### Problem

When the longest side of the final screenshot is above `JEV_IMAGE_MAX_SIDE` (1536, `packages/ce/src/jev/limits.ts`), `jevImageBytes()` in `packages/ce/src/runtime/loop.ts` resizes the screenshot in the browser. `resizeScript()` in `packages/ce/src/runtime/resize.ts` draws it onto a canvas with `imageSmoothingQuality` set to `'high'` and exports `canvas.toDataURL('image/png')`. That export is an RGBA PNG. The Jev classifier then returns the `state_reached` probability that decides `finalState` (`stateReached >= 0.7`, set in `finish()`).

Preliminary evidence (3 samples per variant, NOT confirmed, and several factors changed at once) suggests the export format changes the probability: the canvas RGBA PNG gave about 0.45, the same pixels with the alpha channel removed gave about 0.63, and an RGB resize through `sips` gave 0.73 to 0.75. The alpha channel, the resampling algorithm and the encoder were all different between those runs, so no cause is established.

### Scope

This spec has two parts.

1. An experiment that separates the effect of each export factor on the `state_reached` probability, with ground-truth labels, and that records its measurements before any production change.
2. After human approval (Gate 4), a production change limited to the export path in `packages/ce/src/runtime/resize.ts` and the related tests.

The spec does not change the Reached_Threshold, the `finalState` semantics, the question catalog, `ce.yml`, the Action inputs or `run.json`.

### Facts verified in the code

- F1. `resizeScript()` in `runtime/resize.ts` draws onto a canvas and exports `canvas.toDataURL('image/png')`. `resizePngInBrowser()` runs it in the browser. `fitWithin()` computes the target size with `Math.round`.
- F2. `jevImageBytes()` in `runtime/loop.ts` resizes only when the longest side is above `JEV_IMAGE_MAX_SIDE`. Otherwise it sends the original Playwright PNG. It falls back to the original bytes when the resize fails or times out.
- F3. `takeScreenshot()` in `runtime/capture.ts` takes a full-page clip capped at `FINAL_SCREENSHOT_MAX_HEIGHT` (3072, `runtime/constants.ts`). The stored screenshot file keeps its full size.
- F4. `detectImageFormat()` in `jev/transport-json.ts` detects `png` or `jpeg` by magic bytes. The dimension check (`fitsJevImage`) applies to PNG only. A JPEG bypasses it.
- F5. `finalImageQuestions()` in `jev/catalog.ts` builds the Final_Image_Request. `stateHash` in `jev/hash.ts` includes the SHA-256 of the image bytes, so fake recordings are keyed on the image bytes.
- F6. `packages/ce/src/scripts/verify-jev-image.ts` is an existing manual live script (`--samples`, `--image`). It needs `OPENROUTER_API_KEY` and is blocked in CI unless `--allow-ci` is passed.
- F7. Existing tests in this area: `runtime/resize.integration.test.ts`, `runtime/loop.unit.test.ts`, `runtime/capability.test.ts`, `jev/transport-json.test.ts`, `jev/fake.test.ts`.
- F8. `sips` exists only on macOS. A `sips` resize can serve as a comparison and cannot be a production dependency.

### Decisions and assumptions taken in this document

- D1. The experiment is a measurement. A variant is chosen on correctness (classification against ground truth) and on stability, not because it raises `state_reached` (Requirement 8).
- D2. Variant C (JPEG) is a lossy comparison. It is not pixel-identical to A and B, and its result is read as a separate effect (Requirement 5).
- D3. Variant D (alternative RGB resampling) is a comparison only. It is excluded from production unless it can run on Windows and Linux with an existing dependency or a justified new one (Requirement 12).
- D4. The experiment tooling is an offline-first manual script under `spike/image-format-benchmark/`, in the style of the existing `spike/jev-openrouter/` and `spike/jev-vercel/` directories. It is not a workspace member and no production package, application, Action or workflow imports it. (Amended, C9; the earlier location was `packages/ce/src/scripts/`.) It adds no key to `ce.yml`, no Action input and no field to `run.json`. Per-sample records live in experiment output files, not in the Evidence bundle.
- D5. The experiment sends requests built by the existing `finalImageQuestions()`, unchanged. It adds and rewords no catalog question (ADR 0011).
- D6. The measurement is recorded in issue #91 or in a new ADR under `docs/decisions/`. Both are documentation and are allowed under ADR 0011.
- D7. The sample size of at least 10 per variant comes from the issue. The design phase may raise it. It may not lower it.
- D8. The human approval gates are part of the requirements. An agent or a script cannot pass a gate. Only a recorded human approval passes it (Requirement 14).

### Amendment record (approved 2026-12-02)

The human requester approved amendments C1 to C8 explicitly in the Kiro session, in the message titled "Issue #91 — Explicit Human Decisions and Pre-Gate 1 Execution", and amendment C9 in the message titled "Issue #91 — Finalize Gate 1 and Complete Gate 2 Preparation". The approval covers the text of this document only. It does not pass Gate 1 or Gate 2, and it is not the maintainer approval that ADR 0011 requires. The original acceptance criteria of issue #91 are unchanged.

| Id | Decision | Changed text |
| --- | --- | --- |
| C1 | Variant_D area-average resampling is deferred, `sips` is excluded, and resampling is reported as "not tested" | Glossary (Variant_D), R5.4, R5.5, R5.7 |
| C2 | Variant_A_Node (A′) and Variant_A_Identity are defined and required | Glossary, R3.4, R5.7, R5.10, R5.11, R5.12 |
| C3 | The sample minimum applies to the variant-case combinations that the design assigns | R1.1 |
| C4 | Every network attempt counts, and the request cap and the monetary cap are enforced | R10.5, R10.8, R10.9 |
| C5 | The Case is the primary unit of evidence, with shared screenshots and repeated observations accounted for | R9.9 |
| C6 | Chromium encodes A and C. The repository encoder in Node encodes A′ and B. | R11.4 |
| C7 | R4.5 requires screenshots that exceed the production resize threshold, captured at viewport 1280x1967 and DPR 1, with no extra tall-page scenario | R4.5 |
| C8 | Decision criteria are baseline-relative and derived from Variant_A data. The 2-sigma margin is a diagnostic. Non-inferiority is not claimed without evidence. | R9.6, R9.10 |
| C9 | The experiment tooling location is `spike/image-format-benchmark/`. The methodology and the acceptance criteria are unchanged. Human design decision of 2026-12-02. It is not a maintainer decision: the maintainer's review of PR #104 covered the documentation at commit 0472dc1 only. | D4, R14.9, R15.4 |

## Glossary

- **CE_CLI**: The `ce` command of `packages/ce/`.
- **Jev**: The classifier reached through the `JevGateway` (steering `jev-gateway-decision`).
- **Final_Image_Request**: The single gateway request built by `finalImageQuestions()` that carries the final screenshot with `state_reached` (`noul`) and `locate_subject` (`box`).
- **Reached_Threshold**: The constant 0.7 that the `state_reached` probability must meet for `finalState` to be `reached`. This feature does not change it.
- **Final_State**: The `finalState` value set by `finish()` in `runtime/loop.ts`: `reached` when `stateReached >= 0.7`, otherwise `not_reached`.
- **State_Reached_Probability**: The probability that the `runtime.state_reached` answer of the Final_Image_Request assigns to "yes".
- **Export_Path**: The code in `runtime/resize.ts` that turns the resized canvas into the bytes that `jevImageBytes()` returns.
- **Source_Screenshot**: A PNG file captured once and reused unchanged by every Export_Variant of one experiment.
- **Experiment_Claim**: A Claim text with a Ground_Truth label, used in the experiment.
- **Ground_Truth**: The label assigned by a human before any run: `expected_reached` (the Source_Screenshot shows the state the Experiment_Claim describes) or `expected_not_reached` (it does not).
- **Case**: One pair of an Experiment_Claim and a Source_Screenshot, with its Ground_Truth.
- **Export_Variant**: One way to produce the bytes sent to Jev. The variants are A, B, C, D and the Control (Requirement 5).
- **Variant_A**: The current export: resized canvas exported as `image/png` (RGBA).
- **Variant_B**: The same resized pixels as Variant_A, exported as an RGB PNG with no alpha channel.
- **Variant_C**: The same resized canvas exported as JPEG at a controlled quality.
- **Variant_D**: An alternative RGB resample of the Source_Screenshot. Comparison only. Not part of the core experiment: area-average resampling is deferred to a separate optional experiment, and `sips` is excluded because the primary environment is Windows (Amendment C1).
- **Control**: A Case whose Source_Screenshot has a longest side at or below `JEV_IMAGE_MAX_SIDE`, sent as the original Playwright PNG with no resize.
- **Variant_A_Node**: The decoded pixels of Variant_A encoded again as an RGBA PNG by the repository encoder (`node:zlib`). It differs from Variant_A in the encoder only. Also written A′. (Added, C2.)
- **Variant_A_Identity**: The Control image drawn 1:1 on a canvas of its own size and exported as PNG by Chromium. It differs from the Control in the canvas round trip, with no resampling. (Added, C2.)
- **Sample**: One Final_Image_Request for one Case and one Export_Variant, with its sample number.
- **Sample_Record**: The recorded data of one Sample (Requirement 7).
- **Input_Inspection**: The offline analysis of image properties before any Jev request (Requirement 6).
- **Analysis_Plan**: The document that fixes the statistics and the decision criteria before any real Jev request (Requirement 9).
- **Experiment_Design**: The document that fixes the Cases, the Export_Variants, the sample counts, the controlled values and the commands (Requirement 2). It includes the Analysis_Plan.
- **Experiment_Runner**: The manual script that produces Export_Variants, sends Samples and writes Sample_Records.
- **Fake_Gateway**: The fake Jev gateway in `jev/fake.ts`.
- **Gate**: A human approval point of Requirement 14.
- **Approval_Record**: A written record by a human (a comment on issue #91, or a signed-off section of the Experiment_Design) that states which Gate is approved, by whom, and when.
- **Pinned_Model**: The dated model id that the API returns for the run, recorded in each Sample_Record.

## Requirements

### Requirement 1: Translate the issue acceptance criteria

**User Story:** As a maintainer, I want the acceptance criteria of issue #91 to be explicit and testable, so that the work can be accepted or rejected on evidence.

#### Acceptance Criteria

1. THE Experiment_Runner SHALL collect at least 10 Samples for each combination of Case and Export_Variant that the Experiment_Design assigns to that Case, with real Jev requests, using the same Experiment_Claim and the same Source_Screenshot pixels across the compared variants. (Amended, C3.)
2. WHEN the experiment finishes, THE Experiment_Design owner SHALL record the measurement in issue #91 or in an ADR under `docs/decisions/`.
3. WHEN the production change is made, THE Export_Path SHALL produce bytes that have no alpha channel.
4. IF resizing fails or times out, THEN THE `jevImageBytes()` function SHALL send the original screenshot bytes, as it does today (F2), and a test SHALL cover this fallback with the new Export_Path.
5. THE tests added or changed by this feature SHALL use the Fake_Gateway, and no test SHALL call a real Jev endpoint.
6. THE CI workflows SHALL make no real Jev request as part of this feature.

### Requirement 2: Experiment design document

**User Story:** As a reviewer, I want the experiment fixed on paper before it runs, so that the result cannot be shaped after the fact.

#### Acceptance Criteria

1. THE Experiment_Design SHALL exist as a document in `.kiro/specs/final-image-opaque-export-experiment/` before any real Jev request is sent.
2. THE Experiment_Design SHALL list every Case with its Experiment_Claim, Source_Screenshot id, image dimensions and Ground_Truth.
3. THE Experiment_Design SHALL list every Export_Variant, the exact encoder settings of each, the JPEG quality value of Variant_C, and the sample count per Case and variant.
4. THE Experiment_Design SHALL list the exact commands that reproduce the Input_Inspection, the variant generation and the Samples (Requirement 11).
5. THE Experiment_Design SHALL state the maximum number of real Jev requests and the maximum cost that Gate 2 asks the human to approve.
6. THE Experiment_Design SHALL include the Analysis_Plan (Requirement 9).
7. WHEN the Experiment_Design changes after Gate 1 is approved, THE Experiment_Design SHALL record the change and the reason, and Gate 1 SHALL be approved again.

### Requirement 3: Controlled inputs

**User Story:** As a researcher, I want everything except the factor under test held constant, so that a difference can be attributed to that factor.

#### Acceptance Criteria

1. THE Experiment_Runner SHALL send the identical Experiment_Claim text to every Export_Variant of one Case.
2. THE Experiment_Runner SHALL derive every Export_Variant of one Case from the same stored Source_Screenshot file and SHALL NOT re-capture the page between variants.
3. THE Experiment_Runner SHALL record the SHA-256 of each Source_Screenshot and SHALL fail the run IF the SHA-256 differs from the one in the Experiment_Design.
4. THE Experiment_Runner SHALL produce Variant_A, Variant_A_Node, Variant_B and Variant_C with the same target width and height, computed by `fitWithin()`. (Amended, C2.)
5. THE Experiment_Runner SHALL use the same model, the same provider and the same request options for every Sample, and SHALL record them (Requirement 7).
6. THE Experiment_Runner SHALL keep the Final_Image_Request unchanged except for the image bytes, including the question text from `finalImageQuestions()`.
7. THE Experiment_Runner SHALL interleave or randomize the order of variants within a Case with a recorded seed, so that time of day or model drift does not align with one variant.

### Requirement 4: Cases and ground truth

**User Story:** As a researcher, I want positive and negative Cases with human labels, so that I can tell a better classifier input from one that only raises the probability.

#### Acceptance Criteria

1. THE Experiment_Design SHALL contain at least 2 distinct Experiment_Claims and at least 2 distinct Source_Screenshots whose longest side is above `JEV_IMAGE_MAX_SIDE`.
2. THE Experiment_Design SHALL contain at least 2 Cases with Ground_Truth `expected_reached` and at least 2 Cases with Ground_Truth `expected_not_reached`.
3. THE Experiment_Design SHALL contain at least 1 Control Case, with a Source_Screenshot whose longest side is at or below `JEV_IMAGE_MAX_SIDE`.
4. THE Ground_Truth of every Case SHALL be assigned by a human and written in the Experiment_Design before any real Jev request is sent.
5. THE Experiment_Design SHALL include Source_Screenshots whose longest side exceeds `JEV_IMAGE_MAX_SIDE`, so that the production resize path is exercised. The page content need not be taller than that limit. The Source_Screenshots SHALL be captured at a viewport of 1280x1967 and a device pixel ratio of 1, and THE feature SHALL NOT require an additional tall-page scenario. (Amended, C7.)
6. THE Experiment_Design SHALL NOT select or drop a Case after seeing Jev results, and SHALL record any Case added later under Requirement 2 criterion 7.

### Requirement 5: Export variants and factor separation

**User Story:** As a researcher, I want each factor isolated, so that the effect of the alpha channel is not confused with resampling or encoding.

#### Acceptance Criteria

1. THE Experiment_Runner SHALL produce Variant_A as the current Export_Path output (`canvas.toDataURL('image/png')`, RGBA).
2. THE Experiment_Runner SHALL produce Variant_B from the same resized pixels as Variant_A, as an RGB PNG with no alpha channel, and SHALL verify offline that its decoded RGB values equal those of Variant_A.
3. THE Experiment_Runner SHALL produce Variant_C by exporting the same resized canvas as JPEG with the quality value fixed in the Experiment_Design, and the Experiment_Design SHALL state that Variant_C is lossy and not pixel-identical to Variant_A or Variant_B.
4. WHERE the approved Experiment_Design includes Variant_D and the platform supports its resampling tool, THE Experiment_Runner SHALL produce Variant_D from the Source_Screenshot, and SHALL record the tool name, its version and its resampling settings. The core experiment does not include Variant_D (area-average resampling is deferred and `sips` is excluded). (Amended, C1.)
5. WHERE the approved Experiment_Design includes Variant_D and the platform does not support its tool, THE Experiment_Runner SHALL skip Variant_D, SHALL record that it was skipped and why, and SHALL still run the other variants. (Amended, C1.)
6. THE Experiment_Runner SHALL send the Control Case as the original Playwright PNG with no resize.
7. THE Analysis_Plan SHALL attribute differences to separate factors: the encoder (Variant_A against Variant_A_Node), the alpha channel (Variant_A_Node against Variant_B), JPEG compression (Variant_B against Variant_C), the canvas round trip without resampling (Control against Variant_A_Identity), and the dimensions (the Control, and any added dimension-only comparison). A factor whose variant is not in the approved Experiment_Design, such as the resampling algorithm, SHALL be reported as "not tested". (Amended, C1 and C2.)
8. THE Experiment_Design SHALL state, for each comparison pair, which single factor differs and which factors are held constant.
9. IF two compared variants differ in more than one factor, THEN THE Analysis_Plan SHALL mark the comparison as confounded and SHALL NOT draw a single-factor conclusion from it.
10. THE Experiment_Runner SHALL produce Variant_A_Node by decoding the pixels of Variant_A and encoding those exact pixels as an RGBA PNG with the repository encoder, so that Variant_A against Variant_A_Node isolates the encoder. (Added, C2.)
11. THE Experiment_Runner SHALL produce Variant_A_Identity by drawing the Control image 1:1 on a canvas of its own size and exporting `canvas.toDataURL('image/png')`, so that Control against Variant_A_Identity isolates the canvas round trip without resampling. (Added, C2.)
12. THE Experiment_Runner SHALL produce Variant_B from the RGB values of Variant_A_Node (alpha dropped), with the same encoder and settings, so that Variant_A_Node against Variant_B isolates the alpha channel. (Added, C2.)

### Requirement 6: Offline input inspection

**User Story:** As a researcher, I want to inspect the image bytes without calling the API, so that I know what each variant contains before I spend money.

#### Acceptance Criteria

1. THE Experiment_Runner SHALL provide an inspection mode that makes no network request and needs no API key.
2. WHEN the inspection mode runs, THE Experiment_Runner SHALL report for each Source_Screenshot and each Export_Variant: image format, PNG color type, bit depth, minimum and maximum alpha value (when an alpha channel exists), ancillary metadata chunks (such as `gAMA`, `sRGB`, `iCCP`, `pHYs`), width, height, file size in bytes and SHA-256.
3. THE Experiment_Runner SHALL run the inspection mode and write its report before it sends any real Jev request.
4. IF the minimum alpha value of Variant_A is 255 for every pixel, THEN THE inspection report SHALL state that the alpha channel carries no transparency, so that the Analysis_Plan can read the A against B result as a representation effect and not a transparency effect.
5. THE inspection mode SHALL report the Variant_B check of Requirement 5 criterion 2 (decoded RGB equality with Variant_A).

### Requirement 7: Sample records

**User Story:** As a reviewer, I want every Sample recorded in full, so that anyone can recompute the statistics.

#### Acceptance Criteria

1. THE Experiment_Runner SHALL write one Sample_Record per Sample with these fields: claim id, Ground_Truth, Source_Screenshot id, Export_Variant, sample number, image format, PNG color type (or `jpeg`), width, height, file size in bytes, image SHA-256, Pinned_Model, State_Reached_Probability, resolved Final_State, request latency in milliseconds, request error (or null), and API usage and cost when the API reports them.
2. THE Experiment_Runner SHALL resolve the Final_State of a Sample by comparing the State_Reached_Probability with the Reached_Threshold exported by the runtime module, and SHALL NOT define a second threshold constant.
3. IF a request fails, THEN THE Experiment_Runner SHALL write a Sample_Record with the error and a null probability, and SHALL count it as a failed Sample in the analysis and not drop it.
4. THE Experiment_Runner SHALL write Sample_Records as JSON Lines in an experiment output directory that the Experiment_Design names, and SHALL write each record before it sends the next request, so that an interrupted run keeps its data.
5. THE Experiment_Runner SHALL record the Jev provider, the model requested, the dated model id returned by the API, and the request options in a header record of the output.
6. THE Sample_Record fields SHALL exist in experiment output only. THE feature SHALL NOT add a field to `run.json` (ADR 0011).

### Requirement 8: Correctness over probability

**User Story:** As a maintainer, I want the format chosen on correctness, so that I do not trade accuracy for a higher number.

#### Acceptance Criteria

1. THE Analysis_Plan SHALL define the classification correctness of a Sample as: Final_State `reached` for a Case with Ground_Truth `expected_reached`, and Final_State `not_reached` for a Case with Ground_Truth `expected_not_reached`.
2. THE analysis SHALL report, for each Export_Variant, the false positive rate (Samples of `expected_not_reached` Cases with Final_State `reached`) and the false negative rate (Samples of `expected_reached` Cases with Final_State `not_reached`) at the Reached_Threshold.
3. THE analysis SHALL state whether any Export_Variant has a higher false positive rate than Variant_A on the `expected_not_reached` Cases.
4. THE Gate 3 review SHALL NOT select an Export_Variant for production only because its mean State_Reached_Probability is higher.
5. IF a variant raises the mean State_Reached_Probability and raises the false positive rate on `expected_not_reached` Cases beyond the limit set in the Analysis_Plan, THEN THE analysis SHALL report that variant as not acceptable.

### Requirement 9: Analysis plan fixed before the run

**User Story:** As a reviewer, I want the statistics and decision rules written before any data exists, so that the decision cannot be tuned to the result.

#### Acceptance Criteria

1. THE Analysis_Plan SHALL be written, and approved at Gate 1, before any real Jev request is sent.
2. THE Analysis_Plan SHALL define these statistics per Export_Variant and per Case: mean, median, standard deviation, minimum and maximum of the State_Reached_Probability, and the number of failed Samples.
3. THE Analysis_Plan SHALL define the paired differences between variants on the same Case and the same sample number, and the statistic reported for them (mean difference and its range).
4. THE Analysis_Plan SHALL define the classification correctness, the false positive rate and the false negative rate at the Reached_Threshold (Requirement 8).
5. THE Analysis_Plan SHALL define the variance of repeated requests whose image bytes are byte-identical (same SHA-256), so that model noise is separated from the effect of an image change.
6. THE Analysis_Plan SHALL define the decision criteria before any real request, relative to the Variant_A baseline and derived from its data: the minimum improvement in correctness, the maximum allowed false positive rate on `expected_not_reached` Cases, the maximum allowed standard deviation, and the rule when the difference is smaller than the byte-identical noise. A criterion MAY be a baseline-relative rule instead of a fixed magnitude. The 2-sigma flip margin SHALL be a diagnostic and SHALL NOT be an acceptance gate. (Amended, C8.)
7. THE Analysis_Plan SHALL define the outcome "no variant is better than Variant_A", and in that case THE feature SHALL record the measurement and SHALL NOT change the Export_Path.
8. THE analysis tool SHALL compute the statistics from the Sample_Records only, and SHALL give the same output for the same Sample_Records.
9. THE Analysis_Plan SHALL state that the Case is the primary unit of independent evidence, SHALL account for Cases that share a Source_Screenshot and for repeated byte-identical observations, SHALL label every Sample-level interval as conditional on its Case, and the results SHALL NOT describe the outcome as general classifier accuracy. (Added, C5.)
10. THE results SHALL NOT claim statistically established non-inferiority of a variant unless the evidence supports it, and an outcome without a detected difference SHALL be reported as "no difference detected" or "inconclusive". (Added, C8.)

### Requirement 10: Security and secrets

**User Story:** As a maintainer, I want the experiment to leak no credentials, so that publishing its results is safe.

#### Acceptance Criteria

1. THE Experiment_Runner SHALL read the Jev key from the environment variable of the selected provider (`OPENROUTER_API_KEY` or `TYPESAFE_API_KEY`) and from no other source.
2. THE Experiment_Runner SHALL NOT write the key, an authorization header or the contents of `.env` to any Sample_Record, header record, log line, report or error message.
3. IF the key is absent, THEN THE Experiment_Runner SHALL stop before any request with an error message that names the environment variable and not its value.
4. THE Experiment_Runner SHALL refuse to send real requests when the `CI` environment variable is set, unless `--allow-ci` is passed, as `verify-jev-image.ts` does (F6).
5. THE Experiment_Runner SHALL NOT send a real request unless the run command carries an `--approval` file, written by a human, that names the maximum number of requests and the maximum cost approved at Gate 2, and SHALL stop when the number of requests is reached. Every network attempt SHALL count toward that number, including failed requests, preflight requests and retries. (Amended, C4.)
6. THE committed files of this feature SHALL contain no key and no credential value.
7. THE Source_Screenshots committed or published for the experiment SHALL contain no secret, no personal data and no fixture value.
8. THE Experiment_Runner SHALL NOT send a request when the cost already spent plus the approved conservative per-request cost bound would exceed the approved maximum cost, SHALL charge a request without reported usage at that bound, and SHALL stop at once when one request costs more than the bound. (Added, C4.)
9. THE Experiment_Runner SHALL compute cost from prices per million tokens divided by 1,000,000 per token, and SHALL include input tokens, output tokens, any per-image fee, any minimum charge and every failed attempt. (Added, C4.)

### Requirement 11: Reproducibility

**User Story:** As a contributor, I want to rerun the experiment, so that I can verify the published measurement.

#### Acceptance Criteria

1. THE Experiment_Design SHALL list the commands that run the Input_Inspection, generate the Export_Variants, send the Samples and compute the analysis, each as a command runnable from the repository root.
2. THE Experiment_Runner SHALL accept the inputs (Source_Screenshot files, Experiment_Claims, variants, sample counts, output directory, seed) from a file or command arguments, and SHALL NOT need source edits to rerun.
3. THE Experiment_Runner SHALL run its offline modes (inspection, variant generation, analysis) on Windows and on Linux.
4. THE Experiment_Runner SHALL produce Variant_A and Variant_C with the Chromium that Playwright installs for the repository, so that the encoder is the one the production path uses. Variant_A_Node and Variant_B take their pixels from Variant_A and are encoded by the repository encoder in Node, and the encoder and its settings SHALL be recorded. (Amended, C6.)
5. WHEN the same inputs and the same seed are used, THE Experiment_Runner SHALL produce the same image SHA-256 for each offline-generated Export_Variant on the same platform and browser version, and SHALL record the browser version.
6. THE experiment results document SHALL state the platform, the browser version, the Pinned_Model and the date of the run.

### Requirement 12: Production change constraints

**User Story:** As a maintainer, I want the production change small and safe, so that it respects the architecture and the freeze.

#### Acceptance Criteria

1. THE production change SHALL be limited to the Export_Path in `packages/ce/src/runtime/resize.ts` and the related tests, and SHALL contain no unrelated refactoring.
2. THE production change SHALL NOT change Reached_Threshold (0.7), the `finalState` semantics in `finish()`, or the decision of `outcome/resolve.ts`.
3. THE production change SHALL NOT change `jev/catalog.ts`, SHALL NOT add or reword a Jev question, SHALL NOT add a `ce.yml` key, SHALL NOT add an Action input and SHALL NOT add a field to `run.json` (ADR 0011).
4. THE production change SHALL keep the rule that only `jev/` knows the Jev transports, that question text lives only in `jev/catalog.ts`, and that only `outcome/resolve.ts` decides the Outcome.
5. THE production change SHALL keep the stored screenshot file at its full size and unchanged, so that the Evidence stays inspectable.
6. THE production change SHALL work on Windows and on Linux.
7. THE production change SHALL use dependencies already present in the repository. IF a new dependency is proposed, THEN THE proposal SHALL justify it in the Gate 4 request with the reason, its size, its license and its platform support, and the dependency SHALL NOT be added before Gate 4 is approved.
8. WHERE the chosen format is JPEG, THE production change SHALL keep the JPEG within `JEV_IMAGE_MAX_SIDE` on its longest side, because the dimension check does not apply to JPEG (F4), and SHALL add a test for this.
9. WHERE the chosen format is Variant_D, THE production change SHALL NOT depend on a tool that exists on one operating system only (F8).
10. THE production change SHALL keep the existing glossary terms Final_Image_Request and Reached_Threshold in code comments and tests where they appear today.

### Requirement 13: Tests for the production change

**User Story:** As a reviewer, I want tests that prove the export is opaque and the fallback still works, so that the change is safe without a paid request.

#### Acceptance Criteria

1. THE resize integration test (`runtime/resize.integration.test.ts`) SHALL assert that the resized output has no alpha channel (for PNG: color type 2 or 0, not 6 or 4), with the output decoded from the bytes and not inferred.
2. THE resize integration test SHALL assert that the resized output has the dimensions computed by `fitWithin()` and that its longest side is at most `JEV_IMAGE_MAX_SIDE`.
3. THE `loop.unit.test.ts` tests SHALL assert that `jevImageBytes()` sends the original bytes when the longest side is at most `JEV_IMAGE_MAX_SIDE` (no resize), and when the resize fails or times out.
4. THE tests SHALL use the Fake_Gateway, and the `jev/fake.test.ts` and `jev/transport-json.test.ts` tests SHALL stay green with the new image bytes.
5. WHERE a recorded fake fixture is keyed on image bytes (F5), THE production change SHALL regenerate the affected fixture through its documented command, and SHALL NOT hand-edit it.
6. THE Windows and Linux CI jobs, where they exist, SHALL pass `npm run typecheck` and `npm test` with the change.
7. THE integration tests SHALL keep the `*.integration.test.ts` naming that `src/test-layout.test.ts` enforces.

### Requirement 14: Human approval gates

**User Story:** As the repository owner, I want to approve the design, the spend, the result and the code separately, so that no step runs ahead of a decision.

#### Acceptance Criteria

1. THE work SHALL pass Gate 1 (approve the Experiment_Design) before any real Jev request is sent.
2. THE work SHALL pass Gate 2 (approve real Jev execution and the maximum API budget) before any real Jev request is sent.
3. THE work SHALL pass Gate 3 (review the measured results and select the image format) before any production design is written.
4. THE work SHALL pass Gate 4 (approve the production implementation) before any change to `packages/ce/src/runtime/resize.ts`, to its production callers, or to the dependencies.
5. THE work SHALL pass Gate 5 (review the tests and the acceptance criteria) before a pull request is opened.
6. THE agent and the Experiment_Runner SHALL NOT mark a Gate as passed. A Gate SHALL pass only when an Approval_Record by a human names that Gate.
7. THE Approval_Record of Gate 2 SHALL state the maximum number of requests and the maximum cost, and SHALL be referenced in the Experiment_Runner command (Requirement 10 criterion 5).
8. IF a Gate is not approved, THEN THE work SHALL stay at the step before that Gate and SHALL NOT proceed.
9. WHILE Gate 4 is not approved, THE branch `fix/91-opaque-final-image` SHALL contain no change to production code under `packages/ce/src/`. Experiment tooling under `spike/image-format-benchmark/` is not production code and changes nothing under `packages/`, and it is allowed once Gate 1 is approved. (Amended, C9.)
10. WHILE Gate 2 is not approved, THE work SHALL make no request to Jev, and tests of the Experiment_Runner SHALL use the Fake_Gateway.

### Requirement 15: Experiment tooling quality

**User Story:** As a maintainer, I want the experiment tooling tested and bounded, so that its output is trustworthy.

#### Acceptance Criteria

1. THE Experiment_Runner SHALL have unit tests that use the Fake_Gateway and that cover Sample_Record writing, the failed-request record, the request-count stop, the `CI` refusal and the missing-key error.
2. THE analysis tool SHALL have unit tests with fixed Sample_Records that check each statistic of Requirement 9, including a case with a failed Sample and a case with byte-identical repeats.
3. THE inspection mode SHALL have tests with small generated PNG files (RGBA, RGB, and RGBA with a non-opaque pixel) that check the reported color type, the alpha minimum and maximum, and the metadata chunks.
4. THE experiment tooling SHALL NOT be imported by any production package, application, Action or workflow (`packages/`, `apps/`, `examples/`, `action/`, `.github/`), and no package build SHALL ship it. (Amended, C9.)
5. THE experiment tooling SHALL stay out of the default `npm test` network path: tests that launch Chromium SHALL be named `*.integration.test.ts`.

### Requirement 16: Results documentation

**User Story:** As a future maintainer, I want the measured result and the decision recorded, so that nobody has to repeat the experiment or guess why a format was chosen.

#### Acceptance Criteria

1. WHEN the experiment finishes, THE results document SHALL contain the Input_Inspection summary, the statistics of Requirement 9 per variant and per Case, the paired differences, the false positive and false negative rates, and the byte-identical variance.
2. THE results document SHALL state, for each comparison pair, the single factor that differs and the conclusion, or that the comparison is confounded (Requirement 5 criterion 9).
3. THE results document SHALL state the decision against the criteria of the Analysis_Plan, including the outcome "no variant is better" when it applies.
4. THE results document SHALL state which statements are measured and which are inferred, and SHALL NOT describe the preliminary evidence of the Introduction as confirmed.
5. WHERE the decision changes how the final image is exported, THE results SHALL be recorded as a new ADR under `docs/decisions/` that links ADR 0009 and states that the Reached_Threshold is unchanged.
6. THE results document SHALL link issues #91, #81, #50 and #66 and the pull request.
7. THE published results SHALL contain the Sample_Records or a link to them, with no key or credential (Requirement 10).
