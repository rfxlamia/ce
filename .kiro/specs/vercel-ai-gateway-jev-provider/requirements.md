# Requirements Document

## Introduction

GitHub issue rfxlamia/ce#90 asks that CE reach Jev through Vercel AI Gateway, selected by `jev.provider: vercel` and authenticated by `AI_GATEWAY_API_KEY`. Today `jev.provider` accepts only `openrouter` (`OPENROUTER_API_KEY`) and `typesafe` (`TYPESAFE_API_KEY`). Since v0 requires a Jev API key (`SPEC.md` non-goal: no keyless classifier), users whose only model access is Vercel AI Gateway cannot run CE.

The work has two phases, in this order:

1. **Phase 1, Spike** (Requirements 1 to 3). A human-run spike, modelled on spike #3 / PR #22 for OpenRouter (`docs/journal/v0.0/spike-jev-openrouter.md`), checks whether Vercel AI Gateway serves Jev for text-only requests (SDK transport) and image requests (JSON transport with `data_base64`). It records findings and ends in an explicit go or no-go decision.
2. **Phase 2, Implementation** (Requirements 4 to 12). Every requirement in this phase applies only after a recorded "go". If the decision is "no-go", Requirement 3 applies and no code changes are made.

Research done before the spike (Vercel changelog and docs for the TypeSafe-compatible API) is treated as a hypothesis, not as proof: base URL `https://ai-gateway.vercel.sh/typesafe`, endpoint `POST /typesafe/v1/systemone`, model id `typesafe-ai/jev`, bearer auth with `AI_GATEWAY_API_KEY`. The spike confirms or corrects each point.

Constraints from the repository that apply throughout: the hybrid gateway decision (`.kiro/steering/jev-gateway-decision.md`) keeps transport knowledge inside `jev/`; generated files are regenerated, never hand-edited; tests use `jev/fake.ts` and need no key; secrets live only in environment variables; the execution outcome is decided only in `outcome/resolve.ts` and is not changed by this feature.

