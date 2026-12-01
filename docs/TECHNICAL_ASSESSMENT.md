# Continuous Evidence: Technical Assessment

[Back to the README](../README.md) · [Architecture](./ARCHITECTURE.md) · [Hackathon overview](./HACKATHON.md) · [Demo guide](./DEMO.md)

Observation date: 2026-12-01. This is a candid, public summary of a read-only
review of the repository and of an independent review of the project's
documentation. It lists weaknesses next to strengths on purpose.

> [!IMPORTANT]
> **Nothing in this document is marked "Resolved".** The only changes made so
> far are documentation changes, and they are pending merge and review. No
> finding below has been fixed in code, tests or workflows.

| Severity | Findings | Status |
| --- | --- | --- |
| High | 2 (H1, H2) | Open |
| Medium | 13 (M1 to M13) | Open, or documentation added and pending merge |
| Low | 13 (L1 to L13) | Open, or documentation added and pending merge |

## Contents

1. [Executive summary](#executive-summary)
2. [Scope and method](#scope-and-method)
3. [Severity and status vocabulary](#severity-and-status-vocabulary)
4. [Engineering strengths](#engineering-strengths)
5. [Findings](#findings)
6. [Potential risks and unverified items](#potential-risks-and-unverified-items)
7. [Findings addressed by documentation so far](#findings-addressed-by-documentation-so-far)
8. [Judge-review summary](#judge-review-summary)
9. [Prioritized engineering roadmap](#prioritized-engineering-roadmap)
10. [Verification requirements](#verification-requirements)
11. [Disclosure note](#disclosure-note)

## Executive summary

CE is engineered with unusual discipline for a project of its age: a single
Outcome decider enforced by tests, a pipeline that never throws, strict
secret-handling choices and a documented decision trail. The main weaknesses are
not in code hygiene. They are:

1. **The decision about when to collect Evidence is not yet shown to be
   selective** on pull requests that change application source (finding H1).
2. **Documentation and configuration guidance for privileged workflow events is
   too permissive** (finding H2).
3. **Several gaps around redaction scope, latency, portability and test
   measurement** (the Medium findings).

All findings below are open.

## Scope and method

- Read-only review of the repository on 2026-12-01, plus public sources (the
  npm registry, GitHub pages and API). No tests, builds, installs or live runs
  were executed for this review.
- Evidence is cited by file path. Line numbers are given only where they were
  observed.
- **Not read**, so not assessed: `runtime/observe.ts`, `runtime/capture.ts`,
  `context/providers/git.ts`, `context/redact.ts`, `evidence/build.ts`,
  `evidence/comment.ts`, `evidence/report/render.ts`, `action/src/artifact.ts`,
  `action/src/github.ts`, `action/src/upsert.ts`, `jev/transport-sdk.ts`,
  `config/merge.ts`, `apps/site/src/*`.
- Calibration numbers come from the project's own records in
  [`docs/journal/v0.0/`](./journal/v0.0/). They are small samples with one
  model. They were not re-run.
- Security findings are described at a conceptual level. Exploit steps,
  credentials and infrastructure details are intentionally left out.

## Severity and status vocabulary

| Severity | Meaning |
| --- | --- |
| High | Threatens a stated goal of the project, or security, in a configuration that the project's own documentation suggests |
| Medium | A real risk with partial mitigation, or a conditional impact |
| Low | Technical debt or a small gap that is cheap to fix |

| Status | Meaning |
| --- | --- |
| Open | Confirmed and not addressed |
| Re-measurement pending | The evidence pre-dates later changes and has not been re-run |
| Documentation added, pending merge | A documentation change describes the risk. Behavior is unchanged |
| Unverified | Could not be confirmed with the available access |

## Engineering strengths

These are worth preserving. Each is verifiable in the source.

- **One Outcome decider.** [`outcome/resolve.ts`](../packages/ce/src/outcome/resolve.ts)
  is the only place that returns an Outcome, and
  [`outcome/architecture.test.ts`](../packages/ce/src/outcome/architecture.test.ts)
  fails if any other file assigns, returns or casts an Outcome literal.
- **`run()` does not throw.** Stage failures become a `StageError`, resolve
  once, and write a bundle. `StageError` messages name the stage and the cause
  class only.
- **Closed call-log schema.** [`jev/log.ts`](../packages/ce/src/jev/log.ts) has
  no field for state text, image bytes or credentials.
- **Bounded browser actions.** Observed references only, same-origin
  enforcement including redirects, fixture values never placed in prompts
  ([`runtime/execute.ts`](../packages/ce/src/runtime/execute.ts)).
- **Constrained Git writes.** The publisher uses `execFile` without a shell, a
  fixed environment, credentials only in environment variables, and pushes only
  to an orphan branch ([`action/src/publish/`](../action/src/publish/)).
- **Fixed provider endpoints.** Provider base URLs are constants, so a
  configuration value cannot redirect the API key to another host.
- **Supply chain choices.** Workflows pin actions by commit SHA, use
  `persist-credentials: false` and OIDC trusted publishing; the SDK version is
  pinned exactly; the published package carries a provenance attestation.
- **Method.** Pre-registered evaluations with hashes and stated limits, 11
  ADRs, and generated files protected by staleness tests.

## Findings

Columns: **ID**, **Severity**, **Finding**, **Evidence**, **Impact**,
**Mitigation**, **Status**. "Confirmed" means verified in the source or in a
measured record.

### High

| ID | Finding | Evidence | Impact | Recommended mitigation | Status |
| --- | --- | --- | --- | --- | --- |
| H1 | Selectivity of the Assessment is not demonstrated on pull requests that change application source (Confirmed, measured on 2026-11-26) | [`eval-calibration-precision.md`](./journal/v0.0/eval-calibration-precision.md): documentation, CI and lockfile pull requests ended `SKIPPED` 10 of 10 times, application-source pull requests 1 of 20, and 90 of 93 Claims were flagged. [`eval-calibration-troupe.md`](./journal/v0.0/eval-calibration-troupe.md): about 85% of Claims flagged and every completed fixture `EVIDENCED`. [`eval-agreement.md`](./journal/v0.0/eval-agreement.md): `assessment.required` agreement of 41.2% and 70.6% on 17 fixtures. The README states the Check input is limited to JUnit names and test-file patches | Weakens the stated objective of not duplicating adequate verification. More cost and noise per pull request | Re-measure after the work tracked in #38 and #39. Then consider enriching the `checks_adequate` input, which changes classifier input and needs a freeze exception. Consider an advisory or shadow reporting mode | Re-measurement pending. The records pre-date #38 ([ADR 0006](./decisions/0006-flip-capable-uncertainty-band.md)) and #39. No claim is made that either improved precision |
| H2 | Guidance and behavior around the `pull_request_target` event. The exposure depends on the workflow a user writes, but the README suggests checking out the pull request head commit for that event. In that setup, `target.start`, a `ce.yml` or `.env` file from the checkout, and install or test scripts would execute pull request code with the privileges of the base repository (Confirmed behavior, conditional exposure) | [`runtime/target.ts`](../packages/ce/src/runtime/target.ts) starts the Subject through a shell. [`config/load.ts`](../packages/ce/src/config/load.ts) reads configuration from the working directory. [`cli.ts`](../packages/ce/src/cli.ts) loads `.env` from the working directory. The README "CI requirements" section describes the head checkout | A trust-boundary mistake in a user's workflow could expose secrets or a write-capable token to pull request code | Keep the README warning. Consider a runtime warning or refusal for this event. Harden the sample workflows | Documentation added, pending merge ([README warning](../README.md#ci-requirements)). Behavior unchanged. Sample workflows are mirrored by tests and were not changed |

### Medium

| ID | Finding | Evidence | Impact | Recommended mitigation | Status |
| --- | --- | --- | --- | --- | --- |
| M1 | Redaction scope for the Subject's environment and `target.log` is limited to the two CE key names (Confirmed in code, impact potential) | [`runtime/capability.ts`](../packages/ce/src/runtime/capability.ts) passes no secret list to the target options. [`runtime/target.ts`](../packages/ce/src/runtime/target.ts) removes and redacts only the two CE key names. `target.log` is in the run directory that the Action uploads | Other credential-like variables could reach the Subject and, if printed, `target.log` | Pass the collected secret values to the target options and consider an environment allowlist for the Subject | Open |
| M2 | Untrusted text can steer classifier decisions (Potential) | Change text, declared Claims and page text reach the classifier ([`jev/catalog.ts`](../packages/ce/src/jev/catalog.ts) builders, [`runtime/decide.ts`](../packages/ce/src/runtime/decide.ts)). Outcomes are combined by code and actions are bounded | Probabilities could be nudged, so `SKIPPED` or `reached` may be less reliable. CE is advisory by default | Document the threat model. Show Claim provenance in reports. Do not use an Outcome as a security control | Open |
| M3 | Redaction is value-based with name heuristics, and screenshots are not redacted (Confirmed) | [`config/secrets.ts`](../packages/ce/src/config/secrets.ts): names matching `api-key`, `secret`, `token` or `password`, values of at least 8 characters, not only digits. The README warns about screenshots | Secrets under other names, or shown on a page, can reach reports or published images | Document exactly what is and is not redacted. Extend the name patterns conservatively. Keep `publish: branch` off for sensitive Subjects | Open |
| M4 | Supply chain and governance gaps (Confirmed) | The `v0` tag is moved manually with `--force-with-lease` (`make move-major`). The README samples use version tags. There is no `SECURITY.md` and no dependency-update configuration. `action/dist/` is committed | A moved tag changes what consumers run. Large committed bundles are hard to review. No reporting channel for vulnerabilities | Add `SECURITY.md` with a maintainer-chosen contact. Enable dependency updates. Recommend SHA pinning to consumers. Check `action/dist` is current in CI | Open |
| M5 | Single classifier vendor, replay fixtures keyed by state hash, no live canary (Confirmed) | [`jev/gateway.ts`](../packages/ce/src/jev/gateway.ts) header (hybrid transport and exit plan). [`jev/fake.ts`](../packages/ce/src/jev/fake.ts) keys recordings by question id, version and state hash. The `typesafe` provider is unverified ([#25](https://github.com/rfxlamia/ce/issues/25)). The `~typesafe/...` floating model form is allowed on OpenRouter | Classifier drift or a state-text change is not caught by CI. A text change forces re-recording | Add a scheduled live canary. Document the re-recording procedure | Open |
| M6 | Complexity hot spots (Confirmed) | `runLoop` in [`runtime/loop.ts`](../packages/ce/src/runtime/loop.ts) starts at line 292 and is one function with many shared mutable variables. `openTarget` is at line 917 of [`runtime/target.ts`](../packages/ce/src/runtime/target.ts), so that file is over 930 lines. [`run/pipeline.ts`](../packages/ce/src/run/pipeline.ts) carries implicit state rules | Small changes risk breaking subtle invariants | Extract pure decision logic from the loop. Split `target.ts`. Add mutation testing first | Open |
| M7 | Assessment calls run sequentially (Confirmed) | [`assessment/claims.ts`](../packages/ce/src/assessment/claims.ts) and [`assessment/assess.ts`](../packages/ce/src/assessment/assess.ts) `await` each call in a loop, although the gateway has a concurrency gate (default 4). The candidate cap is 50 | Assessment latency grows with the number of Claims. No latency was measured | Run calls with bounded concurrency while keeping result and log order deterministic | Open |
| M8 | `runtime.timeout` does not bound the whole runtime stage (Confirmed) | [`runtime/capability.ts`](../packages/ce/src/runtime/capability.ts) uses the full budget for the first navigation before the loop clock starts. Target readiness (default 30 s) and stop grace (up to 10 s) are outside it | Total time can exceed the configured budget | Document the scope, or share one budget | Open |
| M9 | Windows and other platforms are untested (Confirmed gap, impact unverified) | CI is `ubuntu-latest` only. [`runtime/target.ts`](../packages/ce/src/runtime/target.ts) stops the Subject with POSIX process-group semantics. [`scripts/smoke-pack.mjs`](../scripts/smoke-pack.mjs) spawns `npm` without a shell. [`scripts/build-action.mjs`](../scripts/build-action.mjs) filters paths with `'/'`. The [`Makefile`](../Makefile) requires bash. There is no `.gitattributes` | Possible leftover processes, failing smoke test and differing `action/dist` output on native Windows | Add a minimal Windows CI job. Add `.gitattributes`. Document WSL2 | Open, Unverified on Windows |
| M10 | Test quality is not measured (Confirmed) | No coverage or mutation tooling and no linter were found in the package manifests, vitest configs, workflows or Makefile. [`action/workflow.test.ts`](../action/workflow.test.ts) covers `ce.yml` only. [`release.yml`](../.github/workflows/release.yml) does not depend on CI. [`ci.yml`](../.github/workflows/ci.yml) does not check that the committed bundle is unchanged after the build | The size of the suite does not show how well it protects behavior | Add a coverage report and mutation testing for `outcome/` and `combine.ts`. Add structural tests for the other workflows | Open |
| M11 | Outcome and exit-code semantics are easy to misread (Confirmed) | By default `UNSUPPORTED` and `EVIDENCED` with `not_reached` exit 0 ([`outcome/exit-code.ts`](../packages/ce/src/outcome/exit-code.ts)) | A green pipeline can hide that no Evidence was produced | Document the table. Consider emphasis for `not_reached` in the comment | Documentation added, pending merge ([README](../README.md#the-solution), [architecture](./ARCHITECTURE.md#deterministic-outcome-resolution)) |
| M12 | Heuristic Claim candidate extraction (Confirmed) | [`context/candidates.ts`](../packages/ce/src/context/candidates.ts) scans Markdown with regular expressions. The troupe record reports template lines and headings becoming Claims. [ADR 0001](./decisions/0001-comment-candidate-filters.md), [0002](./decisions/0002-declared-claims-section.md) and [0007](./decisions/0007-comment-join-and-weak-label.md) added rules | Extra classifier calls and extra flagged Claims | Grow the example corpus from real pull requests and track the non-behavior rate | Open |
| M13 | Documentation drift and missing governance documents (Confirmed) | The README status was out of date. The npm description still says "v0 implementation spike". The `v0.1.0` release notes say the package is not published. [`.kiro/steering/structure.md`](../.kiro/steering/structure.md) describes built components as planned. No `CONTRIBUTING.md` or `SECURITY.md` | Misleads new readers and reviewers | Update the items below | Documentation added, pending merge for the README and docs. The package description, release notes, steering files and repository settings remain open |

### Low

| ID | Finding | Evidence | Status |
| --- | --- | --- | --- |
| L1 | The CLI loads `.env` from the working directory, which in the Action is the workspace | [`cli.ts`](../packages/ce/src/cli.ts). Variables already set are kept | Open |
| L2 | `target.log` has no size limit on disk (memory is bounded to 256 KiB) | [`runtime/target.ts`](../packages/ce/src/runtime/target.ts) `createLogCapture` | Open |
| L3 | Linux system dependencies are installed on every Action run, even on a cache hit | [`action/src/index.ts`](../action/src/index.ts) | Open |
| L4 | Stale comments: the header of [`index.ts`](../packages/ce/src/index.ts) says the capability registry is empty by default. Other comments in `run/pipeline.ts`, `jev/gateway.ts` and `cli.ts` describe earlier states | The files named | Open |
| L5 | Hand-authored report fixtures differ from real output | [`evidence/report/fixtures/`](../packages/ce/src/evidence/report/fixtures/), see the [demo guide](./DEMO.md#a5-static-design-fixtures-do-not-use-as-evidence) | Open |
| L6 | Test helpers are copied across four architecture tests, and the integration glob is duplicated in two files | The architecture tests, [`vitest.config.ts`](../packages/ce/vitest.config.ts), [`test-layout.test.ts`](../packages/ce/src/test-layout.test.ts) | Open |
| L7 | The `action` workspace resolves `continuous-evidence` through three alias mechanisms and does not declare it as a dependency | [`action/tsconfig.json`](../action/tsconfig.json), [`action/vitest.config.ts`](../action/vitest.config.ts), [`scripts/build-action.mjs`](../scripts/build-action.mjs) | Open |
| L8 | Default values are repeated in the browser capability | [`runtime/capability.ts`](../packages/ce/src/runtime/capability.ts) and [`config/defaults.ts`](../packages/ce/src/config/defaults.ts) | Open |
| L9 | No documented compatibility policy for `run.json` schema versions | [`evidence/schema.ts`](../packages/ce/src/evidence/schema.ts) | Open |
| L10 | A Change with no Claim and no title, description or commit text resolves to `ERROR` (decision D8) | [`assessment/assess.ts`](../packages/ce/src/assessment/assess.ts) | Open |
| L11 | The `quality-on-save` hook runs the full test suite on every saved file under `packages/` | [`.kiro/hooks/quality-on-save.json`](../.kiro/hooks/quality-on-save.json) | Open |
| L12 | The specification has an unfinished section 2 and a duplicated list in section 3.6 | [`SPEC.md`](../SPEC.md) | Open (normative file, maintainer decision) |
| L13 | The publisher sets the global Git configuration variable to `/dev/null`, which is Linux semantics | [`action/src/publish/git-runner.ts`](../action/src/publish/git-runner.ts) | Unverified on other platforms |

## Potential risks and unverified items

These are inferences or items that could not be checked. They are kept apart
from the confirmed findings above.

| Item | Why it is only potential |
| --- | --- |
| Whether #38 and #39 changed selectivity | No measurement after those changes exists in the repository. The work shown in the history includes a branch named `docs/39-checks-adequate-limitation`, which suggests #39 resulted in documentation, but its final state was not verified |
| Private-repository rendering of published images | Recorded as deferred in [`private-repo-image-verification.md`](../.kiro/specs/inline-screenshot-in-pr/private-repo-image-verification.md) and in the README |
| Native Windows behavior | Not tested (see M9) |
| Behavior of modules listed under "Not read" | Not reviewed |
| Cost and latency of an end-to-end run in CI | Not measured. Only a request count from one evaluation record exists |
| Whether browser popups or new tabs can leave the guarded origin | Not reviewed. The loop observes one page. The event log has a `popup` kind |
| The content of the issue tracker items [#16](https://github.com/rfxlamia/ce/issues/16), #38 and #39 | Not read |

## Findings addressed by documentation so far

| Finding | What changed | Status |
| --- | --- | --- |
| H2 | A warning in the README "CI requirements" explains the trust boundary and safer patterns | Documentation added, pending merge. Behavior unchanged |
| M11 | The README and the architecture document tabulate Outcomes and exit codes | Documentation added, pending merge |
| M13 | README status, layout, evidence links, limitations and navigation updated. New architecture, demo, hackathon and assessment documents | Partly. The package description, release notes, steering, repository topics and governance files remain |
| H1 | The README and the hackathon overview state the historical numbers with their dates and caveats | Disclosure only. The finding remains open |

The sample workflows in the README still use version tags and default checkout
credentials. The first of them is mirrored by the landing page and verified by
tests, so it was left unchanged here.

## Judge-review summary

An internal, independent review of the documentation as it stood before this
change scored it using a **proposed** framework (the official criteria were not
available). It is one reviewer's opinion, not an official score.

| Category | Weight | Baseline score |
| --- | --- | --- |
| Problem statement and relevance | 15% | 7.0 |
| Innovation and differentiation | 20% | 6.5 |
| Technical excellence | 20% | 8.0 |
| Functionality and demonstration | 20% | 6.0 |
| Practical impact and scalability | 15% | 5.5 |
| Documentation and presentation | 10% | 4.5 |
| **Weighted total** | | **6.4 / 10** |

The review concluded that documentation alone could not carry the score much
further, because four of six categories depend on product evidence: a
comparison with alternatives, re-measured selectivity, a live demonstration,
and users. It estimated a documentation-complete outcome of roughly 7.7 and
judged 9 out of 10 unrealistic before the submission deadline. These
estimates are projections, not results.

## Prioritized engineering roadmap

> [!NOTE]
> Proposed, not committed. The last column refers to the M4 freeze in
> [ADR 0011](./decisions/0011-feature-freeze-m4.md).

| Priority | Action | Findings | Allowed under the freeze? |
| --- | --- | --- | --- |
| 1 | Harden documented guidance and the sample workflows; consider a runtime warning for privileged events | H2 | Documentation: yes. Sample change touches mirrored site text and tests, so it needs coordination. A runtime warning is a defect-style change: maintainer decision |
| 2 | Pass collected secrets to the target options; consider a Subject environment allowlist | M1 | Yes (defect fix) |
| 3 | Re-measure selectivity with `ce eval` and the precision set | H1 | Yes (measurement). Uses API credits |
| 4 | `SECURITY.md`, dependency-update configuration, bundle currency check in CI | M4, M10 | Yes (documentation and workflow tests) |
| 5 | Coverage report and mutation testing for the core modules | M10 | Yes (tests and tooling) |
| 6 | Bounded concurrency for assessment calls | M7 | Probably (no new option). Needs new tests |
| 7 | Windows CI job and `.gitattributes` | M9 | Yes |
| 8 | Enrich the `checks_adequate` input | H1 | **No.** Changes the catalog or classifier state. Needs a `freeze-exception` issue |
| 9 | Surface and provider additions | M5 | **No.** New capability or provider |
| 10 | Refactor `runLoop` and `target.ts` | M6 | Yes, but risky. Do it after coverage and mutation tooling |

## Verification requirements

| Check | How |
| --- | --- |
| Selectivity after #38 and #39 | Re-run the precision evaluation described in [`eval-calibration-precision.md`](./journal/v0.0/eval-calibration-precision.md) (needs an API key and credits) and compare with the 2026-11-26 numbers |
| Status of #16, #38, #39 | `gh issue view 16 38 39` |
| End-to-end time and cost | Measure in CI with the real classifier and record the request count |
| Windows behavior | Run the unit project and the demo path A3 on native Windows and WSL2 |
| README test constraints after any README change | Run `readme.test.ts` in `action/` and `snippets.test.tsx` in `apps/site/` |
| Redaction gaps (M1, M3) | Review `context/redact.ts` and `action/src/artifact.ts`, which were not read for this assessment |

## Disclosure note

Some findings describe a security-relevant configuration pattern. This
document keeps them at a conceptual level. A vulnerability-reporting channel
(`SECURITY.md`) does not exist yet, and a contact address must be chosen by a
maintainer. Until then, contact the repository owner privately through GitHub
(for example with private vulnerability reporting, if it is enabled) rather
than in a public issue. Whether that feature is enabled was not verified.
