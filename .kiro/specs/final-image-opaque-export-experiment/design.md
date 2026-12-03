# Design Document

## Overview

This design implements the experiment and the gated production change of `requirements.md` in this directory, for GitHub issue #91 in rfxlamia/ce, "Final image is sent to Jev as RGBA; an opaque export may raise state_reached". Related: issues #81, #50 and #66, ADR 0009 (the final image signal decides `finalState`) and ADR 0011 (M4 feature freeze). `SPEC.md` is normative and wins on any conflict. Working branch: `fix/91-opaque-final-image`.

Terms (Case, Export_Variant, Sample, Sample_Record, Analysis_Plan, Experiment_Design, Gate, Approval_Record, Pinned_Model) are the ones defined in the Glossary of `requirements.md`. Requirement numbers are written R1 to R16.

This document is the Experiment_Design of R2 and contains the Analysis_Plan of R9. It becomes binding only when a human records Gate 1 (R14.1). Until then every number marked "proposed" is a proposal.

### Revision 2: decisions applied

The human reviewed revision 1 and decided:

- Core variants: A, A′, B, C, plus Control and A-identity on a no-resize Case.
- Variant_D (area-average resampling) is deferred to a separate optional experiment, to be proposed only if the core result is inconclusive. `sips` (D2) is excluded because the primary environment is Windows and the project must stay portable to Linux.
- Comprehensive configuration: 2 positive Cases, 2 negative near-miss Cases, 1 control Case, 10 samples per variant per Case.
- Request budget: 160 core, 20 control, at most 5 preflight, cap 185 including preflight, counting every network attempt (failed requests and retries included).
- The 95% interval is accepted as a proposed convention. The 2-sigma rule is kept as a diagnostic, not a gate.
- Repeated requests on four screenshots are not independent evidence of general model accuracy.
- The benchmark is reduced to the smallest maintainable structure.
- No real request is authorized. Gate 2 must approve a verified monetary bound.

Conflicts between these decisions and `requirements.md` are listed in "Requirement conflicts and amendments". On 2026-12-02 the human requester approved amendments C1 to C8 explicitly and they were applied to `requirements.md` (see its "Amendment record"). That approval is not Gate 1, not Gate 2 and not the maintainer approval that ADR 0011 requires.

### Status of the evidence

| Statement | Status |
| --- | --- |
| `resizePngInBrowser()` draws onto a canvas and exports `canvas.toDataURL('image/png')`, which Chromium is expected to encode as RGBA | Code confirmed (`runtime/resize.ts`). The RGBA color type is expected and will be confirmed by decoding the bytes. |
| Resize runs only when the longest side is above 1536 | Confirmed in code (`jevImageBytes()` in `runtime/loop.ts`). |
| A screenshot at or below 1536 is sent as the original Playwright PNG | Confirmed in code. |
| `REACHED_THRESHOLD = 0.7` and the image decision is `image.stateReached >= REACHED_THRESHOLD` | Verified in source: `runtime/constants.ts` line 10 and `runtime/loop.ts` line 630. The DOM signal uses the same constant with `>=` (`loop.ts` lines 689 and 695). The doc comment on the constant mentions only State_Reached_DOM. ADR 0009 states the same 0.7 for the image. |
| `packages/ce/fixtures/jev/demo-app-screenshot.png` is 1280x800, PNG color type 2 (RGB), bit depth 8 | Observed by reading its IHDR bytes. It shows the older demo app (header, "Demo application", an Increment button and a counter at 0, no settings button). The `jev-gateway` and `ce-testing-spike` specs record that it was captured by the spike's Playwright script. It was not re-captured. |
| A fresh Playwright capture is also color type 2 | Hypothesis, supported by the fixture above. The Input_Inspection must confirm it. |
| Canvas RGBA about 0.45, alpha removed about 0.63, `sips` RGB about 0.73 to 0.75 | Preliminary, 3 samples each, several factors changed at once. Not a finding. |
| The alpha channel causes the lower score | Hypothesis. Not tested. This design does not assume it. |

## Problem statement and hypotheses

The Final_Image_Request carries one image. For a screenshot taller than 1536 pixels, that image is the browser-resized canvas export. Its `state_reached` probability decides `finalState` against 0.7. The preliminary scores straddle 0.7, so the export could flip a verdict. It is unknown which factor moves the score, and whether a higher score is also a more correct one.

| Id | Hypothesis | Tested by |
| --- | --- | --- |
| H1 | The alpha channel (color type 6 against 2) changes the classifier input | A′ against B (same encoder, same RGB values, alpha only) |
| H2 | The PNG encoder (Chromium against the repository encoder: deflate level, filters, chunks) changes the score | A against A′ (same decoded pixels, same color type, encoder only) |
| H3 | JPEG compression changes the score | B against C (lossy comparison) |
| H4 | The canvas round trip (RGB to RGBA) changes the score without any resampling | Control against A-identity |
| H5 | Resampling changes the score | Not tested in the core experiment (deferred, "not tested") |
| H6 | Classifier noise is as large as the observed differences | Within-cell spread (byte-identical repeats) |
| H7 | A higher score on a negative Case is a false positive, not an improvement | Ground-truth correctness at the threshold (R8) |

## Current architecture (verified)

```mermaid
sequenceDiagram
    participant L as runtime/loop.ts finish()
    participant C as runtime/capture.ts takeScreenshot
    participant D as Run_Dir (disk)
    participant R as runtime/resize.ts (blank Chromium page)
    participant K as jev/catalog.ts finalImageQuestions
    participant T as jev/transport-json.ts
    participant J as Jev
    L->>C: page.screenshot(fullPage, clip, mask)
    C->>D: PNG, full size, kept for the report
    L->>D: readFile bytes
    L->>L: jevImageBytes(): longest side > 1536 ?
    alt longest side <= 1536
        L->>L: send the original bytes
    else longest side > 1536
        L->>R: resizePngInBrowser(bytes, 1536, budget)
        R->>R: Image.decode, canvas.drawImage, smoothing high
        R->>R: canvas.toDataURL('image/png')  (RGBA expected)
        R-->>L: resized PNG, or undefined on failure/timeout
        Note over L: undefined or not fitting -> original bytes
    end
    L->>K: finalImageQuestions(claim, bytes)
    K->>T: state_reached + locate_subject
    T->>T: detectImageFormat (magic bytes), pngDimensions (PNG only)
    T->>J: POST /v1/systemone, data_base64 (one HTTP attempt for an image request)
    J-->>L: noul state_reached, box
    L->>L: finalState = p >= REACHED_THRESHOLD ? reached : not_reached
```

Relevant files and functions:

| File | Function or constant | Role |
| --- | --- | --- |
| `packages/ce/src/runtime/resize.ts` | `fitWithin()`, `resizePngInBrowser()` (exported), module-private `resizeScript()` | The Export_Path. The only production file the change may touch (R12.1). |
| `packages/ce/src/runtime/loop.ts` | `jevImageBytes()`, `finalImageRequest()`, `finish()` | Chooses resized or original bytes, sends the request, sets `finalState`. |
| `packages/ce/src/runtime/capture.ts` | `takeScreenshot()`, `measureFullPageClip()`, `maskTargetsFor()` | Produces the full-size PNG kept on disk. |
| `packages/ce/src/runtime/constants.ts` | `REACHED_THRESHOLD`, `FINAL_SCREENSHOT_MAX_HEIGHT` | Imported by the experiment and never redefined (R7.2). |
| `packages/ce/src/jev/limits.ts` | `JEV_IMAGE_MAX_SIDE`, `pngDimensions()`, `fitsJevImage()` | The 1536 limit. Applies to PNG only. |
| `packages/ce/src/jev/transport-json.ts` | `detectImageFormat()`, `createJsonTransport()` | Format by magic bytes. A JPEG bypasses the dimension check (R12.8). |
| `packages/ce/src/jev/catalog.ts` | `finalImageQuestions()` | Builds the request. Not changed (R12.3, D5). |
| `packages/ce/src/jev/hash.ts` | `stateHash()` | Includes the SHA-256 of the image bytes. Fake recordings are keyed on it. |
| `packages/ce/src/jev/probe.ts` | `sendFinalImage()`, `ProbeResult`, `ProbeOptions.fetch`, `sanitizeText()` | One Final_Image_Request through a fresh gateway with `maxRateLimitRetries` 0. Returns latency, status, token usage and answers. |
| `packages/ce/src/jev/gateway.ts` | `HybridJevGateway.#attemptLoop` | Retries on timeout, connection and server errors apply only to `kind === 'text'`. An image request is retried only for rate limits, and `sendFinalImage()` disables those. One Sample is therefore one HTTP attempt. |
| `packages/ce/src/jev/fake.ts` | `FakeJevGateway` | The Fake_Gateway. |
| `packages/ce/src/runtime/demo-app.testsupport.ts` | `buildDemoApp()`, `startPreview()`, `pickFreePort()`, `makeTempDir()`, `DemoAppCleanup` | Existing helpers that build and serve `examples/demo-app`. Reused for the capture step. |
| `packages/ce/src/scripts/verify-jev-image.ts` | CLI | Existing manual live script. Its CI refusal and run-plan style are copied. |

## Existing infrastructure reviewed

| Existing item | Reused | Reason |
| --- | --- | --- |
| `jev/probe.ts` `sendFinalImage()` | Yes | One request, no retries, latency and usage, sanitized errors. |
| `jev/catalog.ts` `finalImageQuestions()` | Yes, through `sendFinalImage()` | Unchanged request body (R3.6). |
| `jev/fake.ts` `FakeJevGateway` | Yes, in unit tests | Tests of the runner and the budget guard (R15.1). |
| `runtime/resize.ts` `resizePngInBrowser()` and `fitWithin()` | Yes | Produces Variant_A through the production path (R5.1). |
| `runtime/capture.ts` `measureFullPageClip()` and `takeScreenshot()` | Yes | Captures Source_Screenshots exactly as production does. |
| `runtime/demo-app.testsupport.ts` | Yes | Builds and serves the demo app. |
| `packages/ce/fixtures/jev/demo-app-screenshot.png` | Yes, as the Control Case image | Existing fixture, no capture needed. |
| `eval/agreement.ts`, `eval/report.ts`, `eval/memo.ts` | No | They compute agreement of eval-fixture questions and memoize gateway calls. They do not compute probability statistics, paired differences or Wilson intervals. The few statistics needed are written inline. |
| `scripts/verify-jev-image.ts` | Pattern only | It sends one image repeatedly. It has no variants, schedule or budget guard. |

