# Continuous Evidence: Hackathon Overview

Runtime evidence for the changes your tests don't cover.

[Back to the README](../README.md) · [Demo guide](./DEMO.md) · [Architecture](./ARCHITECTURE.md) · [Technical assessment](./TECHNICAL_ASSESSMENT.md)

Last verified: 2026-12-01 (repository, npm registry, public GitHub and Pages pages).

> [!TIP]
> **TL;DR.** CE decides whether a Change needs runtime proof, then drives a
> real browser to produce Evidence only when it does. It is published on npm
> (0.1.1) and as a GitHub Action (`@v0`). The public sample report is a
> **recorded replay**, and selectivity on real pull requests is **not yet
> demonstrated**. See [Current limitations](#current-limitations).

| If you have... | Read |
| --- | --- |
| 1 minute | [The 60-second introduction](#the-60-second-introduction) |
| 5 minutes | [Verified innovation](#verified-innovation) and [Differentiation matrix](#differentiation-matrix) |
| 15 minutes | [Demo guide](./DEMO.md), then [Architecture](./ARCHITECTURE.md) |
| Time to check claims | [Reviewer checklist](#reviewer-checklist) and the [Technical assessment](./TECHNICAL_ASSESSMENT.md) |

## Contents

1. [Submission context and limits](#submission-context-and-limits)
2. [Executive summary](#executive-summary)
3. [The 60-second introduction](#the-60-second-introduction)
4. [Problem and opportunity](#problem-and-opportunity)
5. [Proposed solution and target users](#proposed-solution-and-target-users)
6. [Verified innovation](#verified-innovation)
7. [Technical differentiation](#technical-differentiation)
8. [Differentiation matrix](#differentiation-matrix)
9. [Working features](#working-features)
10. [Demonstration evidence](#demonstration-evidence)
11. [Engineering excellence](#engineering-excellence)
12. [Expected practical impact](#expected-practical-impact)
13. [Current limitations](#current-limitations)
14. [Future development roadmap](#future-development-roadmap)
15. [How Kiro and other tools contributed](#how-kiro-and-other-tools-contributed)
16. [Frequently asked judge questions](#frequently-asked-judge-questions)
17. [Reviewer checklist](#reviewer-checklist)

## Submission context and limits

> [!IMPORTANT]
> **Official judging criteria are not in this repository and could not be
> verified.** The structure of this document follows a *proposed* framework:
> problem relevance, innovation, technical quality, functionality and
> demonstration, practical impact, and documentation. Re-align it with the
> official criteria when they are available.

What the public repository says about the submission:

- The public roadmap issue [#50](https://github.com/rfxlamia/ce/issues/50)
  lists a Devpost deadline of Friday 4 December 2026, 14:00 PT, and refers to
  "Kiroween".
- The issue [#16](https://github.com/rfxlamia/ce/issues/16) ("[M5] Submission
  package") is listed in #50 as: README with a "Known limitations" section, a
  video under three minutes, a Kiro write-up, a blog post and the Devpost
  entry. The video, the blog post and the Devpost entry live outside this
  repository. The body of #16 could not be read when this document was
  written.
- This documentation was written under the M4 feature freeze
  ([ADR 0011](./decisions/0011-feature-freeze-m4.md)), which allows
  documentation changes.

## Executive summary

A Change can pass its build and tests and still leave its runtime behavior
unproven. Continuous Evidence (CE) addresses that gap selectively. It reads
what already describes a Change (diff, pull request text, commit messages,
test results), assesses whether existing Checks provide enough evidence, and,
when they do not and a capability exists, drives a real browser to collect
inspectable Evidence: screenshots, a step timeline and a self-contained report.

A hosted classifier (Jev) answers bounded questions with probabilities. It
never writes text. Deterministic code combines the probabilities and resolves
exactly one Outcome: `SKIPPED`, `EVIDENCED`, `UNSUPPORTED` or `ERROR`.

CE v0.1.1 is published on npm, runs as a GitHub Action, and has a public demo
and sample report. It supports one runtime surface (`browser_ui`). Whether its
Assessment is selective enough on real pull requests is **not yet
demonstrated**; the historical measurements in this repository point the
other way and are summarized below.

## The 60-second introduction

1. **Problem.** Passing Checks do not show that a changed feature works when
   the app runs.
2. **What CE does.** It decides whether more proof is needed. If so, it opens
   the app in Chromium, tries the behavior, and saves what it saw.
3. **What you can open right now.** The
   [sample report](https://rfxlamia.github.io/ce/sample-report/) and the
   [demo app](https://rfxlamia.github.io/ce/demo/).
4. **What makes it different.** The classifier chooses among options built
   from observed facts, and plain code decides the Outcome. The result is a
   structured, inspectable record, not a verdict.
5. **Honest caveat.** The sample report is a replay of recorded answers, and
   selectivity on real pull requests is still being measured.

## Problem and opportunity

[SPEC §1.2](../SPEC.md) defines the problem: a Change can pass builds, tests
and checks, yet its behavior when executed may remain unproven. Manual
verification of every Change is inefficient, and an AI agent on every Change
adds cost, latency and complexity.

The worked example in [SPEC §3.4](../SPEC.md) is a pull request titled "Fix
dropdown clipping inside modal". Build and unit tests pass, but they do not
show the rendered result, so the Assessment concludes that runtime Evidence is
required. [`examples/demo-app`](../examples/demo-app) reproduces the scenario:
its Settings modal has a theme dropdown that stays inside the modal and a
language dropdown that is clipped by design.

Non-goals for v0 (from [SPEC §1.3 to 1.4](../SPEC.md) and
[`product.md`](../.kiro/steering/product.md)): compliance-grade evidence,
non-browser capabilities, a keyless classifier, and any promise that every
Change is correct.

> [!NOTE]
> The example illustrates the gap. This repository contains no measurement of
> how often the gap occurs in real projects.

## Proposed solution and target users

**Solution.** A pipeline invoked on demand (CLI, CI, GitHub Action) with four
responsibilities from [SPEC §4.2](../SPEC.md): Context Resolver, Assessment
Engine, Capability Runtime and Evidence Output. CE complements existing
verification and does not replace builds, tests or deployments
([SPEC §4.4](../SPEC.md)).

**Target users** ([SPEC §1.3](../SPEC.md)): software developers and
engineering teams, including individual developers, open-source maintainers
and code reviewers. QA engineers may consume the Evidence. Auditors and
compliance teams are potential future consumers, not a v0 target.

## Verified innovation

| Claim | Evidence in the repository | Caveat |
| --- | --- | --- |
| Selective verification is a design objective. `SKIPPED` is a valid, first-class result. | [SPEC §3.4, §6.3, §7.1](../SPEC.md); [`outcome/resolve.ts`](../packages/ce/src/outcome/resolve.ts) rule 3 | Selectivity on real pull requests is not demonstrated (see [Expected practical impact](#expected-practical-impact)) |
| The classifier chooses; deterministic code decides the Outcome. | `resolveOutcome` is the only place that returns an Outcome. [`outcome/architecture.test.ts`](../packages/ce/src/outcome/architecture.test.ts) fails if another file assigns, returns or casts an Outcome literal | The probabilities that feed the decision come from an external classifier |
| `SKIPPED` and `UNSUPPORTED` stay distinct. | [SPEC §7.1](../SPEC.md); [`outcome/resolve.test.ts`](../packages/ce/src/outcome/resolve.test.ts); the two end-to-end scenarios in [`run/`](../packages/ce/src/run/) | None |
| Evidence is inspectable. | `run.json` with `SCHEMA_VERSION` 3 and a published [JSON Schema](../schemas/run.schema.json); offline `report.html`; screenshots; a call log with hashes and probabilities, not state text ([`jev/log.ts`](../packages/ce/src/jev/log.ts)) | Screenshots are not text-redacted |
| Context over ceremony. | Claims come from the Change text, `--claim`, or a `Claims` section ([ADR 0002](./decisions/0002-declared-claims-section.md)); existing Checks come from JUnit XML and test-file patches | The Check input is limited (see [Current limitations](#current-limitations)) |
| Runtime actions are bounded. | Options come only from observed elements; the executor refuses unobserved refs, hidden or disabled elements, locators that do not match exactly one element, and navigations off the target origin, including redirects ([`runtime/execute.ts`](../packages/ce/src/runtime/execute.ts)); default budget 12 steps and 90 seconds | Bounds limit what CE can do, which also limits what it can verify |
| The pipeline does not throw. | [`run/pipeline.ts`](../packages/ce/src/run/pipeline.ts) wraps every stage failure in a `StageError`, resolves once, and writes a minimal bundle on failure; property tests cover this | Applies to `run()`; it does not cover a failing machine or an unwritable disk |
| Engineering method is documented. | 11 [ADRs](./decisions/), pre-registered evaluation records in [`docs/journal/v0.0/`](./journal/v0.0/) with stated limits | The records are small samples with one model |

## Technical differentiation

**What CE contributes independently of Jev**

- Context resolution from Git, the GitHub event, CLI arguments and JUnit
  results, with redaction and a token budget ([`context/`](../packages/ce/src/context/)).
- Claim candidate extraction without generating text ([`context/candidates.ts`](../packages/ce/src/context/candidates.ts)).
- The deterministic combination of probabilities into `needed`, `uncertain`
  and `required`, and the dominant-surface rule ([`assessment/combine.ts`](../packages/ce/src/assessment/combine.ts)).
- The bounded Observe, Decide, Execute loop and its guards ([`runtime/`](../packages/ce/src/runtime/)).
- Outcome resolution and exit-code policy ([`outcome/`](../packages/ce/src/outcome/)).
- The Evidence bundle, the offline report, the terminal summary and the pull
  request comment ([`evidence/`](../packages/ce/src/evidence/)).
- The GitHub Action: cache, artifact upload, comment upsert, optional
  screenshot publishing to an orphan branch ([`action/src/`](../action/src/)).
- Architecture tests that keep these responsibilities apart.

**What CE depends on Jev for**

- Whether a candidate sentence is a behavior Claim (`claim.is_behavior`).
- Whether a Claim is observable at runtime, whether existing Checks are
  adequate, and which surface it affects (`assess.*`).
- Which option moves the page toward the Claim (`runtime.next_action`), and
  whether the observed or screenshotted state matches the Claim
  (`runtime.state_reached_dom`, `runtime.state_reached`, `runtime.locate_subject`).

All question text lives in [`jev/catalog.ts`](../packages/ce/src/jev/catalog.ts)
and is versioned and snapshot-checked. A gateway interface and a fake gateway
keep the tests independent of the vendor, and the hybrid transport has a
documented exit plan ([`jev/gateway.ts`](../packages/ce/src/jev/gateway.ts)).
The dependency on one classifier vendor remains a risk
([assessment finding M5](./TECHNICAL_ASSESSMENT.md)).

## Differentiation matrix

> [!NOTE]
> The columns describe **categories** in general terms ("typically").
> Individual tools differ, and some offer capabilities this table does not
> list. The table makes no benchmark, cost or superiority claim. The last
> column was filled from this repository.

| Dimension | Automated tests (unit, integration) | Full E2E verification | Visual regression testing | General-purpose AI browser agents | Continuous Evidence |
| --- | --- | --- | --- | --- | --- |
| Purpose | Check that code behaves as the assertions written in advance say | Exercise complete user flows on a running system | Detect unintended visual differences against approved baselines | Pursue a goal given in natural language by operating a browser | Produce inspectable runtime Evidence for a Change when existing Checks look insufficient |
| Trigger | Typically every build or commit | Typically per build or on a schedule | Typically per build or pull request | Typically on demand per task | On demand per Change (CLI, CI, Action) |
| Decision mechanism | Assertions in code | Scripted steps and assertions | Comparison with a stored baseline | Typically model-chosen actions toward the goal | Classifier probabilities for bounded questions, combined by deterministic thresholds; the Outcome comes from code |
| Runtime evidence produced | Pass or fail results and logs | Pass or fail, plus traces or screenshots depending on tooling | Image differences | Varies by product | Screenshots, a step timeline with the alternatives and probabilities considered, final-image signals, `run.json`, `report.html` |
| Action boundaries | Not applicable or fixed in test code | Defined by the script | Defined by the capture setup | Depends on the harness, from broad to constrained | Options built from observed elements, same-origin only, step and time budget, fixtures by key, one image request per run |
| Inspectability of the result | Test report | Test report and artifacts | Diff images | Varies by product | Structured record with a schema, an offline report, probabilities shown as signals and not as a verdict |
| Integration with existing tests | They are the existing tests | Complements them | Complements them | Independent | Reads JUnit results and test-file patches in the diff; does not re-run them |
| Scenario-specific configuration | Test code per scenario | A script per scenario | Baselines and capture setup per view | A prompt per task | No per-scenario script: Claims come from the Change; the target and thresholds live in `ce.yml` |

**Where they complement each other.** Automated tests and E2E suites remain
the first line of verification ([SPEC §6.2](../SPEC.md)). CE consumes their
results to avoid duplicating them, and it is meant to cover the gap they leave
for a particular Change. Visual regression can stay in CI next to CE. A
general-purpose browser agent could in principle supply a different
capability, but CE v0 does not use one: its runtime is a bounded loop with a
fixed capability catalog.

## Working features

| Feature | Status | Where to inspect |
| --- | --- | --- |
| `ce run`, `ce init`, `ce eval`, programmatic `run()` | Implemented | [`cli.ts`](../packages/ce/src/cli.ts), [`index.ts`](../packages/ce/src/index.ts) |
| `ce.yml` configuration with env and flag overrides, validated against a JSON Schema | Implemented | [`config/`](../packages/ce/src/config/), [`schemas/ce.schema.json`](../schemas/ce.schema.json) |
| Context from Git, GitHub event, CLI claims and JUnit XML, with redaction | Implemented | [`context/`](../packages/ce/src/context/) |
| Assessment (Claims, three questions per subject, deterministic combination) | Implemented | [`assessment/`](../packages/ce/src/assessment/) |
| Chromium capability for `browser_ui` (bounded loop, final full-page screenshot, one image request) | Implemented | [`runtime/`](../packages/ce/src/runtime/) |
| Evidence bundle: `run.json`, `report.html`, screenshots, call log, `target.log` in start mode | Implemented | [`evidence/`](../packages/ce/src/evidence/) |
| GitHub Action: PR comment, artifact, outputs, fork handling | Implemented | [`action/src/index.ts`](../action/src/index.ts), [README](../README.md#github-action) |
| Opt-in screenshot publishing to the `ce-evidence` branch | Implemented, opt-in | [README](../README.md#publishing-screenshots-publish-branch). Rendering in private repositories is unverified |
| Public site, demo app and sample report | Deployed | [`pages.yml`](../.github/workflows/pages.yml) |
| Direct `typesafe` classifier provider | Experimental, unverified | [Issue #25](https://github.com/rfxlamia/ce/issues/25) |
| Runtime surfaces other than `browser_ui` | Planned | Outcome is `UNSUPPORTED` when Evidence is required |
| Sign-in before the loop starts | Planned, open issue | [#65](https://github.com/rfxlamia/ce/issues/65) |

## Demonstration evidence

- [Sample report](https://rfxlamia.github.io/ce/sample-report/) and
  [demo app](https://rfxlamia.github.io/ce/demo/) are public and were
  reachable on 2026-12-01.
- The sample report shows `EVIDENCED` for the Claim "the theme dropdown is
  fully visible inside the settings modal": three steps (click "Open
  settings", click "Choose theme", then `done` without an action), stop reason
  `reached`, a final-image signal of 0.93, and the raw `run.json`.
- **Recorded versus live.** The browser run is real. The Assessment answers
  come from a scripted stub (`stub-model`), the step decisions replay
  recordings of earlier classifier answers (model id
  `typesafe/jev-1.14-20261014`), and the final-image answers are fixed test
  values. The page carries a banner that says it is not a live Jev run.
  Sources: [`scenarios.testsupport.ts`](../packages/ce/src/run/scenarios.testsupport.ts),
  [`runtime-dropdown-modal.recordings.json`](../packages/ce/src/jev/fixtures/runtime-dropdown-modal.recordings.json),
  [`generate-sample-report.ts`](../packages/ce/src/sample-report/generate-sample-report.ts).
- The [demo guide](./DEMO.md) explains how to read the report and how to
  reproduce it without an API key.
- Live runs on this repository's own pull requests are produced by
  [`ce.yml`](../.github/workflows/ce.yml). No specific pull request comment is
  linked here because none could be verified when this document was written.

## Engineering excellence

Verified in the source and the CI configuration:

- Five architecture tests enforce module boundaries: the single Outcome
  decider, SDK and `fetch` confined to `jev/`, question text only in the
  catalog, Playwright not reachable from the package entry, and no Jev or SDK
  access from the Action ([`outcome/`](../packages/ce/src/outcome/architecture.test.ts),
  [`jev/`](../packages/ce/src/jev/architecture.test.ts),
  [`assessment/`](../packages/ce/src/assessment/architecture.test.ts),
  [`runtime/layering.test.ts`](../packages/ce/src/runtime/layering.test.ts),
  [`action/architecture.test.ts`](../action/architecture.test.ts)).
- Property tests (fast-check) cover the Outcome resolver, the combination
  rule, the pipeline invariants and the bundle writer.
- Generated files have staleness tests: the question catalog snapshot, both
  JSON Schemas and the version constant.
- The call log schema is closed (`strictObject`), `StageError` messages never
  repeat the cause message, and the Jev base URLs are fixed per provider.
- The Git runner for screenshot publishing uses `execFile` without a shell and
  a fixed environment; it pushes only to the orphan branch `ce-evidence`.
- CI pins third-party actions by commit SHA, uses `persist-credentials: false`,
  and publishes to npm through OIDC trusted publishing with a provenance
  attestation.
- A tarball smoke test runs in CI and in the release workflow.

No test counts or coverage figures are given because none were measured: the
repository has no coverage tooling.

## Expected practical impact

### Historical measurements

All records are in [`docs/journal/v0.0/`](./journal/v0.0/). Each is a small
sample with one model and says so. None of them changed a default threshold.

| Measurement | Source and date | Caveat |
| --- | --- | --- |
| `assessment.required` agreement with labels: 41.2% (run 1) and 70.6% (run 2) on 17 fixtures; in run 2 the three samples decided by the uncertainty policy all disagreed (0 of 3) | [`eval-agreement.md`](./journal/v0.0/eval-agreement.md), 2026-11-26, model `typesafe/jev-1.14-20261014` | The record states it is not a general accuracy claim |
| Documentation, CI and lockfile pull requests ended `SKIPPED` 10 of 10 times | [`eval-calibration-precision.md`](./journal/v0.0/eval-calibration-precision.md), 2026-11-26, 30 pull requests from one repository, one repeat, cleaned input | Most of these changed release workflows |
| Pull requests that change application source ended `SKIPPED` 1 of 20 times, and 90 of 93 Claims were flagged (96.8%) | Same record | The record refuses to read this as "CE does not discriminate", because "no reported regression" is not "no evidence needed" |
| About 85% of all Claims were flagged on 21 pull requests that later needed a regression fix, and every completed fixture ended `EVIDENCED` | [`eval-calibration-troupe.md`](./journal/v0.0/eval-calibration-troupe.md), three repeats | Its own conclusion: recall looked fine and precision was unmeasured |
| 468 billed classifier requests for the 30-pull-request precision run, under a stated ceiling of 900 requests (about USD 0.22 as written in the record) | Precision record, 2026-11-26 | Not an end-to-end CI cost or latency measurement |

These records pre-date the work tracked in issues #38 (the uncertainty band,
[ADR 0006](./decisions/0006-flip-capable-uncertainty-band.md)) and #39 (the
Check input). Re-measurement is **pending**. This document does not claim that
either change improved precision.

### Expected benefits (hypotheses)

- Reviewers could see inspectable runtime proof for a Change instead of
  inferring it from passing tests.
- Teams could avoid repeating verification that existing Checks already
  provide, **if** the Assessment becomes selective enough on real changes.
- A structured record per run could make runtime behavior reviewable after the
  fact.

No time savings, cost savings or adoption figures are claimed.

## Current limitations

The README lists them under
[Known limitations](../README.md#known-limitations). In short: one runtime
surface; a required external classifier with no keyless mode; selectivity not
yet demonstrated; a limited Check input; `EVIDENCED` is not proof; Linux-only
CI; no sign-in flows; a recorded public sample. Findings, severity and status
are in the [technical assessment](./TECHNICAL_ASSESSMENT.md).

## Future development roadmap

> [!NOTE]
> This is a **proposal**, not a commitment. No dates are promised.

| Item | Source |
| --- | --- |
| Re-measure selectivity after #38 and #39, then decide whether to enrich the `checksAdequate` input (needs a freeze exception because it changes classifier input) | [Technical assessment](./TECHNICAL_ASSESSMENT.md), [ADR 0011](./decisions/0011-feature-freeze-m4.md) |
| Verify the direct `typesafe` provider | [#25](https://github.com/rfxlamia/ce/issues/25) |
| Structured JSON state experiment | [#32](https://github.com/rfxlamia/ce/issues/32) |
| Sign-in before the loop starts (`target.auth`) | [#65](https://github.com/rfxlamia/ce/issues/65) |
| Additional classifier providers | [#90](https://github.com/rfxlamia/ce/issues/90), [#95](https://github.com/rfxlamia/ce/issues/95) |
| Final-image and claim-filter follow-ups | [#81](https://github.com/rfxlamia/ce/issues/81), [#91](https://github.com/rfxlamia/ce/issues/91) |
| Security hardening and test-quality items | [Technical assessment](./TECHNICAL_ASSESSMENT.md) |

## How Kiro and other tools contributed

This section separates what the repository proves from what it cannot.

**Kiro artifacts that exist in the repository** (verified by listing):

- [`.kiro/specs/`](../.kiro/specs/) holds 17 feature specification folders.
  The folders spot-checked (`outcome-resolver`, `observe-decide-execute-loop`,
  `kiro-foundation`) contain `requirements.md`, `design.md`, `tasks.md`,
  `tasks.meta.json` and `.config.kiro`.
- [`.kiro/steering/`](../.kiro/steering/) holds five files: `product.md`,
  `tech.md`, `structure.md`, `jev-gateway-decision.md` and `workflow.md`.
- [`.kiro/hooks/`](../.kiro/hooks/) holds two hooks:
  `quality-on-save.json` (typecheck, then the test suite, when a file under
  `packages/` is saved) and `spec-review.json` (a SPEC conformance review at
  the end of an agent turn).
- [`.kiro/settings/mcp.json`](../.kiro/settings/mcp.json) configures Playwright
  MCP for inspecting the demo app. [`.kiro/skills/`](../.kiro/skills/) holds
  copies of workflow skills.
- Several ADRs record where later code diverged from a Kiro spec (for example
  [ADR 0005](./decisions/0005-claim-selection-score.md)), which shows that the
  specs were used as a baseline and then corrected.

**Other tools that the repository shows**

- Claude Code: [`CLAUDE.md`](../CLAUDE.md), `.claude/settings.json` and
  `.claude/hooks/`, remote branches such as `chore/claude-code-setup`, the
  milestone descriptions ("Generated by Claude Code"), and commit trailers on
  public pull requests such as
  [#63](https://github.com/rfxlamia/ce/pull/63).
- Pocket planning artifacts in [`docs/pocket/plans/`](./pocket/plans/).

**What cannot be claimed**

- The repository does not show which feature was built with which tool.
  Per-feature attribution requires the commit and pull request history.
- Kiro did not build CE exclusively, and this document does not claim it did.
- The `spec-review` hook is configured; this document does not claim that it
  ever flagged anything.
- The documentation enhancement sessions that produced this file are separate
  from the historical development of CE.

## Frequently asked judge questions

**Why a classifier and not a general agent?**
[SPEC §6.2](../SPEC.md) chooses bounded decisions and generic capabilities
over a generative agent that plans the whole verification, to reduce cost,
latency and complexity. The trade-off is acknowledged in
[SPEC §6.4](../SPEC.md): bounded decisions limit what CE can handle.

**What does `EVIDENCED` mean?**
Runtime Evidence was collected. The final state is `reached` or `not_reached`.
It is not proof that the Claim holds ([SPEC §5.6](../SPEC.md)). By default the
exit code is 0 for both.

**What if the classifier is unavailable?**
Text requests are retried a limited number of times for rate limits and
transient errors. After that the stage fails and the run resolves to `ERROR`
with a minimal bundle. A failed final-image request is recoverable: the
Outcome is resolved from the text signals and the report omits the highlight
box. A missing API key resolves to `ERROR` and names the variable.

**How are secrets protected?**
Secret values from the environment are redacted from context and from the
bundle, the call log has no field for state text or image bytes, the Subject
process does not receive the two CE key variables, and the Action strips its
own token variables from the CLI environment. Known gaps (other secret names,
screenshots) are listed in the [technical assessment](./TECHNICAL_ASSESSMENT.md).

**How does CE limit flakiness?**
The loop has a step and time budget, stops on a repeated no-progress action
([ADR 0010](./decisions/0010-no-progress-stop.md)), and the final state comes
from one defined rule ([ADR 0009](./decisions/0009-final-image-signal-wins.md)).
Run-to-run variation is not eliminated: the precision record notes that single
fixtures flipped between repeats in the earlier troupe set.

**What does a run cost, and how long does it take?**
Only the historical request count above is available. End-to-end cost and
latency in CI were not measured. The default runtime budget is 90 seconds for
the loop, and assessment requests currently run one after another.

**Can it test logged-in flows?**
Not yet ([#65](https://github.com/rfxlamia/ce/issues/65)).

**What happens for a backend-only Change?**
If Evidence is required and the dominant surface is not `browser_ui`, the
Outcome is `UNSUPPORTED`. That is a v0 limitation, not a statement that such a
Change needs no Evidence ([SPEC §5.5](../SPEC.md)).

**Does CE replace tests?**
No. It reads their results and covers the gap they leave for a Change.

**Is the public sample report a live run?**
No. See [Demonstration evidence](#demonstration-evidence).

**How can I try it in five minutes?**
Path A in the [demo guide](./DEMO.md) needs no API key.

**What is not proven yet?**
Selectivity on real pull requests, behavior on native Windows, direct
`typesafe` provider support, image rendering in private repositories, and any
end-to-end cost or latency figure.

## Reviewer checklist

Open these in order:

1. [README](../README.md): hero, problem, how it works, known limitations.
2. [Sample report](https://rfxlamia.github.io/ce/sample-report/) and the
   [demo app](https://rfxlamia.github.io/ce/demo/).
3. [Demo guide](./DEMO.md): the no-key path and the `SKIPPED` and
   `UNSUPPORTED` scenarios.
4. [`outcome/resolve.ts`](../packages/ce/src/outcome/resolve.ts) and its
   [architecture test](../packages/ce/src/outcome/architecture.test.ts).
5. [`assessment/combine.ts`](../packages/ce/src/assessment/combine.ts).
6. [Architecture](./ARCHITECTURE.md) and the
   [technical assessment](./TECHNICAL_ASSESSMENT.md).
7. [Evaluation records](./journal/v0.0/) for the measurements and their
   limits.
