# Implementation Plan: Vercel AI Gateway Jev Provider

## Overview

The plan has two phases, split by a human gate. Language: TypeScript (the design and the repository use it).

- **Phase 1, Spike** (tasks 1 to 7). Build `spike/jev-vercel/`, run it against the live Vercel AI Gateway, write `docs/journal/v0.0/spike-jev-vercel.md`, and record a Go or No-Go decision. No file under `packages/`, `action/`, `action.yml`, `schemas/`, or `README.md` changes in this phase.
- **Gate A (task 4)**: the user supplies `AI_GATEWAY_API_KEY`. Nothing runs against the live gateway before it.
- **Gate B (task 6)**: the Go or No-Go decision is recorded. No Phase 2 task starts before a recorded Go.
- **No-Go branch (task 7)**: close issue rfxlamia/ce#90 with the findings and make no code change. Phase 2 tasks are skipped.
- **Phase 2, Implementation** (tasks 8 to 17). Runs only after a recorded Go. Widens existing per-provider maps by one `vercel` entry. Does not touch `outcome/resolve.ts`, `jev/catalog.ts`, or the default provider.

## Tasks

### Phase 1: Spike

- [x] 1. Build the spike harness foundation
  - [x] 1.1 Scaffold `spike/jev-vercel/`
    - Create `package.json`, `tsconfig.json`, and `README.md` (env var name, how to run, what is never written to disk), mirroring `spike/jev-openrouter/`.
    - Git-ignore `spike/jev-vercel/samples/` and `spike/jev-vercel/.env`.
    - Reuse the screenshot fixture from `spike/jev-openrouter/fixtures` as `fixtures/demo-app-screenshot.png`.
    - Change nothing under `packages/`.
    - _Requirements: 1.1, 2.5_

  - [x] 1.2 Implement `lib/env.ts`
    - `loadEnv()` reads `AI_GATEWAY_API_KEY` once from the process environment (and `.env` without overriding set variables).
    - When the variable is unset or empty, log that `AI_GATEWAY_API_KEY` is not set, print no value, send no request, and `exit(1)`.
    - Return only `{ gatewayKeyPresent: true }` plus the key as a call argument for the clients.
    - _Requirements: 1.1, 1.2_

  - [x] 1.3 Implement `lib/sanitize.ts`
    - `SECRET_ENV_VARS = ['AI_GATEWAY_API_KEY']`.
    - `sanitize()` for HTTP error bodies and `assertNoSecret(serialized, env)`, which throws an error naming `AI_GATEWAY_API_KEY` and never the value.
    - Never serialize request headers.
    - _Requirements: 2.5, 2.6_

  - [x] 1.4 Write unit tests for `lib/env.ts` and `lib/sanitize.ts`
    - Missing and empty key: exits before any request and names the variable only.
    - `assertNoSecret` throws when a sample contains the (fake) key and passes otherwise; the error text has no key value.
    - Use a fake key value only.
    - _Requirements: 1.2, 2.5, 2.6_

  - [x] 1.5 Implement `lib/client.ts` and `lib/raw.ts`
    - `buildClient()` creates the `@typesafe-ai/sdk` client with `apiKey` from `AI_GATEWAY_API_KEY`, the candidate `baseURL` (`https://ai-gateway.vercel.sh/typesafe`), `retry: { maxRetries: 0 }`, `logLevel: 'off'`.
    - Allow the `baseURL` form (with or without `/typesafe`) to be passed in so the spike can compare both.
    - `sendRaw()` sends the JSON transport request with `Authorization: Bearer` and `assets[].data_base64`. It returns the parsed body or the raw error text and never the headers.
    - Record the request URL actually sent by each client.
    - _Requirements: 1.1, 1.5, 2.1, 2.5_