## Benchmark architecture

The benchmark is isolated in `packages/ce/src/scripts/image-benchmark/`. No production module imports it (R15.4). It adds no key to `ce.yml`, no Action input and no `run.json` field (R7.6, R12.3).

```mermaid
flowchart LR
    subgraph prep[Offline, no key, no network]
        P0[capture: S1, S2 from demo-app] --> V
        S[sources + experiment.json] --> V[generate: A, A', B, C, A-identity]
        V --> I[inspect: Input_Inspection]
    end
    subgraph run[Gate 2 required for live mode]
        V --> Q[run: seeded interleaved schedule]
        Q --> BG[budget guard + counting fetch]
        BG -->|live| P[probe.sendFinalImage]
        BG -->|--dry-run| F[stub fetch, synthetic answers]
        P --> W[samples.jsonl]
        F --> W
    end
    subgraph post[Offline]
        W --> A[analyze: statistics, decision class, report.md]
    end
```

### Revised file structure (minimal)

All under `packages/ce/src/scripts/image-benchmark/`. Five source files and four test files. Revision 1 listed 13 modules; the sender, config, statistics, decision, report, resampler, `sips` and encoder modules are merged into these or removed.

| File | Responsibility |
| --- | --- |
| `cli.ts` | Argument parsing and the subcommands `capture`, `generate`, `inspect`, `run` (with `--dry-run`), `analyze`. Reads the key only inside `run`. |
| `inspect.ts` | Pure PNG and JPEG reader. Verifies signatures, chunk CRCs and chunk order, inflates and unfilters IDAT, and reports the properties of "Image inspection requirements". Exports `decodePng()` for `variants.ts`. Never trusts an extension or a MIME type. |
| `variants.ts` | Produces Export_Variants. Variant_A through the production `resizePngInBrowser()`. A′ and B through a small PNG encoder built on `node:zlib` (`deflateSync`, `crc32`) for color types 6 and 2. C and A-identity through one in-page canvas helper. Also holds the `capture` step. |
| `run.ts` | Config schema (zod, already a dependency) and loader, seeded schedule, budget guard, counting `fetch`, `--dry-run` stub, Sample_Record writer. |
| `analyze.ts` | Statistics, decision class and the Markdown report. A pure function of `samples.jsonl`. |
| `inspect.test.ts`, `run.test.ts`, `analyze.test.ts` | Unit tests. `run.test.ts` uses the Fake_Gateway. |
| `variants.integration.test.ts` | Chromium tests (R15.5). |

The only change outside that directory and `docs/` is one npm script line in `packages/ce/package.json`, `experiment:image-format`, in the style of `verify:jev-image`.

### Package exposure (verified)

- `packages/ce/package.json` has `"files": ["dist"]`, so only `dist/` is published.
- `packages/ce/tsconfig.build.json` excludes `src/scripts/**`, `**/*.test.ts`, `**/*.testsupport.ts` and `**/*arbitraries.ts`. The benchmark is not compiled into `dist/`.
- `src/index.ts` is the public API and will not export the benchmark. No production module will import `scripts/`.
- `tsconfig.json` still type-checks `src/scripts/`, and `action/` type-checks against `packages/ce` with `--rootDir ..`, so a type error in the benchmark can break `npm run typecheck`. The tasks include a check.
- A task adds a guard test that no file outside `scripts/` imports from `scripts/image-benchmark/` (R15.4).

## Image variant definitions

All variants of one Case derive from one stored Source_Screenshot file (R3.2).

| Id | Name | How it is made | Expected color type | Lossy |
| --- | --- | --- | --- | --- |
| A | Current export | `resizePngInBrowser(open, source, 1536, timeout)`, the production path. Its output is `canvas.toDataURL('image/png')`. | 6, confirmed by inspection | No |
| A′ | RGBA through the repository encoder | Decode A with `decodePng()` to RGBA pixels. Encode those exact pixels as color type 6 with `variants.ts`. | 6 | No |
| B | Opaque PNG | The RGB values of A′ (alpha dropped), encoded as color type 2 with the same encoder and settings as A′. | 2 | No |
| C | JPEG | A's decoded pixels drawn 1:1 (no scaling) on a canvas in Chromium, exported with `canvas.toDataURL('image/jpeg', 0.92)`. | JPEG | Yes |
| Control | No resize | The original bytes of the Control Case image (longest side at most 1536). | Read by inspection | No |
| A-identity | Canvas round trip without resampling | The Control image drawn 1:1 on a canvas of its own size and exported as PNG. | 6 expected | No |

Encoder settings (R2.3): the repository encoder writes the signature, `IHDR`, one `IDAT` produced by `zlib.deflateSync` at level 6 over rows with filter type 0 (None), and `IEND`. No ancillary chunks. These are proposed fixed values, recorded in each header. The JPEG quality is 0.92, which is the browser default for `toDataURL` and the likeliest accidental production choice.

Notes:

- B's RGB values must equal A's decoded RGB values. The inspection verifies this for every Case and fails the run on a difference (R5.2, R6.5).
- C is a lossy comparison (R5.3, D2). Its fidelity against B is reported as mean absolute RGB difference and PSNR, computed in Node from decoded pixels.
- A-identity and Control share the same Source_Screenshot. They differ in color type and encoder, and not in resampling.
- A′ and A-identity are new relative to the Glossary of `requirements.md` (see conflict C2).

## Factor separation

| Comparison | Factor isolated | Held constant | Remark |
| --- | --- | --- | --- |
| A against A′ | Encoder (Chromium against the repository encoder: deflate level, filter choice, chunks) | Decoded pixels, color type 6, dimensions, claim | Single factor |
| A′ against B | Alpha channel (color type 6 against 2) | RGB values, encoder, settings, dimensions, claim | Single factor |
| A against B | Alpha and encoder together | Pixels, dimensions, claim | Confounded when read alone. Read through A′. |
| B against C | Encoding family and JPEG compression | Pixels of A (C is derived from them), dimensions, claim | Lossy, so not pixel-identical. Fidelity reported. |
| Control against A-identity | Canvas round trip (RGB to RGBA) and the Chromium PNG encoder | Pixels, dimensions, claim | Single Case. No resampling. Differs in color type and encoder, so not separable further. |
| Within one cell | Classifier noise | Everything | Byte-identical repeats (R9.5) |
| Resampling | Not tested | n/a | Deferred. Reported as "not tested". |
| Dimensions | No clean pair | n/a | Dimensions and payload are recorded per Sample. The Control Case and the tall Cases differ in content and dimensions together, so no dimension-only conclusion is drawn. |

## Cases and ground truth (proposed, for human verification)

Source of the Cases: the existing demo-app scenarios. The demo app is a short page. To obtain a screenshot taller than 1536 pixels the capture uses a viewport of 1280x1967. That height is the one measured in issue #64 and used in `runtime/resize.integration.test.ts` (1280x1967 becomes 1000x1536). Production reaches this size when a page is that tall. The demo-app content is short, so the lower part of S1 and S2 is blank white (limitation L1).

Claim texts reuse the exact English strings of the existing integration tests where they exist, so the experiment can be read against those scenarios.

| Case | Claim (exact) | Screenshot | Dimensions | Ground truth | Reason | Source references |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | `the theme dropdown is fully visible inside the settings modal` | S1: settings modal open, theme list open | 1280x1967 expected, to be confirmed at capture | `expected_reached` | `#theme-list` is `position: static`, so the three options flow inside the modal. The existing scenario asserts the list is inside the modal and the viewport. | `examples/demo-app/index.html` (`#theme-list { position: static; }`); `runtime/dropdown-modal.loop.integration.test.ts` lines 294 to 320 (`THEME_CLAIM`, `inside(list, modal)`) |
| N1 | `the settings modal shows the current theme as Dark` | S1 (same image as P1) | same | `expected_not_reached` | Near miss. The word "Dark" appears in S1 as a list option, but the current theme output reads `Theme: Light`. The state described does not hold. | `index.html` (`<output id="current-theme">Theme: Light</output>`); `src/main.ts` (the output changes only when an option is clicked) |
| P2 | `the settings modal is open and shows both a theme selector and a language selector` | S2: settings modal open, language list open | same | `expected_reached` | Both triggers ("Choose theme" and "Choose language") sit in the open modal. | `index.html` (`#theme-trigger`, `#language-trigger` inside `#settings-modal`) |
| N2 | `the language dropdown is fully visible inside the settings modal` | S2 (same image as P2) | same | `expected_not_reached` | Near miss. The dropdown was opened, but `#language-field` has `overflow: hidden` and the list is positioned below the field, so it is clipped. This is the known not-reached scenario. | `index.html` (`#language-field`, `#language-list`); `runtime/dropdown-modal.loop.integration.test.ts` lines 346 to 370 (`LANGUAGE_CLAIM`) |
| K1 (Control) | `the page shows the Increment button and a counter with the value 0` | Existing file `packages/ce/fixtures/jev/demo-app-screenshot.png` | 1280x800 (read from IHDR), at most 1536, so no resize | `expected_reached` | The image, viewed, shows an Increment button and a counter reading 0. | `examples/demo-app/index.html` (`#increment`, `#count`), `src/main.ts` |

Pairing note: P1 and N1 share S1, and P2 and N2 share S2, so the page content is held constant and only the claim differs. There are two distinct pages and four distinct claims on the tall Cases (R4.1).

### Capture procedure for S1 and S2 (deterministic, not yet run)

S1 and S2 do not exist. The `capture` subcommand produces them once, and the files are then committed with their SHA-256 in `experiment.json`. Later runs never re-capture (R3.2, R3.3).

1. `npm ci` and `npx playwright install chromium` at the repository root.
2. `capture` builds `examples/demo-app` into a temporary directory with `buildDemoApp()` and serves it with `startPreview()` on a free port.
3. Launch Playwright Chromium. Open a page with viewport 1280x1967 and device scale factor 1.
4. S1: go to the base URL, click the button named "Open settings", click the button named "Choose theme".
5. S2: a fresh page, click "Open settings", click "Choose language".
6. For each: take the screenshot with `measureFullPageClip(page, FINAL_SCREENSHOT_MAX_HEIGHT)` and `takeScreenshot()` from `runtime/capture.ts`, with animations disabled and no masks. This is the production capture path.
7. Print width, height, color type and SHA-256 of each file.
8. A human opens both files and confirms each matches its Ground_Truth reason above. The labels are signed at Gate 1.