Out of scope (from the issue): other gateways or providers (for example direct TypeSafe, issue #25), changing the default provider, a keyless or non-Jev classifier, the native Vercel `POST /v1/evaluate` API, and Vercel gateway model fallbacks (`providerOptions.gateway.models`).

## Glossary

- **CE**: Continuous Evidence, the tool in this repository (`SPEC.md`).
- **Vercel_Gateway**: Vercel AI Gateway, the hosted service at `https://ai-gateway.vercel.sh`.
- **Vercel_Provider**: the value `vercel` of the `jev.provider` setting, which routes Jev requests through the Vercel_Gateway.
- **Gateway_Key**: the value of the environment variable `AI_GATEWAY_API_KEY`.
- **Spike**: the time-boxed investigation of Requirements 1 and 2, run by a human maintainer against the live Vercel_Gateway.
- **Spike_Harness**: the scripts used to run the Spike. They live under `spike/` in the repository, like `spike/jev-openrouter/`.
- **Spike_Findings**: the document `docs/journal/v0.0/spike-jev-vercel.md` recording the Spike results.
- **Go_Decision**: the recorded Spike conclusion that the Vercel_Gateway serves Jev well enough to implement the Vercel_Provider.
- **No_Go_Decision**: the recorded Spike conclusion that the Vercel_Gateway does not serve Jev well enough.
- **Pinned_Model**: the model id CE requests for a provider when `jev.model` comes from the default source.
- **Returned_Model_Id**: the dated model id the API returns in a response, stored in `run.json`.
- **Jev_Gateway**: the `JevGateway` interface and its implementation `HybridJevGateway` in `packages/ce/src/jev/`.
- **SDK_Transport**: the transport in `jev/transport-sdk.ts` that uses `@typesafe-ai/sdk` for text-only requests.
- **JSON_Transport**: the transport in `jev/transport-json.ts` that sends raw JSON with images as `data_base64`.
- **Jev_Image_Error**: the recoverable error `JevImageError` raised when an image request fails.
- **Credential_Check**: `requireJevCredentials` in `packages/ce/src/config/credentials.ts`.
- **Redaction**: removal of secret values from all CE output, implemented in `packages/ce/src/config/redact.ts` and `packages/ce/src/config/secrets.ts`.
- **Config_Schema**: the zod schema in `packages/ce/src/config/schema.ts`.
- **Generated_Schemas**: `schemas/ce.schema.json` and `schemas/run.schema.json`, produced by the `generate:config-schema` and `generate:run-schema` scripts.
- **Config_Defaults**: `ConfigDefaults` in `packages/ce/src/config/defaults.ts`.
- **Fake_Gateway**: the fixture gateway in `packages/ce/src/jev/fake.ts` and the injected `fetch` used by tests.
- **Init_Command**: the `ce init` command; its next-steps text is built in `packages/ce/src/init/next-steps.ts`.
- **CE_Action**: the GitHub Action defined by `action.yml` and `action/`.
- **Run_Record**: the `run.json` file and the `jev-calls.jsonl` call log written by CE.

## Requirements

### Requirement 1: Spike on Vercel AI Gateway text-only requests

**User Story:** As a maintainer, I want the Spike to confirm that the Vercel_Gateway serves Jev for text-only requests through the SDK transport, so that the decision to add the Vercel_Provider rests on observed behavior.

#### Acceptance Criteria

1. THE Spike SHALL read the Gateway_Key only from the environment variable `AI_GATEWAY_API_KEY`.
2. WHEN the Spike starts and `AI_GATEWAY_API_KEY` is unset or empty, THE Spike_Harness SHALL exit before sending any request and SHALL name the missing variable without printing any value.
3. THE Spike SHALL list the models served by `GET /typesafe/v1/models` and record whether a Jev model is present, which model ids are listed, and whether any id carries a date suffix.
4. THE Spike SHALL send one `choice`, one `noul`, and one `score` request to `POST /typesafe/v1/systemone` through the SDK_Transport and record, for each, the outcome, the latency in milliseconds, and whether the answer matches the `@typesafe-ai/sdk` types.
5. THE Spike SHALL record which `baseURL` form the SDK accepts, with or without the `/typesafe` path segment, by comparing the request URLs actually sent with the JSON_Transport path `<baseURL>/v1/systemone`.
6. THE Spike SHALL record the model id that the API returns in each response as the Returned_Model_Id candidate.
7. THE Spike SHALL measure `next_action` latency over a sample of at least 30 requests and record the p95 value next to the p95 value measured for OpenRouter in `docs/journal/v0.0/spike-jev-openrouter.md`.
8. THE Spike SHALL record the error response shape for each failure it observes, distinguishing the TypeSafe shape `{message, error_type}` from the gateway shape `{error: {message, type}}`.
9. THE Spike SHALL mark every statement that a sample does not show as `not determined` or `not tested`.

### Requirement 2: Spike on Vercel AI Gateway image requests

**User Story:** As a maintainer, I want the Spike to determine which transport carries image requests through the Vercel_Gateway, so that the hybrid gateway routes images the way that works.

#### Acceptance Criteria

1. THE Spike SHALL send one image `noul` request and one image `box` request through the JSON_Transport with the image in `assets` as `data_base64`, and record the outcome of each.
2. THE Spike SHALL send one image request through the SDK_Transport multipart upload and record whether the Vercel_Gateway accepts it, including the HTTP status and the error message when it rejects the request.
3. THE Spike SHALL record the image size limits it observes, and compare them with the limits in `packages/ce/src/jev/limits.ts`.
4. THE Spike SHALL record whether the `box` question type returns a result usable by the report Box highlight.
5. THE Spike SHALL NOT write the Gateway_Key, or any request header containing it, to any sample, log, or document.
6. WHEN the Spike_Harness serializes a sample, THE Spike_Harness SHALL fail the run if the serialized text contains the current Gateway_Key value, and the error SHALL name the variable and not the value.

### Requirement 3: Spike findings, pinned model, and go or no-go decision

**User Story:** As a maintainer, I want the Spike results and the decision recorded in the repository, so that the Pinned_Model and the transport choice are traceable like the OpenRouter decision.

#### Acceptance Criteria

1. THE Spike SHALL write the Spike_Findings to `docs/journal/v0.0/spike-jev-vercel.md`, using the section layout of `docs/journal/v0.0/spike-jev-openrouter.md`: run information, primitive compatibility, image requests, latency, error shapes, and conclusion.
2. THE Spike_Findings SHALL record the Pinned_Model for the Vercel_Provider, chosen between `typesafe-ai/jev` and a versioned id, with the reason for the choice.
3. THE Spike_Findings SHALL state the Go_Decision or the No_Go_Decision as the first line of the conclusion section.
4. THE Spike_Findings SHALL state, for image requests, which transport the Vercel_Provider uses and the evidence for that choice.
5. WHERE the Spike results change the hybrid gateway decision, THE Spike SHALL add an ADR under `docs/decisions/` that supersedes or amends `.kiro/steering/jev-gateway-decision.md`.
6. IF the Spike records a No_Go_Decision, THEN the maintainer SHALL close issue rfxlamia/ce#90 with a comment that links the Spike_Findings, and THE repository SHALL receive no change to `packages/`, `action/`, `action.yml`, `schemas/`, or `README.md` for this feature.
7. IF the Spike records a No_Go_Decision, THEN THE Spike_Findings SHALL list the observed reasons, so that a later issue can reopen the question.
8. IF the Spike records a Go_Decision, THEN THE maintainer SHALL re-triage the implementation work for the Vercel_Provider, and Requirements 4 to 12 SHALL apply.
9. IF the Spike cannot reach a decision because a required capability is `not determined`, THEN THE Spike_Findings SHALL list the open items, and Requirements 4 to 12 SHALL NOT apply until a Go_Decision is recorded.

### Requirement 4: Provider selection and credential resolution (conditional on Go_Decision)

**User Story:** As a user with only a Vercel AI Gateway account, I want `jev.provider: vercel` to read `AI_GATEWAY_API_KEY`, so that I can run CE.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE Config_Schema SHALL accept `vercel` as a value of `jev.provider`, in addition to `openrouter` and `typesafe`.
2. WHERE a Go_Decision is recorded, WHEN `jev.provider` is `vercel` and `AI_GATEWAY_API_KEY` is set to a non-empty value, THE Credential_Check SHALL return success.
3. WHERE a Go_Decision is recorded, IF `jev.provider` is `vercel` and `AI_GATEWAY_API_KEY` is unset, empty, or whitespace only, THEN THE Credential_Check SHALL return the same error shape used for the other providers, naming `AI_GATEWAY_API_KEY` and the source of `jev.provider`, and SHALL NOT include any key value.
4. WHERE a Go_Decision is recorded, WHEN `jev.provider` is `vercel`, THE Credential_Check SHALL NOT require `OPENROUTER_API_KEY` or `TYPESAFE_API_KEY`.
5. WHERE a Go_Decision is recorded, WHEN the environment variable `CE_JEV_PROVIDER` is set to `vercel`, THE Config loader SHALL resolve `jev.provider` to `vercel` with the same precedence it applies to the other providers.
6. WHERE a Go_Decision is recorded, IF `CE_JEV_PROVIDER` or `jev.provider` holds a value outside `openrouter`, `typesafe`, and `vercel`, THEN THE Config loader SHALL return a validation error that lists the three accepted values.
7. WHERE a Go_Decision is recorded, THE Config_Defaults SHALL keep `openrouter` as the default value of `jev.provider`.

### Requirement 5: Redaction of the Gateway_Key (conditional on Go_Decision)

**User Story:** As a user, I want the Gateway_Key redacted like the other provider keys, so that it never appears in CE output.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE Redaction SHALL treat the value of `AI_GATEWAY_API_KEY` as a secret in every place it already treats the values of `OPENROUTER_API_KEY` and `TYPESAFE_API_KEY` as secrets.
2. WHERE a Go_Decision is recorded, WHEN `jev.provider` is `vercel`, THE Redacted_Config `credentials` field SHALL record provider `vercel` and the variable name `AI_GATEWAY_API_KEY`, and SHALL NOT record the key value.
3. WHERE a Go_Decision is recorded, WHEN a string contains the Gateway_Key value, THE Redaction SHALL replace each occurrence with `[REDACTED]` in the logs, `run.json`, `jev-calls.jsonl`, the report, the PR comment, and `target.log`.
4. WHERE a Go_Decision is recorded, WHEN CE starts the Subject, THE target runtime SHALL remove `AI_GATEWAY_API_KEY` from the environment passed to the Subject.
5. FOR ALL strings s and Gateway_Key values k of at least 8 characters, redacting s then redacting the result SHALL equal redacting s once (idempotence), and the result SHALL NOT contain k.
6. WHERE a Go_Decision is recorded, THE Run_Record writers SHALL reject any artifact whose serialized text contains the Gateway_Key value, using the same check they apply to the other provider keys.

### Requirement 6: Pinned model and Returned_Model_Id (conditional on Go_Decision)

**User Story:** As a maintainer, I want a pinned Jev model per provider, so that runs are comparable and `run.json` shows the exact model used.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE Jev_Gateway SHALL define a Pinned_Model for the Vercel_Provider equal to the id chosen in the Spike_Findings.
2. WHERE a Go_Decision is recorded, WHEN `jev.provider` is `vercel` and `jev.model` comes from the default source, THE Jev_Gateway SHALL request the Vercel_Provider Pinned_Model.
3. WHERE a Go_Decision is recorded, WHEN `jev.model` is set by `ce.yml`, an environment variable, or a CLI flag, THE Jev_Gateway SHALL request that value for the Vercel_Provider.
4. WHERE a Go_Decision is recorded, THE Jev_Gateway SHALL keep the Pinned_Model of `openrouter` and `typesafe` unchanged.
5. WHERE a Go_Decision is recorded, THE Config_Defaults SHALL NOT hold a single `jev.model` value that applies to all providers, and the per-provider model resolution SHALL select the model from the provider.
6. WHERE a Go_Decision is recorded, WHEN the Vercel_Gateway returns a model id in a response, THE Jev_Gateway SHALL store that Returned_Model_Id in `run.json` and in the matching `jev-calls.jsonl` entry.
7. WHERE a Go_Decision is recorded, IF the Spike_Findings show that the Vercel_Gateway rejects a model id form that OpenRouter accepts, THEN THE Jev_Gateway SHALL validate `jev.model` for the Vercel_Provider against the accepted form and return a validation error naming `jev.model` and the source.

### Requirement 7: Base URL and transport routing inside jev/ (conditional on Go_Decision)

**User Story:** As a maintainer, I want transport routing for the Vercel_Provider to live only in `jev/`, so that the hybrid gateway decision still holds.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE Jev_Gateway SHALL define the base URL for the Vercel_Provider as the form the Spike_Findings confirm, with the `/typesafe` path segment placed so that both transports build `<base>/v1/systemone` to the same URL.
2. WHERE a Go_Decision is recorded, WHEN a Jev request carries no image, THE Jev_Gateway SHALL send it through the SDK_Transport for the Vercel_Provider.
3. WHERE a Go_Decision is recorded, WHEN a Jev request carries an image, THE Jev_Gateway SHALL send it through the transport that the Spike_Findings select, which is the JSON_Transport with `data_base64` unless the Spike shows that the SDK multipart upload works.
4. WHERE a Go_Decision is recorded, THE Jev_Gateway SHALL send at most one image request per run for the Vercel_Provider, the final screenshot, and the loop SHALL remain text-only.
5. WHERE a Go_Decision is recorded, IF an image request to the Vercel_Gateway fails, THEN THE Jev_Gateway SHALL raise Jev_Image_Error, the run SHALL resolve from text signals, and the report SHALL omit the Box highlight.
6. WHERE a Go_Decision is recorded, THE Call_Log schema SHALL accept `vercel` as a provider value, and THE Generated_Schemas SHALL reflect it.
7. WHERE a Go_Decision is recorded, THE Jev_Gateway SHALL map Vercel_Gateway error responses of both shapes, `{message, error_type}` and `{error: {message, type}}`, to the same error categories it uses for the other providers, including authentication failure, rate limit, insufficient credits, and unknown model.
8. WHERE a Go_Decision is recorded, THE repository SHALL contain no call to `fetch` for Jev and no import of `@typesafe-ai/sdk` outside `packages/ce/src/jev/`, as enforced by `jev/architecture.test.ts`.
9. WHERE a Go_Decision is recorded, THE Jev_Gateway SHALL NOT inject a custom `fetch` into the SDK to rewrite multipart requests.

### Requirement 8: Generated artifacts (conditional on Go_Decision)

**User Story:** As a maintainer, I want generated schemas regenerated from the source, so that they never drift from the code.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE maintainer SHALL regenerate `schemas/ce.schema.json` with `npm run generate:config-schema -w continuous-evidence` and SHALL NOT edit it by hand.
2. WHERE a Go_Decision is recorded, THE maintainer SHALL regenerate `schemas/run.schema.json` with `npm run generate:run-schema -w continuous-evidence` when the Call_Log or `credentials` types change, and SHALL NOT edit it by hand.
3. WHERE a Go_Decision is recorded, THE regenerated `schemas/ce.schema.json` SHALL list `vercel` in the `jev.provider` enum.
4. WHERE a Go_Decision is recorded, THE schema staleness tests SHALL pass against the regenerated files.
5. WHERE a Go_Decision is recorded, THE Jev question catalog snapshot `packages/ce/src/jev/catalog.snapshot.json` SHALL remain unchanged, because no question text changes.

### Requirement 9: Tests without a real key (conditional on Go_Decision)

**User Story:** As a maintainer, I want tests for the Vercel_Provider that run in CI without a key, so that CI stays free of secrets and cost.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE test suite SHALL exercise the Vercel_Provider only through the Fake_Gateway or an injected `fetch`, and SHALL NOT read `AI_GATEWAY_API_KEY` from the real environment.
2. WHERE a Go_Decision is recorded, THE test suite SHALL include credential cases for the Vercel_Provider: key present, key missing, key empty, key whitespace only, and the error text containing no key value.
3. WHERE a Go_Decision is recorded, THE test suite SHALL include Redaction cases for an `AI_GATEWAY_API_KEY` value in the redacted config, `run.json`, `jev-calls.jsonl`, and the target environment.
4. WHERE a Go_Decision is recorded, THE test suite SHALL include gateway cases for the Vercel_Provider covering text routing through the SDK_Transport, image routing through the transport the Spike selects, the request URL built by each transport, and the Pinned_Model requested.
5. WHERE a Go_Decision is recorded, THE test suite SHALL include a case in which the image request fails and the run still resolves from text signals through Jev_Image_Error.
6. WHERE a Go_Decision is recorded, THE test suite SHALL include a case for each of the two Vercel_Gateway error shapes.
7. WHERE a Go_Decision is recorded, THE test suite SHALL include a case that `CE_JEV_PROVIDER=vercel` selects the Vercel_Provider and that an unknown provider value fails validation.
8. WHERE a Go_Decision is recorded, THE shared fast-check arbitraries for `jev.provider` and `credentials` SHALL include `vercel` and `AI_GATEWAY_API_KEY`.
9. WHERE a Go_Decision is recorded, THE commands `npm run typecheck` and `npm test` SHALL pass.

### Requirement 10: Documentation and ce init (conditional on Go_Decision)

**User Story:** As a new user, I want the docs and `ce init` to tell me about the Vercel_Provider and its key, so that I can set it up without reading the source.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE `README.md` SHALL list `vercel` among the accepted `jev.provider` values and SHALL name `AI_GATEWAY_API_KEY` as its credential variable.
2. WHERE a Go_Decision is recorded, THE `README.md` SHALL state that the Gateway_Key is stored as a repository secret and referenced only through `${{ secrets.* }}`.
3. WHERE a Go_Decision is recorded, THE Init_Command output SHALL mention the `vercel` provider and `AI_GATEWAY_API_KEY` as an alternative to `OPENROUTER_API_KEY`, and SHALL keep OpenRouter as the default guidance.
4. WHERE a Go_Decision is recorded, WHEN `jev.provider` or `CE_JEV_PROVIDER` selects `vercel`, THE Init_Command next-steps SHALL report whether `AI_GATEWAY_API_KEY` is set, without printing its value.
5. WHERE a Go_Decision is recorded, THE `.env.example` file SHALL contain an empty `AI_GATEWAY_API_KEY=` line.
6. WHERE a Go_Decision is recorded, THE `.kiro/steering/tech.md` and `.kiro/steering/jev-gateway-decision.md` SHALL mention the Vercel_Provider, its variable, and its Pinned_Model.

### Requirement 11: GitHub Action secret passthrough (conditional on Go_Decision)

**User Story:** As a CI user, I want the CE_Action to pass the Gateway_Key as a secret, so that CE runs in pull requests with the Vercel_Provider.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE `action.yml` description of the `jev-provider` input SHALL list `openrouter`, `typesafe`, and `vercel`.
2. WHERE a Go_Decision is recorded, THE CE_Action SHALL receive `AI_GATEWAY_API_KEY` through the step `env` block from `${{ secrets.AI_GATEWAY_API_KEY }}`, and SHALL NOT define it as an `action.yml` input with a default value.
3. WHERE a Go_Decision is recorded, THE `README.md` workflow example SHALL show a Vercel_Provider variant that sets `AI_GATEWAY_API_KEY` from `secrets` and `jev-provider: vercel`.
4. WHERE a Go_Decision is recorded, WHEN the CE_Action runs with `jev-provider: vercel`, THE CE_Action SHALL register the Gateway_Key value with the runner mask, using the same mechanism it uses for the other provider keys.
5. WHERE a Go_Decision is recorded, WHEN the key is missing in the CE_Action run, THE CE_Action SHALL report the same missing-credential failure it reports for the other providers, naming `AI_GATEWAY_API_KEY`.
6. WHERE a Go_Decision is recorded, THE committed bundle in `action/dist/` SHALL be rebuilt with `npm run build:action` after the source changes.

### Requirement 12: Behavior left unchanged (conditional on Go_Decision)

**User Story:** As a maintainer, I want the new provider to leave the rest of CE as it is, so that the change stays small and safe.

#### Acceptance Criteria

1. WHERE a Go_Decision is recorded, THE `outcome/resolve.ts` module SHALL remain the only place that decides the execution outcome, and THE feature SHALL NOT change it.
2. WHERE a Go_Decision is recorded, THE Jev question text SHALL remain in `jev/catalog.ts`, and THE feature SHALL NOT change it.
3. WHERE a Go_Decision is recorded, THE `openrouter` and `typesafe` providers SHALL behave exactly as before for credentials, redaction, model pinning, base URL, and transport routing.
4. WHERE a Go_Decision is recorded, THE feature SHALL NOT change the default value of `jev.provider`.
5. WHERE a Go_Decision is recorded, THE feature SHALL NOT use the native Vercel `POST /v1/evaluate` API or Vercel gateway model fallbacks.
6. WHERE a Go_Decision is recorded, THE feature SHALL NOT commit any API key value to any file, including steering, hooks, MCP configuration, samples, and documents.