- [x] 2. Implement the spike checks
  - [x] 2.1 Implement `checks/models.ts`
    - `GET /typesafe/v1/models`. Record the status, whether a Jev model is present, the listed ids, and whether any id has a date suffix.
    - Record a failed request as an error entry without aborting the harness.
    - _Requirements: 1.3, 1.9_

  - [x] 2.2 Implement `checks/primitives.ts`
    - Send one `choice`, one `noul`, and one `score` through the SDK transport.
    - Record outcome, latency in ms, whether the answer matches `@typesafe-ai/sdk` types, and the returned model id (Returned_Model_Id candidate).
    - Compare the observed request URL against `<baseURL>/v1/systemone` and record which `baseURL` form the SDK accepts.
    - Classify each observed failure body as `{message, error_type}` or `{error: {message, type}}`.
    - _Requirements: 1.4, 1.5, 1.6, 1.8, 1.9_

  - [x] 2.3 Implement `checks/latency.ts`
    - Run at least 30 sequential `next_action`-shaped text requests. Compute p50 and p95 with the method of `docs/journal/v0.0/spike-jev-openrouter.md` section 3.
    - Record failures and place the OpenRouter p95 next to the Vercel p95.
    - _Requirements: 1.7, 1.8_

  - [x] 2.4 Implement `checks/mixed-state.ts`
    - Send one image `noul` and one image `box` through the JSON transport with `data_base64`.
    - Send one image request through the SDK multipart upload. Record HTTP status and sanitized error text if rejected.
    - Record observed image size limits and compare with `JEV_IMAGE_MAX_SIDE` in `packages/ce/src/jev/limits.ts`.
    - Record whether the `box` result is usable for the report Box highlight.
    - Mark anything not shown as `not determined` or `not tested`.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 1.8, 1.9_

- [x] 3. Wire the spike orchestrator
  - [x] 3.1 Implement `run.ts` and the findings draft writer
    - Call `loadEnv()` first, then the checks in order (models, primitives, latency, mixed-state).
    - Run `assertNoSecret` before every sample `writeFile` and let a failure stop the run non-zero.
    - Write sanitized samples to `samples/<timestamp>/`.
    - Write a draft `docs/journal/v0.0/spike-jev-vercel.md` with the sections run information, primitive compatibility, image requests, latency, error shapes, conclusion. Leave the conclusion for the maintainer, and fill every unshown statement with `not determined` or `not tested`.
    - _Requirements: 1.1, 1.2, 1.9, 2.5, 2.6, 3.1_

- [x] 4. Gate A: user supplies `AI_GATEWAY_API_KEY`
  - STOP. Ask the user to export `AI_GATEWAY_API_KEY` in their own shell or in the git-ignored repo-root `.env`, then confirm.
  - Do not read, print, or commit the key value. Do not run any live request until the user confirms.
  - If the user cannot supply a key, stop here and leave the issue open. Do not start Phase 2.
  - _Requirements: 1.1, 1.2_

- [x] 5. Run the spike and record findings
  - [x] 5.1 Run the harness with the user's key
    - Run `spike/jev-vercel/run.ts`. Review `samples/` for completeness and confirm no sample contains the key.
    - Re-run only a failed check if needed. Do not retry blindly.
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.1, 2.2, 2.3, 2.4_

  - [x] 5.2 Complete `docs/journal/v0.0/spike-jev-vercel.md`
    - Fill all six sections from the samples.
    - Record the Pinned_Model (`typesafe-ai/jev` or a versioned id) with the reason.
    - State which transport the Vercel provider uses for image requests and the evidence.
    - Put the Go_Decision or No_Go_Decision as the first line of the conclusion.
    - If any required capability is `not determined`, list the open items and do not state a Go.
    - Under a No-Go, list the observed reasons so a later issue can reopen the question.
    - _Requirements: 1.9, 3.1, 3.2, 3.3, 3.4, 3.7, 3.9_

  - [x] 5.3 Add an ADR if the results change the hybrid gateway decision
    - Only when the findings change the transport split (for example the SDK multipart works, or the `baseURL` form differs).
    - Add an ADR under `docs/decisions/` that supersedes or amends `.kiro/steering/jev-gateway-decision.md`.
    - Skip this task and note "no change" in the findings if nothing changes.
    - _Requirements: 3.5_