Fonts use `system-ui`, so pixels differ across operating systems. The experiment uses the committed files and hashes, so this does not affect comparisons. A recapture on another platform is a new experiment.

### Privacy and secret exposure

The demo app contains no credentials, personal data or fixture values (it is CE-unaware by design, SPEC 4.5). The three images show only demo UI text. `demo-app-screenshot.png` is already committed. A human looks at S1 and S2 before commit (R10.7). No request carries anything except the claim text and the image bytes.

### Case-related limitations

- L1. S1 and S2 are tall because of the viewport, and their content is short. About 60 percent of the image is blank. A real tall page has content throughout. This conflicts with the intent of R4.5 (see C7).
- L2. The scale factor 1536/1967 is 0.78. Pages near the 3072 pixel cap scale to 0.5 and are not tested.
- L3. Four screenshots from one small app give no evidence about other pages.

## Controlled experimental variables

| Variable | Control |
| --- | --- |
| Claim text | One string per Case, byte-identical across variants (R3.1) |
| Source pixels | One stored file per page, SHA-256 checked against `experiment.json` (R3.2, R3.3) |
| Dimensions | `fitWithin(size, 1536)` for A, A′, B and C of the tall Cases, asserted after generation. Control and A-identity keep the original size (R3.4). |
| Request body | Built by `finalImageQuestions(claim, bytes)` and unchanged except for the bytes (R3.6) |
| Model and provider | One provider, one requested model id. The dated id returned by the API is recorded per Sample (R3.5, R7.5). |
| Transport | The JSON transport through `sendFinalImage()`, sequential, rate-limit retries off |
| Browser | The Playwright Chromium of the repository, version recorded (R11.4, R11.5) |
| Decision rule | `REACHED_THRESHOLD` imported from `runtime/constants.ts`, compared with `>=` as `loop.ts` does |
| Order | Seeded interleaving (R3.7) |
| Time window | One session |

## Data collection methodology

### Order and interleaving

For each sample number `k` from 1 to 10, the runner shuffles all cells (Case and variant) with a seeded PRNG (mulberry32 over the seed in `experiment.json`, no dependency) and concatenates the rounds. Each variant appears once per round. The seed and the schedule are written to the header. Requests are sequential, with concurrency 1.

The 5 preflight requests are one each of A, A′, B and C on P1 and one Control on K1. They are marked `phase: "preflight"`, are counted in the cap, and are excluded from the analysis because they are not part of the randomized schedule.

### Sample_Record fields (JSON Lines, R7)

`phase` (`preflight` or `main`), `caseId`, `claimId`, `groundTruth`, `screenshotId`, `variant`, `sampleNumber`, `scheduleIndex`, `imageFormat`, `colorType` (or `"jpeg"`), `bitDepth`, `width`, `height`, `fileBytes`, `imageSha256`, `modelRequested`, `modelReturned`, `stateReached` (number or null), `finalState` (`reached`, `not_reached` or null), `latencyMs`, `httpAttempts`, `status`, `error` (sanitized or null), `usage` (`inputTokens`, `outputTokens`, each number or null), `costUsd` (number), `costBasis` (`usage` or `bound`), `mode` (`live` or `dry-run`). Image properties are read from the bytes at send time, never from the variant name, extension or MIME type (R6.2). A mismatch between the declared variant and the inspected color type stops the run. Only the `state_reached` probability is kept from the answers. The `box` answer and any free text are not written (R10.2).

### Header record

Experiment id, `mode`, provider, requested model, request options, seed, schedule, sample count, JPEG quality, encoder settings, `jevImageMaxSide`, `reachedThreshold`, platform, Node, Playwright and Chromium versions, the git commit, the SHA-256 of `experiment.json`, the Gate 2 Approval_Record reference and its numbers (request cap, maximum cost, maximum per-request bound, prices). It never contains a key or an Authorization header.

## Image inspection requirements

`inspect` reads decoded content and file bytes. It reports, for every Source_Screenshot and every generated variant:

1. Format from the magic bytes, and for a JPEG the `data:` MIME prefix of the in-browser export next to the format the transport detects (`detectImageFormat()`), so a mismatch is visible.
2. For PNG: color type, bit depth, interlace, chunk list in order, ancillary chunks (`gAMA`, `sRGB`, `iCCP`, `pHYs`), per-chunk CRC validity, IDAT inflate success, row filter types used, and that the decoded byte count equals height times row length. This is the PNG encoding validity check.
3. Alpha: for color types with alpha, the minimum and maximum alpha over all pixels and the count of pixels whose alpha is below 255. This is the evidence for "alpha values across compared pixels". If every alpha is 255, the report says the channel carries no transparency, so A against B is read as a representation effect (R6.4).
4. RGB equality: A against A′ against B, pixel by pixel, over every Case. A single differing value fails the run.
5. Dimensions of every variant against `fitWithin()` for the tall Cases, and against the source for Control and A-identity.
6. For JPEG: SOI and EOI markers, SOF precision, component count, width and height, and that the longest side is at most 1536 (the transport does not check this, F4).
7. The original screenshot color type of a fresh capture (S1, S2), the existing fixture, and the canvas export color type of A. This settles open question O10: whether the no-resize path is already opaque.
8. Existing resize and no-resize behavior: the inspection records the longest side of each source against `JEV_IMAGE_MAX_SIDE`, to show which path production would take. The behavior itself is already covered by `loop.unit.test.ts` (resize above the limit, original bytes otherwise) and is not re-implemented.
9. Optional probe: whether a canvas created with `getContext('2d', { alpha: false })` changes the color type of `toDataURL('image/png')`. This is offline, costs no request, and informs Gate 4. It is a hypothesis, not a variant.

The report states findings as measured. It does not state that the alpha channel is the root cause.

## Fake gateway strategy

- The runner takes one function, `sendSample(claim, bytes)`. Live and `--dry-run` call `sendFinalImage()` with different `fetch` arguments. Unit tests pass a sender backed by `FakeJevGateway`, with Recordings built in the test from small generated images and keyed through `stateHash`, which includes the image SHA-256.
- Unit tests cover: Sample_Record writing, a failed request (scripted failures `image-timeout`, `image-rate-limit`, `image-multipart-400`), the request cap, the budget guard, the CI refusal and the missing-key error (R15.1).
- `inspect.test.ts` uses generated PNGs: RGB, RGBA with all alpha 255, RGBA with one non-opaque pixel, one with a bad CRC, one with `gAMA`, `sRGB` and `iCCP`, a JPEG, and a file whose extension does not match its content (R15.3).
- `analyze.test.ts` uses fixed `samples.jsonl` fixtures, including a failed Sample, byte-identical repeats, zero spread, and a variant whose mean rises while its false positives rise (R15.2).
- Chromium tests are named `*.integration.test.ts`.
- No test and no CI step makes a real request (R1.5, R1.6). The existing `jev/fake.test.ts` and `jev/transport-json.test.ts` stay green (R13.4).

## Dry-run strategy

`run --dry-run` runs config load, schedule, budget guard, record writing and `analyze` with no key, no network and no read of `OPENROUTER_API_KEY`.

- It calls the real `sendFinalImage()` with a stub `fetch` (`ProbeOptions.fetch` exists). The stub returns a deterministic synthetic `noul` answer derived from the image hash plus a fixed term, and synthetic `usage`. The real transport, request body and local image checks (PNG signature, dimension limit, JPEG detection) run.
- Every record carries `mode: "dry-run"`. The report starts with "SYNTHETIC DATA, NOT A MEASUREMENT". Output goes to `dry-run/`.
- `analyze` refuses a file that mixes `live` and `dry-run` records. `run` refuses to start live if the output directory holds dry-run records.
- It prints the planned request count against the cap, and runs the budget guard against a synthetic bound, so the stop logic is exercised.
- The dry-run proves the machinery. It is no evidence about the classifier.

## Request and cost planning

Counting rule: requests = cells x samples per cell. Every network attempt counts, including failed attempts and any retry. The runner never re-sends a failed Sample.

| Part | Cases | Variants | Samples | Requests |
| --- | --- | --- | --- | --- |
| Core | P1, P2, N1, N2 | A, A′, B, C | 10 | 4 x 4 x 10 = **160** |
| Control | K1 | Control, A-identity | 10 | 2 x 1 x 10 = **20** |
| Main total | | | | **180** |
| Preflight allowance | | | at most 5 | **5** |
| **Cap, including preflight** | | | | **185** |

If preflight uses fewer than 5 requests, the unused allowance is not a retry budget. Total attempts never exceed 185. Additional variants, additional samples or any request beyond the cap need a separate approval. No real request is authorized at this stage.

### How the cap is enforced

1. The runner checks before each request: `attemptsSoFar + 1 <= cap`.
2. The `fetch` given to `sendFinalImage()` is a counting wrapper. It increments `attemptsSoFar` on every HTTP attempt and refuses an attempt beyond the cap. This is a backstop: the gateway makes one attempt per image request today (verified above, retries apply to text only and rate-limit retries are off), and the wrapper keeps the count correct if that changes.
3. Failed requests record a Sample with a null probability and count toward the cap.

### Cost model

Prices are per million tokens. Normalization, with all quantities in USD:

```
price_in_per_token  = P_in_per_million  / 1,000,000
price_out_per_token = P_out_per_million / 1,000,000

cost_request = max( minimum_charge,
                    input_tokens * price_in_per_token
                  + output_tokens * price_out_per_token
                  + images * per_image_fee )

total_cost   = sum of cost_request over every attempt, successful or failed
```

A unit test must fix this arithmetic: for example 1,000,000 input tokens at 0.04 USD per million is exactly 0.04 USD, and 1,000 tokens is 0.00004 USD. The number 0.04 is a test value only and is not a claim about the real price.

### Budget guard

The Gate 2 Approval_Record supplies, as numbers, a conservative per-request bound `maxRequestCostUsd` and a total `maxTotalCostUsd`. The runner uses a running total `spentUsd`:

