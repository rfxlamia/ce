# Continuous Evidence: Demo Guide

[Back to the README](../README.md) · [Hackathon overview](./HACKATHON.md) · [Architecture](./ARCHITECTURE.md)

This guide lets a reviewer see Continuous Evidence (CE) produce and explain
Evidence, with or without an API key.

> [!TIP]
> **TL;DR.** Start with Path A. It needs no API key. Path B needs Node.js
> 22.12+, Chromium and a Jev API key.

| Path | Needs | Shows |
| --- | --- | --- |
| [A1 to A2](#a1-the-demo-app-public) | A browser | The demo app and the recorded sample report |
| [A3 to A4](#a3-regenerate-the-sample-report-locally-mirrors-ci) | Node.js, Chromium, no key | Local regeneration and the `SKIPPED` and `UNSUPPORTED` scenarios |
| [Path B](#path-b-live-verification) | Node.js, Chromium, Jev API key | A live run against your own app |

## Contents

1. [Objectives and limits](#objectives-and-limits)
2. [Verification legend](#verification-legend)
3. [Path A: no API key](#path-a-no-api-key)
4. [Path B: live verification](#path-b-live-verification)
5. [Demo video](#demo-video)
6. [Evidence to capture separately](#evidence-to-capture-separately)
7. [Verified versus expected, at a glance](#verified-versus-expected-at-a-glance)

## Objectives and limits

**What the demo shows**

- A Change, its Claim and the Assessment that decides whether runtime
  Evidence is needed.
- A real browser run against a demo app, with a step timeline that lists the
  alternatives the classifier considered and their probabilities.
- Three Outcomes: `EVIDENCED`, `SKIPPED` and `UNSUPPORTED`, and why they
  differ.

**What the demo does not show**

- Path A uses recorded or scripted classifier answers. It does not show how a
  live classifier behaves.
- Selectivity of the Assessment on real pull requests is not demonstrated
  here. See the [README](../README.md#known-limitations).
- No cost, latency or coverage figure is claimed.

## Verification legend

Every command and result below carries one of three labels.

| Label | Meaning |
| --- | --- |
| **Verified** | Observed by the author on the date given, from a public page or a source file |
| **Mirrors CI** | The same command that a workflow in this repository runs. Not executed by the author of this guide |
| **Expected** | Derived from reading the source or a test. Not executed |

No command in this guide was executed while it was written: the author had no
way to run commands and did not use any API credits. Treat everything labelled
"Mirrors CI" or "Expected" as unconfirmed until you run it, and report
differences.

## Path A: no API key

### A1. The demo app (public)

**Verified (2026-12-01):** [rfxlamia.github.io/ce/demo](https://rfxlamia.github.io/ce/demo/)
loads a page titled "CE Demo App" with the heading "Demo application", a
counter showing 0, and a note that the app is the verification target and
knows nothing about CE. It is built from
[`examples/demo-app`](../examples/demo-app).

**Expected (from [`index.html`](../examples/demo-app/index.html) and
[`main.ts`](../examples/demo-app/src/main.ts)):**

1. Click **Open settings**. A Settings modal opens.
2. Click **Choose theme**. A list (Light, Dark, System) opens inside the modal.
3. Click **Choose language**. Its list is positioned below a container with
   `overflow: hidden`, so it is clipped by design. The source comment says the
   list "only exists to show clipping".

This is the situation the sample Claim describes.

### A2. The sample report (public)

**Verified (2026-12-01):**
[rfxlamia.github.io/ce/sample-report](https://rfxlamia.github.io/ce/sample-report/)
is titled "EVIDENCED · CE run 2026-01-02T03:04:05.678Z". The timestamp is a
fixed test clock.

> [!IMPORTANT]
> **Recorded, not live.** The browser run is real: Chromium drives the built
> demo app. The classifier answers are not live. The Assessment answers come
> from a scripted stub (model `stub-model`). The step decisions replay
> recordings of earlier answers (model `typesafe/jev-1.14-20261014`). The
> final-image answers are fixed test values (model `typesafe/jev-1.14-test`).
> The page carries a banner saying so.

Sources: [`scenarios.testsupport.ts`](../packages/ce/src/run/scenarios.testsupport.ts),
[`runtime-dropdown-modal.recordings.json`](../packages/ce/src/jev/fixtures/runtime-dropdown-modal.recordings.json),
[`gateway.testsupport.ts`](../packages/ce/src/runtime/gateway.testsupport.ts),
[`generate-sample-report.ts`](../packages/ce/src/sample-report/generate-sample-report.ts).

**How to read it** (values below are **Verified** from the page text on
2026-12-01):

| Section | What to look at |
| --- | --- |
| Outcome | `EVIDENCED`. The first note says every probability is a signal, not a verdict on correctness |
| Claims | One Claim, `c1`: "the theme dropdown is fully visible inside the settings modal". It was declared with `--claim`, so there is no classifier signal for it |
| Assessment | Evidence required: yes. Decided by classifier signals plus thresholds. Surface `browser_ui`. `runtime_observable` 0.95, `checks_adequate` 0.05. Thresholds: claim 0.60, observable 0.60, adequate 0.70, uncertainty band ±0.10, on uncertain: evidence. No existing Checks recorded |
| Step timeline | Step 0: click "Open settings" (executed). Step 1: click "Choose theme" (executed). Step 2: `done` (not executed). Each step lists the alternatives considered and their probabilities |
| Final screenshot | Box highlight at x 0.25, y 0.25, width 0.5, height 0.5. `state_reached` 0.93 and `state_reached_dom` 0.92 |
| Logs | Stop reason `reached`: the classifier judged that the state described by the Claim was reached |
| Raw `run.json` | The full record, with `schemaVersion` "3" |

Why the numbers look the way they do: `needed` is true because
`runtime_observable` (0.95) is at least 0.6 and `checks_adequate` (0.05) is
below 0.7, on a supported surface. See
[`assessment/combine.ts`](../packages/ce/src/assessment/combine.ts).

### A3. Regenerate the sample report locally (Mirrors CI)

These steps mirror the Pages workflow
([`pages.yml`](../.github/workflows/pages.yml)). The generator reads no API
key: it injects its own gateway and removes the key variables from the
environment it passes to the run.

Prerequisites: Node.js 22.12 or newer, npm, Git, and a Chromium for
Playwright.

```sh
npm ci
npx playwright install chromium
```

Build the demo app into a folder **outside the repository**. Use an absolute
path: Vite resolves a relative `--outDir` against `examples/demo-app`.

```sh
# macOS, Linux or WSL2
EX="$(mktemp -d)"
npm run build --workspace @ce/demo-app -- --outDir "$EX/dist" --emptyOutDir
npx tsx packages/ce/src/sample-report/generate-sample-report.ts "$EX/dist" "$EX/out"
```

```powershell
# Windows PowerShell (native Windows behavior is unverified, see Troubleshooting)
$EX = Join-Path $env:TEMP "ce-demo"
npm run build --workspace @ce/demo-app -- --outDir "$EX\dist" --emptyOutDir
npx tsx packages/ce/src/sample-report/generate-sample-report.ts "$EX\dist" "$EX\out"
```

**Expected (from the source):**

- The Vite build prints the generated asset list and exits 0.
- The generator prints nothing on success and exits 0. On failure it prints
  `generate-sample-report failed: ...` to stderr and exits 1.
- `$EX/out` contains `index.html` (the report with the banner) and the step
  screenshots as PNG files, likely `step-0.png`, `step-1.png`, `step-2.png`
  and a final `step-2-final.png`. At least three PNG files are expected, which
  matches the end-to-end test.
- Opening `index.html` shows the same sections as the public sample report.
  Values that depend on timing or the port (such as the local URL in the
  timeline) differ.

Because of how the process is stopped, a leftover `vite preview` process is
possible on native Windows. See [Troubleshooting](#troubleshooting).

### A4. The `SKIPPED` and `UNSUPPORTED` scenarios (Mirrors CI)

Three end-to-end tests call `run()` with scripted or recorded classifier
answers and no API key. They run from `packages/ce`:

```sh
cd packages/ce
npx vitest run src/run/pipeline.skipped.e2e.test.ts
npx vitest run src/run/pipeline.unsupported.e2e.test.ts
npx vitest run src/run/pipeline.e2e.test.ts
```

| Scenario | Test file | Needs | Inputs (from [`scenarios.testsupport.ts`](../packages/ce/src/run/scenarios.testsupport.ts)) | Expected Outcome |
| --- | --- | --- | --- | --- |
| Existing Checks adequate | `pipeline.skipped.e2e.test.ts` | Neither a Subject nor a browser | Surface `browser_ui`, `checks_adequate` 0.95, `runtime_observable` 0.10, one passing JUnit Check for the counter Claim | `SKIPPED`, reason `not-required`, exit code 0 |
| Backend-only Change | `pipeline.unsupported.e2e.test.ts` | Neither a Subject nor a browser | Surface `backend_internal`, `checks_adequate` 0.05, `runtime_observable` 0.60 (inside the uncertainty band, so the `evidence` policy requires Evidence) | `UNSUPPORTED`, reason `surface-unsupported`, exit code 0 by default |
| Dropdown in a modal | `pipeline.e2e.test.ts` | Chromium and a demo-app build (the test builds it) | Surface `browser_ui`, 0.95 and 0.05, recorded step answers | `EVIDENCED`, reason `evidence-collected`, exit code 0 |

What the tests assert (read from the files): no stderr output; the outcome and
reason above; a valid `run.json` for `SKIPPED` and `UNSUPPORTED`; one
`report.html`; no screenshots for the two non-browser scenarios; at least three
valid PNG files and exactly one image request for the `EVIDENCED` scenario; and
that `exitCodeFor` returns 2 for the `UNSUPPORTED` result when `unsupported` is
listed in `output.fail-on`.

> [!NOTE]
> These tests create their working folders in the system temporary directory
> and delete them afterwards, so no `run.json` remains to open. To keep a
> report, use A3 for the `EVIDENCED` scenario. No script in the repository
> keeps the `SKIPPED` or `UNSUPPORTED` run folders.

### A5. Static design fixtures (do not use as evidence)

[`packages/ce/src/evidence/report/fixtures/`](../packages/ce/src/evidence/report/fixtures/)
holds `evidenced`, `skipped`, `unsupported` and `error` folders with a
`run.json` and a `report.html`. They are authored to test how the report
renders. They are **not** outputs of real runs, and the two that were read
differ from real output in several ways, for example a declared Claim with a
probability, a `claim.is_behavior` question recorded for a command-line Claim,
a `skipped` record whose per-Claim probabilities disagree with its question
list, an executed `done` step, and screenshots in a `screenshots/` folder. Do
not present them as demonstrations.

## Path B: live verification

> [!WARNING]
> Path B calls a hosted classifier and consumes API credits. Run it yourself.
> The outcome of a live run is **not deterministic**, and no live output is
> reproduced in this guide.

### Environment

- Node.js 22.12 or newer, npm and Git.
- Chromium for Playwright: `npx playwright install chromium`.
- An OpenRouter API key for the default `openrouter` provider.
- Linux, macOS or WSL2 is the safest choice. Native Windows is unverified.

### Steps

1. Install dependencies and the browser (see A3).
2. Start the demo app in a separate terminal:

   ```sh
   npm run dev --workspace @ce/demo-app
   ```

   **Expected:** Vite serves the app at `http://localhost:5173`
   (the [README](../README.md#development) uses the same command).

3. Provide the key through the environment, or in an untracked `.env` file in
   the folder where you run `ce`. Never commit it. Use your own value:

   ```sh
   # macOS, Linux or WSL2
   export OPENROUTER_API_KEY="<your OpenRouter key>"
   ```

   ```powershell
   # Windows PowerShell
   $env:OPENROUTER_API_KEY = "<your OpenRouter key>"
   ```

4. Create a `ce.yml` in the repository root that attaches to the running app.
   The keys are taken from the [`ce.yml` template](../packages/ce/src/init/template.ts)
   and the [configuration schema](../schemas/ce.schema.json):

   ```yaml
   version: 0
   target:
     url: http://localhost:5173
     ready:
       path: /
       timeout: 60s
   ```

   Use `url` without `start` because the app already runs. With `start`, CE
   refuses a URL that is already being served.

5. Run CE with an explicit Claim and a base ref that exists in your clone:

   ```sh
   npx ce run --base HEAD~1 --claim "the theme dropdown is fully visible inside the settings modal"
   ```

   The accepted flags are `--config`, `--base` and `--claim`
   ([`run/command.ts`](../packages/ce/src/run/command.ts)). Without `--base`,
   CE compares against `origin/main`. CE reads the Change from Git, so the
   result depends on what that diff contains. A declared Claim is never sent to
   the classifier, but the Assessment still decides whether Evidence is
   required.

### Expected output structure

**Expected (from [`evidence/summary.ts`](../packages/ce/src/evidence/summary.ts)
and [`evidence/bundle.ts`](../packages/ce/src/evidence/bundle.ts)):**

```text
Outcome: <SKIPPED | EVIDENCED | UNSUPPORTED | ERROR>
Claim: <first Claim text, or "no claim was identified">
Why: <one-line rationale for the Outcome>
Report: <path to report.html>
```

The run folder is `.ce/runs/run-<ISO timestamp>/`. It contains `run.json` and
`report.html`. When a browser run happened it also holds `step-<n>.png` and
`step-<n>-final.png`. With the real gateway it holds `jev-calls.jsonl`. It
holds `target.log` only in `start` mode.

Exit codes with the default configuration: 0 for `SKIPPED`, `EVIDENCED` and
`UNSUPPORTED`; 1 for `ERROR`. Exit code 2 (`UNSUPPORTED`) and 3 (`EVIDENCED`
with `not_reached`) apply only when `output.fail-on` lists `unsupported` or
`evidenced-not-reached`.

### Reading the evidence

| Field in `run.json` | Meaning |
| --- | --- |
| `outcome`, `outcomeReason` | The Outcome and the rule that produced it |
| `assessment` | Whether Evidence was required, by whom it was decided (`classifier` or `policy`), the dominant surface, the per-Claim probabilities and the settings used |
| `steps` | Per step: URL, title, action, whether it ran, screenshot, the probabilities and the alternatives considered |
| `finalImage` | The final screenshot, the optional box, and the `stateReached` and `stateReachedDom` signals |
| `runtime.stopReason`, `runtime.finalPage` | Why the loop stopped and which page the final screenshot shows |
| `finalState` | `reached` or `not_reached` for an `EVIDENCED` run |
| `artifacts`, `timings` | Files in the folder, and stage durations |
| `jevModels` | Model identifiers the classifier returned |

`EVIDENCED` with `finalState: reached` means the classifier judged the final
state to match the Claim. It is a signal for a human reviewer, not a proof
([SPEC §5.6](../SPEC.md)).

### Troubleshooting

| Symptom | Likely cause and action |
| --- | --- |
| `Outcome: ERROR` and a message that names `OPENROUTER_API_KEY`, exit code 1 | The key is missing or empty. Set it in the environment or in `.env`. A minimal bundle is still written |
| `Target URL:` and `Last status:` lines on stderr | The app is not reachable at `target.url`. Start it and check the port |
| Playwright reports a missing browser | Run `npx playwright install chromium` |
| `npx ce` downloads a package | Bare `npx ce` resolves an unrelated npm package. Install `continuous-evidence` first, or use `npx continuous-evidence <command>` |
| `Cannot read .env: <code>` | `.env` exists but is unreadable or is a directory |
| Git provider reports `base-unresolved` or `merge-base-missing` | The checkout lacks history. See [CI requirements](../README.md#ci-requirements) |
| Port 5173 is busy | Another Vite server (the demo app or the site) is running. Stop it or choose another port |
| A `node` process remains after a run that used `target.start` on native Windows | Unverified. CE stops the Subject through POSIX process groups. Stop the process manually and prefer attach mode or WSL2 |

### GitHub Action

The Action runs the same pipeline on pull requests and posts one comment. Its
reference documentation is the [README](../README.md#github-action). This
repository runs it on its own pull requests through
[`ce.yml`](../.github/workflows/ce.yml). Forks get a notice instead, because
GitHub withholds secrets from them.

## Demo video

The submission video runs 67 seconds. It tells one story: a pull request
declares a Claim, the tests pass, and CE finds that nobody can reach the Pay
button.

| Time | Beat | Source of what is shown |
| --- | --- | --- |
| 0:00 to 0:19 | Hook: tests green, build green, and the Pay button is gone | Screen recording of the staged app |
| 0:19 to 0:27 | Pull request #7 declares one Claim under `## Claims`; CE reads it as a declared Claim; `checks_adequate` is 0.04, so Evidence is required | Values from the live run |
| 0:27 to 0:43 | CE opens a browser; the classifier picks "Book the full exorcism" (0.46), then "Haunting history" (0.48); the Pay button is in the page (0.05) but not on the screen | Values from the live run; the browser footage is a replay of the same four steps |
| 0:43 to 0:53 | 4 steps, 9.8 seconds, the screenshots and the `EVIDENCED` report | The live run's report and screenshots, in [`docs/demo-video/`](./demo-video/) |
| 0:53 to 1:01 | End card: install commands and the repository | |
| 1:01 to 1:07 | Built with Kiro: the SPEC review hook | `.kiro/hooks/spec-review.json` |

**What the video shows and what it does not.**

- The run is live: `ce run` with the Jev classifier through OpenRouter, on
  2026-12-01, with the Claim read from a pull request description through
  `GITHUB_EVENT_PATH`.
- CE runs headless and records screenshots, not video. The browser footage
  replays the four steps CE took, at the same viewport, and is labeled as a
  replay on screen.
- The Subject is a staged booking app (Ghostbook) made for the video. It is
  not in this repository. The run's Evidence bundle is: `run.json`, the
  offline report, the screenshots and the pull request event are in
  [`docs/demo-video/`](./demo-video/), so every number in the table above can
  be checked.
- In that run the loop worked on the pull request title, not the declared
  Claim, because the title scored higher on `runtime_observable`
  ([ADR 0005](./decisions/0005-claim-selection-score.md)). The video does not
  say that CE tested the declared Claim.
- CE does not decide that the Pay button is missing. It keeps the screenshot,
  and a person reads it.

## Evidence to capture separately

The [README](../README.md#project-evidence) embeds one screenshot: the comment
that CE posted on pull request #99. These still need a person to capture them:

- The sample report first screen and its Assessment table.
- The step timeline, showing the alternatives and probabilities.
- The final screenshot with the box highlight.
- The terminal summary of a real `ce run` (four lines).
- A `SKIPPED` and an `UNSUPPORTED` report from the A4 scenarios, if a
  maintainer chooses to keep their run folders.
- The Actions page showing a green CI run.

## Verified versus expected, at a glance

| Item | Status |
| --- | --- |
| Public demo app loads and states it is the verification target | Verified, 2026-12-01 |
| Public sample report loads, shows `EVIDENCED`, the numbers in A2 and the recorded-answers banner | Verified, 2026-12-01 |
| npm `latest` is 0.1.1 | Verified, 2026-12-01 |
| A3 regeneration commands | Mirrors CI. Not executed |
| A4 end-to-end tests and their expected results | Expected from the test files. Not executed |
| A1 behavior of the language dropdown | Expected from the CSS. Not executed |
| Path B output, exit codes and run folder layout | A live run was made on 2026-12-01 against the staged app in the [demo video](#demo-video). Its bundle is in [`docs/demo-video/`](./demo-video/). Exit codes not checked |
| Behavior on native Windows | Unverified |