- [~] 6. Gate B: record the Go or No-Go decision
  - STOP. Show the user the conclusion of `docs/journal/v0.0/spike-jev-vercel.md` and ask for the decision.
  - The decision must be recorded in the findings file and in a comment on rfxlamia/ce#90 before any further task.
  - **Go**: re-triage the implementation work for the Vercel provider (issue rfxlamia/ce#90, labels per `docs/agents/triage-labels.md`), then continue with task 8.
  - **No-Go**: go to task 7. Skip tasks 8 to 17.
  - **Undecided** (open items): stay in Phase 1. Tasks 8 to 17 must not start until a Go is recorded.
  - _Requirements: 3.3, 3.6, 3.8, 3.9_

- [ ] 7. No-Go branch: close the issue with no code change
  - Runs only when task 6 records a No-Go. Otherwise skip.
  - [~] 7.1 Verify the findings list the observed reasons
    - Confirm `docs/journal/v0.0/spike-jev-vercel.md` lists the reasons and the open items, so a later issue can reopen the question.
    - _Requirements: 3.7_

  - [~] 7.2 Close rfxlamia/ce#90
    - Run `gh issue close 90 --repo rfxlamia/ce --comment "<summary>"` with a comment that links `docs/journal/v0.0/spike-jev-vercel.md`.
    - Ask the user to confirm before closing, since closing is not easily undone.
    - _Requirements: 3.6_

  - [~] 7.3 Verify no code change reached the repository
    - Run `git diff --stat` against the base branch and confirm no change under `packages/`, `action/`, `action.yml`, `schemas/`, or `README.md`.
    - Only `spike/jev-vercel/` and the findings document (and an ADR if task 5.3 added one) may change.
    - _Requirements: 3.6_

### Phase 2: Implementation (only after a recorded Go)

- [ ] 8. Provider selection and credentials
  - [~] 8.1 Accept `vercel` in the config schema and loader
    - `packages/ce/src/config/schema.ts`: `jev.provider` enum becomes `openrouter | typesafe | vercel`.
    - `packages/ce/src/config/load.ts`: widen the `credentials.provider` type. `CE_JEV_PROVIDER=vercel` resolves with the existing precedence.
    - An unknown value in `CE_JEV_PROVIDER` or `jev.provider` returns a validation error that lists the three accepted values.
    - Leave the default in `config/defaults.ts` as `openrouter`.
    - _Requirements: 4.1, 4.5, 4.6, 4.7, 12.4_

  - [~] 8.2 Add `vercel` to the credential check
    - `packages/ce/src/config/credentials.ts`: `KEY_NAME.vercel = 'AI_GATEWAY_API_KEY'`.
    - Unset, empty, or whitespace-only key returns the existing error shape naming `AI_GATEWAY_API_KEY` and the provider source, with no key value.
    - Do not require `OPENROUTER_API_KEY` or `TYPESAFE_API_KEY` for `vercel`.
    - _Requirements: 4.2, 4.3, 4.4_

  - [~] 8.3 Write unit tests for credentials and provider selection
    - Credentials: key present, missing, empty, whitespace only, and error text with no key value. Do not read the real environment; pass an env object.
    - `CE_JEV_PROVIDER=vercel` selects `vercel`. An unknown value fails validation listing all three values. The default stays `openrouter`.
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 9.1, 9.2, 9.7_

- [ ] 9. Redaction of the Gateway_Key
  - [~] 9.1 Redact `AI_GATEWAY_API_KEY` in config
    - `packages/ce/src/config/redact.ts`: `CREDENTIAL_ENV_BY_PROVIDER.vercel = 'AI_GATEWAY_API_KEY'`. The redacted `credentials` field records provider and variable name only.
    - `packages/ce/src/config/secrets.ts`: add `AI_GATEWAY_API_KEY` to `ALWAYS_SECRET` so it is redacted everywhere the other provider keys are (logs, `run.json`, `jev-calls.jsonl`, report, PR comment, `target.log`).
    - _Requirements: 5.1, 5.2, 5.3_

  - [~] 9.2 Strip the key from the Subject environment
    - `packages/ce/src/runtime/target.ts`: add `AI_GATEWAY_API_KEY` to `CE_SECRET_NAMES` so it is removed from the environment passed to the Subject.
    - _Requirements: 5.4_

  - [~] 9.3 Confirm the artifact writers reject the Gateway_Key
    - Find the check the `run.json` and `jev-calls.jsonl` writers use to reject serialized text containing a provider key, and confirm it derives from the secret list updated in 9.1.
    - If a writer keeps its own list, add `AI_GATEWAY_API_KEY` to it.
    - _Requirements: 5.6_

  - [~] 9.4 Write property test for redaction
    - **Property 1: Redaction is idempotent and removes the Gateway_Key**
    - fast-check, at least 100 runs, keys of 8 or more characters, extending the existing redaction property file in `packages/ce/src/config/properties/`.
    - **Validates: Requirements 5.5**

  - [~] 9.5 Write unit tests for redaction cases
    - `AI_GATEWAY_API_KEY` value absent from the redacted config, `run.json`, `jev-calls.jsonl`, and the target environment.
    - The writer rejects an artifact that contains the key. Redacted config `credentials` has no key value.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.6, 9.3_

- [ ] 10. Jev gateway for the Vercel provider
  - [~] 10.1 Add `vercel` to the gateway lookup maps
    - `packages/ce/src/jev/gateway.ts`: add `vercel` to `PINNED_MODELS` (the id chosen in the findings), `BASE_URLS` (the confirmed form, with `/typesafe` placed so both transports build the same `<base>/v1/systemone` URL), `KEY_NAMES`, and the provider unions in `HybridJevGatewayOptions` and `CreateJevGatewayOptions`.
    - Keep `openrouter` and `typesafe` entries unchanged. No single `jev.model` default applies to all providers; resolve the model from the provider.
    - _Requirements: 6.1, 6.2, 6.4, 6.5, 7.1, 12.3_

  - [~] 10.2 Accept `vercel` in the call log schema
    - `packages/ce/src/jev/log.ts`: `CallLogEntrySchema.provider` enum gains `vercel`.
    - _Requirements: 7.6_

  - [~] 10.3 Transport routing, errors, and returned model
    - Text requests use the SDK transport. Image requests use the transport the findings select (JSON transport with `data_base64` unless the findings show multipart works).
    - At most one image request per run (final screenshot); the loop stays text-only.
    - An image failure raises `JevImageError`; the run resolves from text signals and the report omits the Box highlight.
    - Map both error shapes (`{message, error_type}` and `{error: {message, type}}`) to the existing categories: authentication failure, rate limit, insufficient credits, unknown model. Reuse `classifyError`; add no provider parameter unless the findings require it.
    - Store the model id the gateway returns as Returned_Model_Id in `run.json` and the matching `jev-calls.jsonl` entry. A model set through `ce.yml`, environment, or CLI flag overrides the pinned model.
    - Do not inject a custom `fetch` into the SDK. Keep all `fetch` and SDK imports inside `packages/ce/src/jev/`.
    - _Requirements: 6.3, 6.6, 7.2, 7.3, 7.4, 7.5, 7.7, 7.8, 7.9_

  - [~] 10.4 Validate `jev.model` for Vercel when the findings require it
    - Only if the findings show the gateway rejects a model id form that OpenRouter accepts: add a Vercel validation branch in `createJevGateway` that returns an error naming `jev.model` and its source.
    - Otherwise add no branch and note "not required" in the task result.
    - _Requirements: 6.7_

  - [~] 10.5 Write gateway tests with the fake gateway and injected `fetch`
    - Text goes through the SDK transport; an image goes through the selected transport; each transport builds the same request URL; the pinned model is requested; a configured model overrides it; Returned_Model_Id is recorded.
    - Image failure raises `JevImageError` and the run still resolves from text signals.
    - One case for each error shape and each error category. `AI_GATEWAY_API_KEY` is never read from the real environment.
    - Existing `openrouter` and `typesafe` cases still pass unchanged.
    - _Requirements: 6.2, 6.3, 6.4, 6.6, 7.2, 7.3, 7.5, 7.7, 9.1, 9.4, 9.5, 9.6, 12.3_

  - [~] 10.6 Write property test for provider map consistency
    - **Property 2: Provider lookup tables share one key set**
    - `PINNED_MODELS`, `BASE_URLS`, and `KEY_NAMES` have the same keys. A plain assertion over `fc.constantFrom('openrouter', 'typesafe', 'vercel')` is acceptable.
    - **Validates: Requirements 4.1, 4.4, 6.1, 6.4, 7.1**

- [~] 11. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Shared test arbitraries
  - [~] 12.1 Add `vercel` and `AI_GATEWAY_API_KEY` to shared arbitraries
    - Extend the shared `jev.provider` and `credentials` fast-check arbitraries (`*.arbitraries.ts`) so existing property tests cover `vercel`.
    - _Requirements: 9.8_

- [ ] 13. Generated schemas
  - [~] 13.1 Regenerate schemas
    - Run `npm run generate:config-schema -w continuous-evidence`. Confirm `schemas/ce.schema.json` lists `vercel` in the `jev.provider` enum.
    - Run `npm run generate:run-schema -w continuous-evidence` because the call log and `credentials` types changed.
    - Never hand-edit. Confirm the schema staleness tests pass and `packages/ce/src/jev/catalog.snapshot.json` is unchanged.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_

- [ ] 14. `ce init` guidance
  - [~] 14.1 Update `packages/ce/src/init/next-steps.ts`
    - Mention the `vercel` provider and `AI_GATEWAY_API_KEY` as an alternative. Keep OpenRouter as the default guidance.
    - When `jev.provider` or `CE_JEV_PROVIDER` selects `vercel`, report whether `AI_GATEWAY_API_KEY` is set, without printing the value.
    - _Requirements: 10.3, 10.4_

  - [~] 14.2 Write unit tests for next-steps
    - Vercel selected with key set and unset; output never contains the key value; OpenRouter remains the primary snippet.
    - _Requirements: 10.3, 10.4_

- [ ] 15. GitHub Action
  - [~] 15.1 Update `action.yml` and the Action source
    - `action.yml`: the `jev-provider` input description lists `openrouter`, `typesafe`, and `vercel`. Do not add an `AI_GATEWAY_API_KEY` input or a default.
    - The Action receives the key through the step `env` block from `${{ secrets.AI_GATEWAY_API_KEY }}`.
    - Pass the key value through the existing `mask` call (`core.setSecret`) used for the other provider keys. A missing key reports the same missing-credential failure, naming `AI_GATEWAY_API_KEY`.
    - _Requirements: 11.1, 11.2, 11.4, 11.5_

  - [~] 15.2 Write Action tests
    - `jev-provider: vercel` masks the key value. A missing key reports the same failure shape as the other providers and names `AI_GATEWAY_API_KEY`.
    - _Requirements: 11.4, 11.5_

  - [~] 15.3 Rebuild the Action bundle
    - Run `npm run build:action` after the source changes and commit `action/dist/`.
    - _Requirements: 11.6_

- [ ] 16. Documentation and steering
  - [~] 16.1 Update `README.md`
    - List `vercel` among accepted `jev.provider` values and name `AI_GATEWAY_API_KEY` as its credential variable.
    - State that the key is a repository secret referenced only through `${{ secrets.* }}`.
    - Add a workflow example variant with `AI_GATEWAY_API_KEY` from `secrets` and `jev-provider: vercel`.
    - _Requirements: 10.1, 10.2, 11.3_

  - [~] 16.2 Update `.env.example`
    - Add an empty `AI_GATEWAY_API_KEY=` line.
    - _Requirements: 10.5, 12.6_

  - [~] 16.3 Update steering
    - `.kiro/steering/tech.md` and `.kiro/steering/jev-gateway-decision.md`: mention the Vercel provider, `AI_GATEWAY_API_KEY`, and the Pinned_Model. If task 5.3 added an ADR, link it.
    - _Requirements: 10.6, 12.6_

- [ ] 17. Final verification
  - [~] 17.1 Verify behavior left unchanged
    - Run `npm run typecheck` and `npm test` from the repository root.
    - Confirm `outcome/resolve.ts` and `jev/catalog.ts` are unchanged, the default provider is still `openrouter`, `openrouter` and `typesafe` behavior is unchanged, and `jev/architecture.test.ts` passes.
    - Confirm the code does not use `POST /v1/evaluate` or `providerOptions.gateway.models`, and that no API key value appears in any committed file (steering, hooks, MCP config, samples, documents).
    - _Requirements: 7.8, 8.5, 9.9, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_

  - [~] 17.2 Final checkpoint - Ensure all tests pass
    - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Do not skip them for the secret-leak guard (1.4) unless the user agrees.
- Tasks 4 and 6 are human gates. Do not continue past them without the user's answer.
- Phase 2 (tasks 8 to 17) and the No-Go branch (task 7) are mutually exclusive. Which one runs depends on the decision recorded in task 6.
- Phase 2 tasks write only under `packages/`, `action/`, `action.yml`, `schemas/`, `README.md`, `.env.example`, and `.kiro/steering/`.
- Properties 1 and 2 are the only property tests. All other criteria use unit or example tests.
- Tests use the fake gateway or an injected `fetch`. They never read `AI_GATEWAY_API_KEY` from the real environment.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "1.5"] },
    { "id": 3, "tasks": ["2.1", "2.2", "2.3", "2.4"] },
    { "id": 4, "tasks": ["3.1"] },
    { "id": 5, "tasks": ["4"] },
    { "id": 6, "tasks": ["5.1"] },
    { "id": 7, "tasks": ["5.2"] },
    { "id": 8, "tasks": ["5.3"] },
    { "id": 9, "tasks": ["6"] },
    { "id": 10, "tasks": ["7.1", "8.1", "8.2", "9.1", "9.2", "10.2"] },
    { "id": 11, "tasks": ["7.2", "8.3", "9.3", "9.4", "9.5", "10.1"] },
    { "id": 12, "tasks": ["7.3", "10.3"] },
    { "id": 13, "tasks": ["10.4"] },
    { "id": 14, "tasks": ["10.5", "10.6"] },
    { "id": 15, "tasks": ["11"] },
    { "id": 16, "tasks": ["12.1", "13.1", "14.1", "15.1", "16.2", "16.3"] },
    { "id": 17, "tasks": ["14.2", "15.2", "15.3", "16.1"] },
    { "id": 18, "tasks": ["17.1"] },
    { "id": 19, "tasks": ["17.2"] }
  ]
}
```