- Before every attempt: stop if `spentUsd + maxRequestCostUsd > maxTotalCostUsd`. No request is sent that could exceed the remaining approved budget.
- After an attempt with reported usage: add `cost_request` computed from the usage (`costBasis: "usage"`).
- After an attempt with no usage (a failed request, or an API that omits usage): add `maxRequestCostUsd` (`costBasis: "bound"`), because billing of a failed request is unknown.
- If one request's computed cost exceeds `maxRequestCostUsd`, stop at once. The bound was wrong.
- The preflight is not authorization to spend. It starts only after Gate 2, and its requests are inside the approved cap and budget.

### Verified conservative cost bound (required before any live request)

Pricing is not verified. A search found third-party pages that quote about 0.04 to 0.042 USD per million input tokens for `typesafe/jev-1.14`, with output free. Those are aggregator pages and are not an acceptable basis. The OpenRouter model page returned no price text to the fetch tool. No cost estimate is stated.

Missing information, to be supplied and cited by the human before Gate 2:

1. The price per million input tokens and per million output tokens, from the provider's own pricing page or API model listing, with the date read.
2. Any per-image fee and any minimum charge.
3. A conservative upper bound on the tokens of one image request. Image token accounting depends on the provider and on the image size, so it is not derivable from file size. A bound may come from the documented per-request token limit.
4. Whether failed requests are billed.

Upper bound formula: `maxTotalCostUsd >= 185 x maxRequestCostUsd`. Gate 2 accepts a total at or above that product, or accepts a smaller total and understands that the runner will then stop early by the guard. The Approval_Record is a JSON file whose path is passed to `run` as `--approval`. The runner reads every number from it and takes no price from the command line, so numbers cannot disagree. The runner cannot verify that a human wrote the file. The agent never writes it (R14.6).

## Numerical analysis plan (Analysis_Plan, R9)

Fixed before any real request. Parameters are proposed. The human may change them only at Gate 1.

### What the data can and cannot support

- Ten requests of one variant on one screenshot send byte-identical input. They measure classifier noise on that screenshot. They are not ten independent observations of how the classifier treats a format.
- The independent unit of evidence is the Case. There are four tall Cases built from two pages, plus one control Case. Pooling 40 samples into one accuracy figure counts the same screenshot ten times.
- The provider may cache identical requests. Then repeats add nothing.
- Therefore: no interval in this plan is an interval about general classifier accuracy. Intervals computed from samples are labelled "conditional on this Case". The results never claim a format is better in general. They say what happened on these screenshots.

### Statistics (R9.2)

Per cell (Case and variant) with `n` valid samples: mean, median, standard deviation (sample, `n - 1`), minimum, maximum of `p`, the number of distinct values, and the number of failed samples. Cells are reported separately. Cells of different Ground_Truth are never pooled. A pooled figure may be shown, and is labelled as a convenience that overstates the evidence.

### Variation

- Within-case variation: the standard deviation of a cell, and `sigma_noise(v)`, the root mean square of the within-cell standard deviations of variant `v`.
- Between-case variation: the standard deviation of the cell means across Cases of the same variant and the same Ground_Truth, reported with the number of Cases (which is 2). With 2 Cases per class this is a description, not an estimate.
- The report states the ratio of between-case to within-case variation, so a reader sees whether Case choice matters more than noise.

### Paired comparisons (R9.3)

For a candidate `X` against `A` on the same Case: pair by sample number `k`, `d_k = p_X,k - p_A,k`. Report the mean difference, its minimum and maximum, and a 95 percent percentile bootstrap interval of the difference of the two cell means (10,000 resamples, seeded, each cell resampled independently). The interval is conditional on the Case. Pairing by `k` is a bookkeeping convention since samples are independent.

Also report a case-level table: for each candidate and each Case, the sign of the mean difference and whether the interval excludes 0. With 4 tall Cases the table is the primary summary and the pooled figure is secondary.

### Classification (R8, R9.4)

A Sample is correct when its `finalState` equals the Ground_Truth, where `finalState = reached` if `p >= REACHED_THRESHOLD`. The threshold is verified in source as 0.7 and is imported, never retyped, never tuned (R12.2).

Per cell: correct rate `r`, with a 95 percent Wilson interval (conditional on the Case). Per variant: false positive count and rate over valid samples of `expected_not_reached` Cases, and false negative count and rate over valid samples of `expected_reached` Cases, each also per Case. Failed requests are counted separately and are not treated as correct or incorrect.

### Repeated-request and caching diagnostics

- `distinctValues` per cell. If every cell has 1 distinct value, the report states "deterministic or cached: effective n = 1 per cell" and every decision class below carries that suffix.
- Latency of sample 1 against later samples per cell. A markedly lower later latency is reported as a possible cache signal. This is a hint and not proof.
- The experiment does not alter the claim or the image to defeat a cache, because that would break control of the variables.

### Diagnostics that are not gates

- Flip margin: cells where `|mean - 0.7| < 2 * sigma_noise(A)`. The factor 2 is a convention (about 95 percent coverage if noise were normal, which probabilities bounded in [0, 1] are not). It is reported as a diagnostic and decides nothing, per the human decision.
- Fidelity of C against B (mean absolute RGB difference, PSNR), payload ratio to A, latency mean, median and 95th percentile of successful requests.

### Hard gates (non-statistical)

| Id | Criterion |
| --- | --- |
| G1 | The candidate's output has no alpha channel, by inspection (PNG color type 2 or 0, or JPEG) |
| G2 | The candidate's failed-Sample count is not above that of A, and no failure is caused by the format |
| G3 | The candidate runs on Windows and Linux with existing dependencies, or Gate 4 justifies a dependency (R12.6, R12.7) |
| G4 | For JPEG, a production implementation keeps the longest side at most 1536 and adds a test (R12.8) |

### Flags

- FP flag: on any `expected_not_reached` Case, the candidate's false positive count is above that of A.
- FN flag: on any `expected_reached` Case, the candidate's false negative count is above that of A.
- Stability flag: on any cell, the lower 95 percent bootstrap bound of the ratio `s_X / s_A` is above 1 (the candidate is noisier than A). If `s_A = 0`, the ratio is reported as undefined and the cell is marked.

A flag removes the candidate from automatic recommendation (R8.5). A human at Gate 3 may still read the data.

### Decision classes (R9.6, R9.7)

The classes are evaluated per candidate against A, using Cases as the unit.

| Class | Condition |
| --- | --- |
| Contra-indicated | A hard gate fails, or an FP flag or FN flag is raised, or a Case exists where the candidate's correct rate is below A's and the paired interval excludes 0 in the unfavorable direction |
| Supported for these Cases | All hard gates pass, no flag, `r_c(X) >= r_c(A)` in every tall Case, and in at least one tall Case `r_c(X) > r_c(A)` with the paired interval for the mean difference above 0 (A made errors that X avoids on that Case) |
| No difference detected | All hard gates pass, no flag, `r_c(X) >= r_c(A)` in every tall Case, and no Case improved. This is not a claim of statistical non-inferiority, which this design cannot establish with 4 Cases (R9.10). |
| Inconclusive | Anything else, including a Case where `r_c(X) < r_c(A)` but the paired interval includes 0, failed samples that prevent a comparison, or a stability flag only |

Rules:

- The minimum improvement in correctness is "a Case where A errs and X does not, with the interval above 0". The maximum false positive rate is "no increase over A on any negative Case". The maximum standard deviation is "no stability flag". The rule for differences smaller than noise is "Inconclusive". These are the numbers R9.6 asks for, and none is invented: each comes from A's own data.
- A higher mean `state_reached` never moves a candidate up a class (R8.4).
- If A already classifies every sample of every Case correctly, no candidate can be "Supported for these Cases", because there is no error to avoid. The result is "No difference detected" at best, and non-inferiority is not claimed. The correctness case for a change is then not made by this data, and any adoption of an opaque export rests on a different argument (for example consistency with the no-resize path), which the human decides at Gate 3.
- With only 4 tall Cases from 2 pages, even "Supported for these Cases" is a statement about these screenshots.
- If the outcome is "Inconclusive" or "no variant better than A", the report says so and does not recommend a production change (R9.7). The deferred resampling experiment may then be proposed under a new approval.

## Deferred and excluded

- Variant_D1 (area-average resampling) is deferred. It may be proposed as a separate optional experiment if the core result is inconclusive, with its own Gate 1 and Gate 2. It is not implemented now.
- Variant_D2 (`sips`) is excluded: macOS only (F8), and the primary environment is Windows.
- Resampling is reported as "not tested" in the core experiment.

## Reproducibility

Commands from the repository root (R11.1). The npm script is added in Phase 3 and does not exist yet.

```sh
npx playwright install chromium

# Offline, no key, no network
npm run experiment:image-format -w continuous-evidence -- capture  --config <dir>/experiment.json
npm run experiment:image-format -w continuous-evidence -- generate --config <dir>/experiment.json
npm run experiment:image-format -w continuous-evidence -- inspect  --config <dir>/experiment.json

# Offline, synthetic
npm run experiment:image-format -w continuous-evidence -- run --dry-run --config <dir>/experiment.json

# Live. Needs Gate 1 and Gate 2. The key comes from the environment only.
npm run experiment:image-format -w continuous-evidence -- run \
  --config <dir>/experiment.json --approval <dir>/gate2-approval.json

# Offline
npm run experiment:image-format -w continuous-evidence -- analyze --samples <dir>/runs/<stamp>-live/samples.jsonl
```

- Every input is in `experiment.json` or the approval file. A rerun needs no source edit (R11.2).
- Offline modes run on Windows and Linux (R11.3).
- The same inputs and seed give the same SHA-256 for each offline variant on the same platform and browser version (R11.5). A and C come from Chromium and may differ across versions. A′ and B come from the repository encoder and are stable.
- `analyze` is a pure function of `samples.jsonl` (R9.8).
- The results document states platform, browser version, Pinned_Model and date (R11.6).

## Artifact structure

All under `docs/journal/v0.0/samples/issue-91-image-export/`. Source screenshots, `experiment.json`, the inspection report and results are committed. Generated variant files are reproducible and are git-ignored.

```
issue-91-image-export/
  experiment.json            Cases, claims, labels, source SHA-256, JPEG quality, n, seed, encoder settings
  gate2-approval.json        written by a human, never by the agent
  sources/                   S1.png, S2.png (captured), K1 references the existing fixture by path and SHA-256
  variants/                  generated files (git-ignored): <case>-<variant>.<ext>
  inspection/                inspection.json, inspection.md
  runs/<stamp>-live/         samples.jsonl, analysis.json, report.md
  dry-run/                   synthetic output (git-ignored)
```

## Security and secret handling

- The key is read from `OPENROUTER_API_KEY` (or `TYPESAFE_API_KEY`) in the process environment, inside `run` only, after the CI check, the approval file check and the cap and budget checks. `capture`, `generate`, `inspect`, `run --dry-run` and `analyze` never read it (R10.1).
- The npm script may use `tsx --env-file-if-exists=../../.env` as `verify:jev-image` does. The tool never reads `.env` itself, never prints it and never copies it (R10.2).
- A missing key stops the run before any request with a message that names the variable and not a value (R10.3).
- `CI` set means live requests are refused unless `--allow-ci` is passed, as in `verify-jev-image.ts` (R10.4). CI workflows never pass it.
- No live request without `--approval`. The runner stops at the cap and at the budget (R10.5).
- Errors pass through the existing `sanitizeText()`. The runner also scans every written line for the in-memory key value and aborts on a match.
- Only the `state_reached` probability is kept from a response. The `box` and free text are dropped.
- Source screenshots are checked by a human before commit (R10.7). A scan for key-shaped strings runs before the pull request (R10.6).
- No credential appears in this spec, steering, hooks or MCP configuration.

## Feature-freeze compliance (ADR 0011)

ADR 0011 starts the freeze on 2026-12-03, or on the date the last M4 issue merges, whichever is earlier. Read from GitHub on 2026-12-02: milestone "M4 Memikat" has 0 open and 3 closed issues (#14 closed 2026-11-28, #47 closed 2026-11-28, #15 closed 2026-12-01T03:53Z), and the ADR itself merged with #15 on 2026-12-01. The "last M4 issue merges" condition therefore appears already met, so the freeze is probably in effect now and not from tomorrow. This is a reading of the ADR text. The maintainer confirms it. `docs/HACKATHON.md` lists #81 and #91 among follow-ups, and issue #50 says an open-ended investigation must not block the critical path.

| Item | Forbidden by ADR 0011? | Assessment |
| --- | --- | --- |
| New Outcome, Surface or capability | Yes, if present | None. The benchmark is a manual script, not a CE capability. |
| New or reworded Jev question in `catalog.ts` | Yes | None. `finalImageQuestions()` is called unchanged (D5). |
| New `ce.yml` key, Action input, `run.json` field | Yes | None. Sample_Records live in experiment output (R7.6). |
| Regenerating `catalog.snapshot.json`, `ce.schema.json`, `run.schema.json` | Yes | None expected. If a guard test fails, stop and ask for a `freeze-exception`. |
| Benchmark tooling under `packages/ce/src/scripts/` and one `package.json` script line | Not in the Forbidden list | `packages/ce` is inside the freeze scope. The Allowed list names a defect fix, a test, documentation, a dependency security update and Site or Public_Demo content. A manual measurement script is none of these named items. It is test-like and documentation-like tooling that changes no runtime behavior. Whether it fits is a maintainer judgment. |
| Documentation, ADR, results under `docs/` | Allowed | Documentation. |
| Production change in `runtime/resize.ts` | Allowed only as a defect fix | Whether an RGBA export is a defect depends on the measurement. It is not established. The maintainer judges it at Gate 4. |
| A new dependency | Not in Allowed | None proposed. The encoder uses `node:zlib`. |

Maintainer approval: the maintainer (rfxlamia) is the only person who may grant an exception, through an issue labelled `freeze-exception` (ADR 0011). I do not know whether the requester is the maintainer. This design does not self-authorize. Gate 1 therefore includes a written maintainer confirmation, on issue #91, that the benchmark tooling is acceptable during the freeze, and, separately, a decision at Gate 4 on whether the production change is a defect fix. If the maintainer answers that the tooling needs an exception, a `freeze-exception` issue is opened before Phase 2.

Timeline risk: the freeze is probably already in effect (see above). The measurement, the analysis, Gate 3 and the production change cannot all complete before it. After the freeze only defect fixes are allowed. Tooling and measurement may still be allowed as documentation and tests, and the production change may not.

Architecture boundaries stay: only `jev/` knows the transports, question text stays in `jev/catalog.ts`, only `outcome/resolve.ts` decides the Outcome (R12.4). The benchmark imports from `jev/` and `runtime/`, and nothing imports the benchmark. `finalState` semantics, the threshold and `outcome/resolve.ts` are untouched (R12.2).

## Production change (after Gate 4 only)

Nothing here is built before Gate 3 and Gate 4 (R14.3, R14.4, R14.9). The change is limited to `runtime/resize.ts` and related tests (R12.1).

| Chosen | Shape | Dependency |
| --- | --- | --- |
| B, opaque PNG | `resizePngInBrowser()` returns RGBA pixels (or the RGBA PNG) to Node, which drops alpha and encodes color type 2 with `node:zlib`. Or the in-page script encodes with `CompressionStream('deflate')`. Chosen at Gate 4 from measured payload and time. | None |
| C, JPEG | Export `image/jpeg` at the Gate 3 quality, and keep the longest side at most 1536 with a test. | None |
| A, no change | Record the measurement only. | None |

Tests (R13): the resize integration test decodes the output and asserts color type 2 or 0 (or JPEG), the `fitWithin()` size and the 1536 limit. `loop.unit.test.ts` asserts original bytes are sent when no resize is needed and when the resize fails or times out. Fixtures keyed on image bytes are regenerated by their documented command (R13.5). The stored screenshot stays full size (R12.5). An ADR records the decision if the export changes (R16.5).

## Requirement conflicts and proposed amendments

**Status: C1 to C8 are approved by the human requester (2026-12-02) and applied to `requirements.md`.** The table keeps the original text of each conflict as the record of what changed. The last column was the proposal and is now the applied change. The applied wording is in `requirements.md`, and its "Amendment record" table maps each Cx to the changed requirements. Traceability: C1 R5.4, R5.5, R5.7, Glossary. C2 Glossary, R3.4, R5.7, R5.10 to R5.12. C3 R1.1. C4 R10.5, R10.8, R10.9. C5 R9.9. C6 R11.4. C7 R4.5. C8 R9.6, R9.10. For C7 the human chose the 1280x1967 viewport and no additional tall-page scenario, so open decision O3 is closed.

| Id | Requirement and exact text involved | Conflict with the Revision 2 decisions | Proposed minimal amendment |
| --- | --- | --- | --- |
| C1 | R5.4: "WHERE the platform supports an alternative RGB resampling tool, THE Experiment_Runner SHALL produce Variant_D from the Source_Screenshot ..." and R5.7: the Analysis_Plan "SHALL attribute differences to separate factors: ... the resampling algorithm (Variant_B against Variant_D) ..." | Variant_D is deferred and D2 is excluded. A local area-average resampler would be feasible on every platform, so R5.4 as written still asks for it. R5.7 asks for a resampling attribution that the core experiment does not produce. | R5.4: replace the condition with "WHERE the approved Experiment_Design includes Variant_D". R5.7: append "A factor whose variant is not in the approved Experiment_Design SHALL be reported as 'not tested'." |
| C2 | Glossary and R5: variants are A, B, C, D and Control | A′ (repository-encoded RGBA) and A-identity (canvas round trip on the Control image) are not defined. R5.2 defines B from "the same resized pixels as Variant_A", which still holds. | Add Glossary entries Variant_A_Node and Variant_A_Identity. Add to R5: produce A′ from the decoded pixels of A with the repository encoder, and A-identity from the Control image drawn 1:1 on a canvas. State the single factor each isolates. |
| C3 | R1.1: "... collect at least 10 Samples per Export_Variant for each Case ..." | Control and A-identity run only on K1, and A, A′, B and C only on the tall Cases. Control cannot run on a tall Case (it would be rejected for size). Read literally, R1.1 requires every variant on every Case. | R1.1: "... for each Case and each Export_Variant that the Experiment_Design assigns to that Case." |
| C4 | R10.5: "... SHALL NOT send a real request unless the run command carries a flag that names the maximum number of requests approved at Gate 2, and SHALL stop when that number is reached." | Additive gap. R10.5 does not count failed attempts and retries explicitly, and no requirement makes the monetary bound enforceable. R2.5 and R14.7 mention a maximum cost only as an approval content. | R10.5: replace the flag with an `--approval` file that carries the request cap and cost numbers, count every network attempt including failed ones, and add: "THE Experiment_Runner SHALL NOT send a request when the spent cost plus the per-request bound would exceed the approved maximum cost." |
| C5 | R9.2, R9.3 (statistics and paired differences over Samples) | Not a conflict in text. The human decision says repeated requests on four screenshots are not independent evidence. R9 does not state the unit of independence. | Add to R9: "THE Analysis_Plan SHALL state that the Case is the unit of independent evidence, SHALL label every Sample-level interval as conditional on its Case, and the results SHALL NOT describe the outcome as general classifier accuracy." |
| C6 | R11.4: "THE Experiment_Runner SHALL produce Variant_A, Variant_B and Variant_C with the Chromium that Playwright installs for the repository, so that the encoder is the one the production path uses." | A′ and B are encoded by the repository encoder in Node, not by Chromium. The stated reason (same encoder as production) holds only for A and C. | R11.4: "Variant_A and Variant_C are produced with the Chromium that Playwright installs. The pixels of Variant_A′ and Variant_B come from Variant_A, and their encoder and settings are recorded." |
| C7 | R4.5: "THE Experiment_Design SHALL include Source_Screenshots of the kind that produced the issue observation, including a page taller than 1536 pixels." | The demo-app page is short. S1 and S2 exceed 1536 pixels only because the capture viewport is 1280x1967. The screenshots are tall, the page content is not (limitation L1). | Either amend R4.5 to "a Source_Screenshot taller than 1536 pixels", or add a real tall page (for example `apps/site`) as an extra Case. The extra Case would add requests, for example 4 variants x 10 = 40 per Case, and is outside the approved 185. |
| C8 | R9.6: "... the minimum improvement in correctness, the maximum allowed false positive rate on `expected_not_reached` Cases, the maximum allowed standard deviation, and the rule when the difference is smaller than the byte-identical noise." | Compatible. Criteria are expressed as data-derived rules (see "Decision classes"), not fixed magnitudes, and the 2-sigma rule is a diagnostic. R9.6 asks for numbers. | No amendment if the human accepts data-derived rules as "numbers". Otherwise Gate 1 supplies fixed magnitudes. |

Items C1 to C4 and C6 changed the meaning of a SHALL. C5 and C8 are clarifications. C7 was a human choice (made).

## Open decisions and remaining blockers

| Id | Item | Needs |
| --- | --- | --- |
| O1 | Amendments C1 to C8: approved by the human and applied on 2026-12-02. Closed. | none |
| O2 | Human verification of the Ground_Truth of P1, N1, P2, N2 and K1 after S1 and S2 are captured and viewed | Gate 1 |
| O3 | The 1280x1967 viewport capture is accepted, with no additional tall-page scenario (C7). Limitation L1 remains. Closed. | none |
| O4 | Confirmation by the maintainer that the tooling is acceptable under the freeze, and a view on the production change (ADR 0011) | Gate 1, Gate 4 |
| O5 | A verified provider price, per-image fee, minimum charge, a conservative per-request bound and a maximum total cost | Gate 2 |
| O6 | Whether the provider caches identical requests | Preflight diagnostics, reported as a caveat |
| O7 | Whether importing `runtime/demo-app.testsupport.ts` from a script is acceptable, or the three build calls are copied | Gate 1 (minor) |
| O8 | A fresh Playwright capture's color type (supports or weakens the fixture-based hypothesis) | `inspect` result |
| O9 | Whether `getContext('2d', { alpha: false })` yields an opaque PNG | Optional offline probe, informs Gate 4 |
| O10 | Timeline against the freeze (see above) | Maintainer |

Resolved from revision 1: O12 (published package) is resolved. `files: ["dist"]` and `tsconfig.build.json` exclude `src/scripts/**`. O5, O6 and O2 of revision 1 are replaced by the decisions above.

## Human approval gates

| Gate | Approves | Blocks until approved |
| --- | --- | --- |
| 1 | This Experiment_Design, the Ground_Truth labels, the amendments C1 to C8, the maintainer confirmation on the tooling, and the cost approach | Any benchmark code, any real request |
| 2 | Real Jev execution, the 185-request cap, the verified maximum cost and the per-request bound | Any real request |
| 3 | The measured results and the format decision, or "no change" | Any production design |
| 4 | The production implementation and any dependency | Any change under `packages/ce/src/` outside `scripts/` |
| 5 | The tests and acceptance criteria | Opening a pull request |

An agent or a script never marks a Gate as passed (R14.6).

### Gate 1 checklist

- [x] S1 and S2 captured, viewed by a human, and the labels of P1, N1, P2, N2 and K1 confirmed (approved 2026-12-02, see "Approved Ground_Truth labels").
- [x] The negative claims are accepted as near misses (N1 and N2 approved as `expected_not_reached`).
- [x] Source screenshots checked for secrets and personal data (R10.7): reviewed by the human, and the page text contains only demo UI text.
- [x] The variant set is accepted: A, A′, B, C, Control, A-identity. D1 deferred and D2 excluded are accepted (finalized design confirmed 2026-12-02).
- [x] Encoder settings (level 6, filter 0, no ancillary chunks) and JPEG quality 0.92 are accepted (part of the finalized design).
- [x] The request plan is accepted: 160 core, 20 control, at most 5 preflight, cap 185 including every network attempt (confirmed 2026-12-02).
- [x] The analysis plan is accepted: Case as the unit, the 95 percent interval as a convention, the 2-sigma rule as a diagnostic, the hard gates, the flags and the four decision classes (confirmed 2026-12-02).
- [x] Amendments C1 to C8 are approved by the human (2026-12-02) and applied to `requirements.md`.
- [x] The maintainer has confirmed on issue #91 that the tooling is acceptable during the freeze, or a `freeze-exception` issue is open (O4). **Not met literally, and not required for the `spike/` location.** The item was written for tooling inside `packages/ce`, which is in the ADR 0011 scope. C9 moved the tooling to `spike/`, which is outside the scope, and ADR 0011 requires a maintainer exception only for forbidden changes. The scope analysis is in "Gate 1 record". The maintainer approved PR #104 (documentation only) and has not confirmed this reading. The requirement applies again at Gate 4 for anything under `packages/`.
- [x] The cost approach is accepted by the human on 2026-12-02 as a methodology only, with no approval to spend (session message "Resume Implementation Following Maintainer Review"): normalized per-million formula, per-request bound, stop before a request that could exceed the remaining budget, preflight is not authorization.
- [x] The tooling location, the five-file structure and the one `package.json` script line are accepted. Implemented under `spike/image-format-benchmark/` (see "Implementation location"); the `package.json` script line was not added. The human directed the spike location. The maintainer has not confirmed it.
- [x] The dry-run strategy is accepted (part of the benchmark architecture confirmed 2026-12-02).
- [x] An Approval_Record naming Gate 1, its author and its date is written by a human (R14.6). The record is the human's own session messages of 2026-12-02, transcribed in "Gate 1 record". It covers offline tooling in `spike/` only.

### Implementation location (revision 3, 2026-12-02)

The human asked for the tooling to prefer `spike/` and asked whether ADR 0011 permits that. Reading of ADR 0011:

- The freeze scope lists `packages/ce`, `apps/site`, `examples/demo-app`, `action/` (with `action.yml` and `action/dist/`) and `.github/workflows/`. `spike/` is not listed. `spike/jev-openrouter/` and `spike/jev-vercel/` are existing precedents ("Not a workspace member").
- The Forbidden items (Outcome, Surface or capability, a catalog question, a `ce.yml` key, an Action input, a `run.json` field) are all in product code. The spike adds none of them.
- Conclusion: tooling under `spike/` is outside the freeze scope, so ADR 0011 does not make it need a `freeze-exception`. This is a reading of the ADR text by the agent. The maintainer has not confirmed it. The production change in `runtime/resize.ts` stays inside the scope, is still gated by Gate 4, and still needs the maintainer.

Deviations from the earlier design, all in `spike/image-format-benchmark/`:

| Earlier design | Implemented |
| --- | --- |
| `packages/ce/src/scripts/image-benchmark/` and one `package.json` script in `packages/ce` | `spike/image-format-benchmark/`. No change under `packages/`. Its own `package.json` declares no dependency and is not a workspace member. Commands run from the repository root with `npx tsx`. |
| Files `cli`, `inspect`, `variants`, `run`, `analyze` | Same five, plus `capture.ts` (the capture step as its own file) and a `README.md`. |
| zod for the config | Manual validation in `run.ts`. No dependency on zod. |
| `demo-app.testsupport.ts` reused for the demo build | Not imported. `capture` serves a demo app built outside the repository with `vite build`. Open decision O7 is closed. |
| Fidelity of C against B (mean difference, PSNR) | Not computed. Node cannot decode JPEG without a dependency. B against A is verified exact by decoding. File size is recorded as the secondary measurement. |
| Optional `alpha: false` canvas probe in `inspect` | Measured once by a throwaway script during preparation (result: still color type 6). It is not part of the CLI. |
| A `package.json` script `experiment:image-format` | Not added. |
| Tests in the `packages/ce` vitest projects | Tests live in the spike and run with `npx vitest run` from the spike directory. `npm test` at the root does not run them, so CI does not exercise them. |
| `fetch` is called only inside `jev/` | The live path passes the global `fetch` to `sendFinalImage()` through the existing `ProbeOptions.fetch` seam, wrapped by `guardedFetch`. The seam exists for tests. Only the spike does it. |

Amendment C9 (applied 2026-12-02 on the human's explicit approval): D4, R14.9 and R15.4 of `requirements.md` now name `spike/image-format-benchmark/`. C9 is a human design decision. It is not a maintainer decision, and the maintainer's review of PR #104 (commit `0472dc1`, documentation only) is not an approval of C9. The methodology and the acceptance criteria are unchanged. Earlier sections of this document that name `packages/ce/src/scripts/image-benchmark/`, the `experiment:image-format` script or `-w continuous-evidence` commands describe the superseded location. Read them as `spike/image-format-benchmark/` and the commands in its `README.md`.

### Gate 1 record (2026-12-02)

This record transcribes decisions the human requester gave in the Kiro session. The agent did not decide any of them.

**Maintainer review of PR #104 (verified from GitHub on 2026-12-02).** Review 6146298105 on https://github.com/rfxlamia/ce/pull/104, URL https://github.com/rfxlamia/ce/pull/104#pullrequestreview-6146298105. Reviewer `rfxlamia`, `author_association` OWNER, state APPROVED, submitted 2026-12-02T07:17:42Z, on commit `0472dc18ba2fd06dee3a707649bfa57c70ffff30`. The review body is empty and there are no inline comments. The PR is still a draft. Issue #91 still has one comment (the question from `arwinwijaya`) and no reply. No `freeze-exception` issue exists.

Scope of that review: it approves the diff of PR #104, which is three Markdown files (`requirements.md`, `design.md`, `tasks.md`) at commit `0472dc1`. That commit names `packages/ce/src/scripts/image-benchmark/` as the tooling location. The review does not mention tooling, the location, the freeze, a `freeze-exception`, cost, Gate 2 or the production change. It is not an authorization for any change under `packages/`, for a live run or for a production change. This record does not read more into it.

Consequences, stated as the agent's reading and not as the maintainer's words:

- Documentation is an allowed change type under ADR 0011, so the documentation-only PR needed no exception.
- Tooling under `spike/` is outside the ADR 0011 scope (`packages/ce`, `apps/site`, `examples/demo-app`, `action/`, workflows), so ADR 0011 does not require an exception for it. The maintainer has not confirmed this reading.
- Anything under `packages/` (the production change in `runtime/resize.ts`) stays in scope and needs the maintainer at Gate 4.
- The local spec files now differ from the approved commit (revision 3 location section, amendment C9, status updates). They are uncommitted. The maintainer approved the earlier text, which named `packages/ce/src/scripts/`.

**Final Gate 1 status (2026-12-02): complete for offline experimental tooling in `spike/image-format-benchmark/` only.** The distinctions:

| Decision or authorization | Who | Covers | Does not cover |
| --- | --- | --- | --- |
| Approval of PR #104 (review 6146298105, commit `0472dc1`) | Maintainer `rfxlamia` | The three documentation files at that commit | C9, the tooling, its location, the freeze reading, cost, Gate 2, any production change |
| Amendment C9 (location `spike/image-format-benchmark/`) | Human requester, design decision | D4, R14.9, R15.4 of `requirements.md` | The maintainer's agreement. It is not a maintainer decision. |
| Gate 1 for offline experimental tooling | Human requester, with the governance reading below | Writing and running the benchmark offline in `spike/`: inspection, encoding, decoded-pixel checks, fake-gateway tests, synthetic dry-run, type checking | Live API execution, paid preflight, any production change |
| Live API execution (Gate 2) | Not given | Nothing | A human-written `gate2-approval.json` with verified prices and a cost bound is required |
| Production changes (Gate 4) | Not given | Nothing | Anything under `packages/`, in the ADR 0011 scope. The maintainer is required, because only a defect fix is allowed |

Governance reading of ADR 0011, by the agent: the freeze scope is `packages/ce`, `apps/site`, `examples/demo-app`, `action/` (with `action.yml` and `action/dist/`) and `.github/workflows/`. `spike/` is not listed and `README.md` describes it as "Early experiments with Jev providers". `CONTRIBUTING.md` restates the freeze in terms of Outcomes, runtime surfaces, questions, configuration keys, Action inputs and `run.json` fields. The spike adds none of them. ADR 0011 gives the maintainer the exception power for forbidden changes only. No other repository instruction (`AGENTS.md`, steering `workflow`, `structure`, `tech`, `product`, `CONTRIBUTING.md`, `README.md`) requires a maintainer approval for tooling outside the scope. On that reading no separate maintainer approval applies to the spike. If the maintainer reads it otherwise, this status reverts to pending.

| Item | Status | Reference |
| --- | --- | --- |
| Human approval of Gate 1 (the finalized specification) | Given by the human requester in the session message "Issue #91 — Gate 1 Approval and Phase 3 Implementation" | Session message, 2026-12-02 |
| Amendments C1 to C8 | Approved and applied | `requirements.md`, "Amendment record" |
| Capture, `npm ci` and Chromium for fixture preparation | Authorized and executed offline | Session message "Explicit Human Decisions and Pre-Gate 1 Execution" |
| Ground_Truth labels P1, N1, P2, N2, K1 | **Approved by the human** after reviewing the actual screenshots. See "Approved Ground_Truth labels" below. | Session message 2026-12-02, "I explicitly approve the following ground-truth labels" |
| Finalized design, analysis plan, benchmark architecture, 185-attempt maximum, amendments C1 to C8 | **Confirmed by the human** | Same session message |
| Maintainer authorization under ADR 0011 | **Not present** as of 2026-12-02. Issue #91 has one comment, the question from `arwinwijaya`, with no reply from `rfxlamia`, and no `freeze-exception` issue exists. | https://github.com/rfxlamia/ce/issues/91#issuecomment-7333748915 |

#### Approved Ground_Truth labels

Approved by the human requester on 2026-12-02 after reviewing the screenshots. The SHA-256 values were recomputed from the files on 2026-12-02 and match the values recorded during preparation. S1 and S2 currently exist only outside the repository, in `%TEMP%\ce-issue91\`, and are copied to `docs/journal/v0.0/samples/issue-91-image-export/sources/` only when the work is unblocked. K1 is the tracked fixture.

| Case | Exact claim text | Screenshot reference | SHA-256 | Dimensions, color type | Approved label |
| --- | --- | --- | --- | --- | --- |
| P1 | `the theme dropdown is fully visible inside the settings modal` | S1: `%TEMP%\ce-issue91\S1.png` (planned: `sources/S1.png`) | `df0182819653ad1846eb28eb8a131497bf708839963165c1207e69cf30d18f4a` | 1280x1967, color type 2, no alpha | `expected_reached` |
| N1 | `the settings modal shows the current theme as Dark` | S1 (same file as P1) | `df0182819653ad1846eb28eb8a131497bf708839963165c1207e69cf30d18f4a` | 1280x1967, color type 2, no alpha | `expected_not_reached` |
| P2 | `the settings modal is open and shows both a theme selector and a language selector` | S2: `%TEMP%\ce-issue91\S2.png` (planned: `sources/S2.png`) | `159890cba94627baa634c5bd84a898f58be56f351bd65aae3909dfb136364595` | 1280x1967, color type 2, no alpha | `expected_reached` |
| N2 | `the language dropdown is fully visible inside the settings modal` | S2 (same file as P2) | `159890cba94627baa634c5bd84a898f58be56f351bd65aae3909dfb136364595` | 1280x1967, color type 2, no alpha | `expected_not_reached` |
| K1 | `the page shows the Increment button and a counter with the value 0` | `packages/ce/fixtures/jev/demo-app-screenshot.png` | `0021e967f230040b9b6f2be53012023957786b4619f331caecd31fdd679be417` | 1280x800, color type 2, no alpha | `expected_reached` |

Visual reasons (unchanged from the review): S1 shows the three theme options inside the modal and the text "Theme: Light". S2 shows the modal with both selectors and no visible language option, because the list is clipped. K1 shows the Increment button and a counter reading 0. Any later change to a label, a claim text or a screenshot goes through R2.7 and a new Gate 1.

Because the maintainer authorization is missing, the checklist item "The maintainer has confirmed on issue #91 that the tooling is acceptable during the freeze, or a `freeze-exception` issue is open" is not satisfied. Benchmark implementation stays blocked (R14.1, R14.8) until a maintainer reply or a `freeze-exception` issue exists. The tooling location stays undecided between `packages/ce/src/scripts/image-benchmark/` and `spike/` until the maintainer answers.

## Gate 2 preparation (2026-12-02, not an approval)

Nothing here authorizes a request or spending. It is the material for the human's Gate 2 decision. The human writes `gate2-approval.json`. The agent does not.

### Model and provider (from the configuration and the production transport)

- `experiment.json`: provider `openrouter`, model `typesafe/jev-1.14`. This equals `PINNED_MODELS.openrouter` in `packages/ce/src/jev/gateway.ts`, which the experiment test asserts.
- Production transport: `BASE_URLS.openrouter` is `https://openrouter.ai/api`, the request goes to `/v1/systemone` with the key in `Authorization`, and the image travels as JSON `data_base64` (steering `jev-gateway-decision`). `sendFinalImage()` uses the same path.
- Official catalog entry, read 2026-12-02: id `typesafe/jev-1.14`, endpoint `TypeSafe | typesafe/jev-1.14-20261014`, provider TypeSafe, input modalities text and image.

### Verified pricing (official sources only, read 2026-12-02)

| Item | Value | Source |
| --- | --- | --- |
| Input price | 0.000000042 USD per token, so 0.042 USD per million tokens | `https://openrouter.ai/api/v1/models/typesafe/jev-1.14/endpoints`, field `pricing.prompt`. Also `https://openrouter.ai/typesafe/jev-1.14`: "TypeSafe: $0.042/M tokens input" |
| Output price | 0 | Same endpoint, `pricing.completion` is "0". `https://openrouter.ai/docs/guides/community/jev`: "Output tokens are free" |
| Discount | 0 | Same endpoint, `pricing.discount` |
| Image pricing | No separate charge. Image tokens are input tokens at the normal price. | `https://docs.typesafe.ai/images` ("Image tokens": "There is no separate charge for images"). `https://openrouter.ai/docs/guides/community/multimodal-decisions.md`: "Images count as input tokens at the normal price" |
| Image-token accounting | **Not published.** TypeSafe writes: "We'll be providing guidance on estimating image token usage soon." No per-image formula exists. | `https://docs.typesafe.ai/images` |
| Context length (largest request) | 262,144 tokens, and `max_prompt_tokens` 262,144. A request beyond it fails with `400 max_tokens_exceeded`. | Endpoint listing above, and `https://docs.typesafe.ai/images` (Errors) |
| Minimum charge, per-request fee | **None is listed.** The `pricing` object has only `prompt`, `completion` and `discount`. The model page says its table includes "per-request charges", and none is shown for Jev. An absent entry is not proof of zero. | Endpoint listing above |
| Failed-request billing | Stated only for upstream failures: HTTP 502 "failed generations are not billed". Not stated for 400, 413, 429 or timeouts. Treated as possibly billable. | `https://openrouter.ai/typesafe/jev-1.14` (Errors) |
| Real usage and cost per call | The response carries `usage.input_tokens` and, on OpenRouter, `usage.cost` | `https://openrouter.ai/docs/guides/community/jev` |

Image limits that apply to the approved images (all pass): PNG or JPEG, 280 to 1568 px per side (OpenRouter's page says 256), 78,400 to 2,458,624 pixels. The largest approved image is 1000 x 1536 = 1,536,000 pixels. The API removes metadata and re-encodes each image, which is relevant to the hypothesis that the PNG color type reaches the classifier at all.

### Conservative upper bound

- Per request: the largest request the provider accepts is the context length, so cost is at most 262,144 tokens x 0.000000042 = **0.011010048 USD**. Output is free. No image fee is listed. Proposed `maxRequestCostUsd` **0.01102** (rounded up).
- Total for 185 attempts: 185 x 0.01102 = 2.0387 USD. Proposed `maxTotalCostUsd` **2.04**. The guard charges every failed request at the bound, so this holds even if every failure is billed.
- The actual cost is expected to be far below the bound, because a screenshot of about 1.5 megapixels is far below 262,144 tokens. The number of tokens per image is not published, so no estimate is given. The preflight would reveal it, and the preflight is inside the 185 attempts and the budget.
- Residual risk the bound does not cover: a per-request fee or minimum charge that the catalog does not list. Mitigation: the runner stops when one request costs more than the bound by token count, and the human compares the key's `usage` before and after the run (`GET https://openrouter.ai/api/v1/key`) with `analysis.json` `totalCostUsd`. A difference beyond rounding means an unlisted charge.
- Gate 2 stays blocked until the human has checked these sources and accepts the residual risk. The account needs credit of about 2.04 USD or more. OpenRouter also holds an in-flight estimate and can answer `402`. The runner never retries.

### Budget safety review (2026-12-02)

Question: does the conservative request bound cover every applicable charge, and does a dedicated key with a USD 2.04 credit limit add a useful second control?

Official statements read on 2026-12-02:

| Statement | Source |
| --- | --- |
| The `pricing` object of `typesafe/jev-1.14` and of `~typesafe/jev-latest` has only `prompt` ("0.000000042") and `completion` ("0"). Other models in the same catalog (737 models) carry the keys `request`, `image`, `image_token`, `web_search` and others where those prices exist. Jev has none of them. | `https://openrouter.ai/api/v1/models?output_modalities=all`. OpenRouter's pricing page says the `pricing` object holds "prompt, completion, and per-request prices" |
| Inference is billed at the provider's list price on every plan. OpenRouter's fee (5.5 percent on Standard) is charged "when you buy credits ... never on individual requests". | `https://openrouter.ai/pricing`, FAQ |
| "Are failed or fallback attempts billed? No. An attempt that errors is not charged for its model tokens." | `https://openrouter.ai/pricing`, FAQ |
| Images count as input tokens at the normal price. No separate image charge. | `https://docs.typesafe.ai/images`, `https://openrouter.ai/docs/guides/community/multimodal-decisions.md` |
| An API key can carry a credit `limit`, an optional `limit_reset` (daily, weekly, monthly, or none) and `include_byok_in_limit` (about external BYOK cost only). `GET /api/v1/key` returns `limit`, `limit_remaining` and `usage`. A key whose limit is exhausted gets HTTP 402 with `limit_source: openrouter_key_limit`. | `https://openrouter.ai/docs/api-reference/limits`, `https://openrouter.ai/docs/guides/overview/auth/management-api-keys` |
| OpenRouter "charges a request when it finishes" and holds an up-front estimate for in-flight requests, which "does not include per-request fees". | `https://openrouter.ai/docs/api-reference/limits` |

What the bound covers: input tokens (at most the 262,144-token context window), output (free), image tokens (inside the input tokens), and the platform fee (not a per-request charge). A failed request is charged at the bound by the local guard, which is more than the official "not charged".

What it does not prove:

- A per-request fee or minimum charge that is absent from the catalog. The catalog lists such prices for other models, so absence for Jev is strong evidence, and it is not a guarantee. It is disclosed in `pricing.unverifiedCharges`.
- The local guard computes cost from token counts. It cannot see a charge that is not a token charge. The post-run comparison of the key's `usage` before and after the run (commands below) does.
- The number of tokens one image costs is not published. The bound ignores it by using the context window, which is a loose bound.

Provider-side key limit of USD 2.04: appropriate as a second, independent control, with these properties taken from the documentation:

- It is enforced by the provider and counts what the provider actually bills, so it also stops a run if an unlisted charge appears. The local guard cannot do that.
- It acts after the credit is spent, not before a request: OpenRouter charges a request when it finishes. The documentation does not say that a request that would cross the limit is refused in advance. With concurrency 1, as the runner uses, the worst overshoot is one request, at most about USD 0.011 by the bound. The effective ceiling is therefore about USD 2.05, and in practice the run is expected to cost far less.
- With `limit_reset` set to none, the limit is a lifetime cap for that key. The key should be created for this run and deleted or disabled afterwards.
- A key limit equal to `maxTotalCostUsd` makes the two controls agree. A smaller limit lets the provider stop the run before the local budget. The `check-approval` command warns in both cases and when the field is `null`.
- Creating a key with a limit is possible in the dashboard (`https://openrouter.ai/settings/keys`) or through the key management API with a management key. The agent does neither.
- The account balance must cover the limit. A `402` can also come from the account balance or the in-flight budget, and the runner does not retry.

### `gate2-approval.json` format (as read by `run.ts`)

| Field | Type | Meaning |
| --- | --- | --- |
| `gate` | number, must be 2 | |
| `approvedBy`, `approvedAt` | string | Who approved, and the date (`YYYY-MM-DD`) |
| `maxRequests` | integer greater than 0, at most 185 | Cap on every network attempt, preflight and failures included |
| `maxTotalCostUsd` | number greater than 0 | Maximum spend |
| `maxRequestCostUsd` | number greater than 0 | Conservative bound of one request. The runner stops before a request when spent plus this bound exceeds the total, charges a request without usage at this bound, and stops when a request costs more than it. |
| `pricing.inputPerMillionUsd`, `pricing.outputPerMillionUsd` | number, input greater than 0 | Prices per million tokens |
| `pricing.perImageFeeUsd`, `pricing.minimumChargeUsd` | number, 0 or more | Add-ons |
| `pricing.source` | https URL | The provider source |
| `pricing.readOn` | `YYYY-MM-DD` | Date the source was read |

Proposed content for the human's review (replace the two placeholders, check the sources, and decide whether `perImageFeeUsd` and `minimumChargeUsd` of 0 are acceptable):

```json
{
  "gate": 2,
  "approvedBy": "<your name>",
  "approvedAt": "<YYYY-MM-DD>",
  "maxRequests": 185,
  "maxTotalCostUsd": 2.04,
  "maxRequestCostUsd": 0.01102,
  "providerKeyLimitUsd": 2.04,
  "pricing": {
    "inputPerMillionUsd": 0.042,
    "outputPerMillionUsd": 0,
    "perImageFeeUsd": 0,
    "minimumChargeUsd": 0,
    "source": "https://openrouter.ai/api/v1/models/typesafe/jev-1.14/endpoints",
    "readOn": "2026-12-02",
    "unverifiedCharges": [
      "per-request fee or minimum charge: the catalog lists none for this model, and an absent entry is not proof of zero",
      "image token count: TypeSafe has not published it, so the per-request bound uses the context window",
      "billing of failed requests: OpenRouter states that an errored attempt is not charged for model tokens, and the guard still charges a failure at the bound"
    ]
  }
}
```

Two fields were added after the first draft, so that unknowns are disclosed in the file and the second spending control is recorded: `pricing.unverifiedCharges` (required array of non-empty strings, `[]` only when every charge is verified) and `providerKeyLimitUsd` (required, a number or `null`). `providerKeyLimitUsd` records the credit limit that the human sets on the dedicated key. The runner does not enforce it, the provider does.

The file holds numbers and a name and no secret. `check-approval` reviews it offline and rejects placeholders in angle brackets, a non-https source, an unreadable date, more than 185 requests, and a missing input price.

### Live commands (PowerShell, from the repository root, for the human to run after Gate 2)

The agent does not run them. They are also in `spike/image-format-benchmark/README.md`.

```powershell
Set-Location D:\Development\devops\ce
$cfg      = 'docs/journal/v0.0/samples/issue-91-image-export/experiment.json'
$approval = 'docs/journal/v0.0/samples/issue-91-image-export/gate2-approval.json'   # written by you, never by the agent

# 1. Put the key in this session only, and confirm it exists without showing it
$env:CI = $null
$secure = Read-Host 'OPENROUTER_API_KEY' -AsSecureString
$env:OPENROUTER_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
if ([string]::IsNullOrEmpty($env:OPENROUTER_API_KEY)) { 'OPENROUTER_API_KEY is MISSING' } else { 'OPENROUTER_API_KEY is set' }

# 2. Validate the approval file and the offline prerequisites (no request is sent)
npx tsx spike/image-format-benchmark/cli.ts check-approval --config $cfg --approval $approval
npx tsx spike/image-format-benchmark/cli.ts generate --config $cfg
npx tsx spike/image-format-benchmark/cli.ts inspect  --config $cfg

# 3. Key metadata before the run. This is OpenRouter's free metadata call, not a Jev request.
$headers = @{ Authorization = "Bearer $env:OPENROUTER_API_KEY" }
$before = (Invoke-RestMethod -Uri 'https://openrouter.ai/api/v1/key' -Headers $headers).data
"usage before: $($before.usage) USD; key limit remaining: $($before.limit_remaining)"

# 4. The live run: 5 preflight requests first, then 180 scheduled requests, at most 185 attempts
npx tsx spike/image-format-benchmark/cli.ts run --config $cfg --approval $approval 2>&1 | Tee-Object -FilePath "$env:TEMP\ce91-live-run.log"

# 5. Locate the result
$samples = Get-ChildItem docs/journal/v0.0/samples/issue-91-image-export/runs -Recurse -Filter samples.jsonl | Sort-Object LastWriteTime | Select-Object -Last 1
$samples.FullName

# 6. Analysis report (the run already wrote analysis.json and report.md next to samples.jsonl)
npx tsx spike/image-format-benchmark/cli.ts analyze --samples $samples.FullName
Get-Content (Join-Path $samples.DirectoryName 'report.md')

# 7. Reconcile the cost with the provider's own number
$after = (Invoke-RestMethod -Uri 'https://openrouter.ai/api/v1/key' -Headers $headers).data
"spent according to the provider: $([math]::Round($after.usage - $before.usage, 6)) USD"
"spent according to the run:      $((Get-Content (Join-Path $samples.DirectoryName 'analysis.json') -Raw | ConvertFrom-Json).totalCostUsd) USD"

# 8. Remove the key from the session
Remove-Item Env:OPENROUTER_API_KEY
```

### Gate 2 record (2026-12-03)

Transcribed from the human's session message of 2026-12-03 and from `gate2-approval.json`, which the human wrote. The agent did not write or sign it.

- Approved: the live experiment strictly within the file: 185 network attempts including the preflight, 2.04 USD modeled total, 0.01102 USD modeled maximum per request, a dedicated OpenRouter key with a provider-side limit of 2.04 USD and no reset.
- Not approved: a second live run, any variant, sample or request beyond the matrix, any production change, and Gate 3.
- The modeled budget is not a guaranteed maximum provider charge. The four disclosed uncertainties stay visible: per-request or minimum charges not listed in the catalog, the unpublished image token count, the handling of failed-request billing by the conservative guard, and provider-side credit enforcement that may occur after a request completes, so an overshoot is possible.
- Preflight gates implemented before the live run (tests: 84 pass): the main run starts only if every preflight request succeeded, returned a `state_reached` probability, reported token usage, and reported a model that starts with the requested `typesafe/jev-1.14`, and only if the projected cost stays within the approved total.
- Status of the live run: not executed. The agent's terminal has no `OPENROUTER_API_KEY`, and the key is never requested in chat. The human runs `spike/image-format-benchmark/live-run.ps1` from their own PowerShell session.
