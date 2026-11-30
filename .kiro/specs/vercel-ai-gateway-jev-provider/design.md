# Design Document

## Overview

This feature has two independent phases, gated by a human decision.

**Phase 1, Spike** builds a small script under `spike/jev-vercel/` — modeled directly on the
existing `spike/jev-openrouter/` harness — that sends real requests to Vercel AI Gateway using a
key read only from `AI_GATEWAY_API_KEY`. It answers the questions in Requirements 1 to 3: does
the gateway serve Jev for text (SDK transport) and images (JSON transport), what model id comes
back, what latency and error shapes look like, and what the base URL form is. The spike produces
`docs/journal/v0.0/spike-jev-vercel.md` and ends with a recorded Go_Decision or No_Go_Decision.

**Phase 2, Implementation** (Requirements 4 to 12) adds `vercel` as a third `jev.provider` value,
following the exact pattern `openrouter` and `typesafe` already use in `jev/gateway.ts`,
`config/credentials.ts`, `config/redact.ts`, `runtime/target.ts`, `action.yml`, and
`init/next-steps.ts`. Every acceptance criterion in Requirements 4 to 12 is prefixed `WHERE a
Go_Decision is recorded`, so this design describes the implementation as the shape it will take,
without writing that code now. No Phase 2 code, schema regeneration, or documentation change is
part of this feature's deliverable unless and until a Go_Decision exists.

This design treats the two phases as two deliverables of one spec: the Spike_Harness (built and
run now) and the implementation plan (specified now, built only after a go).

## Architecture

### Phase 1: Spike

```mermaid
flowchart TD
    A[maintainer runs spike/jev-vercel] --> B{AI_GATEWAY_API_KEY set?}
    B -- no --> C[exit 1, name variable, print nothing]
    B -- yes --> D[GET /typesafe/v1/models]
    D --> E[SDK_Transport: choice, noul, score x30 for latency]
    E --> F[JSON_Transport: image noul, image box]
    F --> G[SDK_Transport: image multipart probe]
    G --> H[sanitize + write samples]
    H --> I[draft docs/journal/v0.0/spike-jev-vercel.md]
    I --> J[maintainer reviews, writes Go/No-Go conclusion]
```

The harness mirrors `spike/jev-openrouter/` file-for-file, changing only the parts that differ
(base URL, env var name, output paths):

```
spike/jev-vercel/
  README.md              # env var name, how to run, what is NOT written to disk
  package.json
  tsconfig.json
  run.ts                 # orchestrates lib/env.ts -> checks/*.ts -> findings draft
  lib/
    env.ts               # loadEnv(): require AI_GATEWAY_API_KEY, exit before any request
    client.ts             # buildClient(): TypeSafeClient with baseURL/apiKey for 'vercel'
    raw.ts                # raw fetch POST /v1/systemone with data_base64 assets
    sanitize.ts           # redacts AI_GATEWAY_API_KEY from any sample before it is written
  checks/
    models.ts             # GET /typesafe/v1/models
    primitives.ts         # one choice, one noul, one score through SDK_Transport
    mixed-state.ts        # image noul + image box through JSON_Transport; SDK multipart probe
    latency.ts            # >=30 next_action-shaped samples, p50/p95
  fixtures/
    demo-app-screenshot.png   # reused from spike/jev-openrouter/fixtures (same image, same size)
  samples/                # git-ignored; one directory per run, timestamped
```

Differences from `spike/jev-openrouter/` are confined to:

- `lib/env.ts` requires `AI_GATEWAY_API_KEY` instead of `OPENROUTER_API_KEY`, and has no
  `TYPESAFE_API_KEY` fallback check (Vercel AI Gateway is the only provider under test).
- `lib/client.ts` / `lib/raw.ts` use the base URL hypothesis from the requirements
  (`https://ai-gateway.vercel.sh/typesafe`) as the starting point, and `run.ts` records the form
  the SDK actually requests against (Requirement 1.5) rather than assuming it.
- `lib/sanitize.ts` extends the `SECRET_ENV_VARS` list with `AI_GATEWAY_API_KEY` in place of
  `OPENROUTER_API_KEY` / `TYPESAFE_API_KEY`.
- `checks/latency.ts` is new: `spike-jev-openrouter` measured latency inline in `run.ts`; this
  harness factors it out so the 30-sample p95 requirement (Requirement 1.7) is one direct call.

No application code under `packages/` is touched by the Spike. The Spike_Harness is a standalone
workspace-adjacent script tree, run manually by a maintainer with `AI_GATEWAY_API_KEY` exported in
their shell or the repo-root `.env` (git-ignored, same convention as `spike/jev-openrouter/`).

**Key handling (Requirement 1.1, 2.5, 2.6).** `lib/env.ts` reads `process.env.AI_GATEWAY_API_KEY`
exactly once, holds it in a local binding, and passes it only to `lib/client.ts` and `lib/raw.ts`
as a constructor/call argument. It is never logged, never interpolated into a template string
outside the `Authorization` header, and never written into a sample object. `lib/sanitize.ts`'s
`assertNoSecret(serialized, key)` (the Vercel-harness equivalent of the OpenRouter harness's
sanitize check) runs on every sample immediately before it is written to `samples/<run>/`, and
throws — naming only the variable, never the value — if the serialized text still contains the
current key value. `run.ts` calls this before every `writeFile`, not just at the end, so a crash
mid-run cannot leave an unsanitized partial sample on disk.

### Phase 2: Implementation (conditional on Go_Decision)

No new architectural layer is introduced. `vercel` becomes a third member of the existing
provider enum, threaded through the same five places `openrouter` and `typesafe` already pass
through:

```mermaid
flowchart LR
    subgraph config
        Schema[schema.ts: provider enum] --> Load[load.ts]
        Load --> Cred[credentials.ts: KEY_NAME map]
        Load --> Redact[redact.ts: CREDENTIAL_ENV_BY_PROVIDER map]
    end
    subgraph jev
        Cred --> Factory[gateway.ts: createJevGateway]
        Factory --> Pinned[PINNED_MODELS / BASE_URLS / KEY_NAMES maps]
        Pinned --> SDK[transport-sdk.ts]
        Pinned --> JSON[transport-json.ts]
    end
    subgraph runtime
        Redact --> Target[target.ts: CE_SECRET_NAMES]
    end
    subgraph outer
        Action[action.yml jev-provider description] --> Factory
        NextSteps[init/next-steps.ts] --> Factory
    end
```

Every one of these is already a lookup keyed by the provider's string literal
(`'openrouter' | 'typesafe'`), not a conditional branch. Adding `vercel` means widening each
union/map by one entry; no control-flow logic changes. This is the same shape the hybrid gateway
decision anticipated: `.kiro/steering/jev-gateway-decision.md` already describes transport
routing as a per-provider map inside `jev/`.

**Where `vercel` is added:**

| File | Change |
| --- | --- |
| `packages/ce/src/config/schema.ts` | `jev.provider` enum gains `'vercel'` |
| `packages/ce/src/config/defaults.ts` | unchanged — default stays `'openrouter'` (Requirement 4.7, 12.4) |
| `packages/ce/src/config/credentials.ts` | `KEY_NAME.vercel = 'AI_GATEWAY_API_KEY'` |
| `packages/ce/src/config/redact.ts` | `CREDENTIAL_ENV_BY_PROVIDER.vercel = 'AI_GATEWAY_API_KEY'` |
| `packages/ce/src/config/secrets.ts` | `ALWAYS_SECRET` gains `'AI_GATEWAY_API_KEY'` |
| `packages/ce/src/config/load.ts` | `RedactedConfig['credentials']['provider']` type widens |
| `packages/ce/src/jev/gateway.ts` | `PINNED_MODELS`, `BASE_URLS`, `KEY_NAMES` gain `vercel`; `HybridJevGatewayOptions['provider']` and `CreateJevGatewayOptions` provider union widen |
| `packages/ce/src/jev/log.ts` | `CallLogEntrySchema.provider` enum gains `'vercel'` |
| `packages/ce/src/runtime/target.ts` | `CE_SECRET_NAMES` gains `'AI_GATEWAY_API_KEY'` |
| `packages/ce/src/init/next-steps.ts` | mentions `vercel` / `AI_GATEWAY_API_KEY` as an alternative, keeps OpenRouter as the primary snippet |
| `action.yml` | `jev-provider` input description lists the third value |
| `README.md`, `.env.example`, `.kiro/steering/tech.md`, `.kiro/steering/jev-gateway-decision.md` | documentation only |
| `schemas/ce.schema.json`, `schemas/run.schema.json` | regenerated, never hand-edited |

No change reaches `outcome/resolve.ts` or `jev/catalog.ts` (Requirement 12.1, 12.2). No new file
is added to `jev/` unless the Spike shows the base URL or transport selection needs a helper
distinct from the existing `BASE_URLS` / routing-by-`isImageRequest` pattern — the current design
assumes it does not, per Requirement 7.1's description of a single shared `<base>/v1/systemone`
URL for both transports.

## Components and Interfaces

### Spike_Harness components

- **`lib/env.ts` — `loadEnv(deps?): EnvStatus`.** Same contract as the OpenRouter harness's
  `loadEnv`: reads `.env` without overriding already-set variables, checks
  `AI_GATEWAY_API_KEY`, calls `exit(1)` before any request when absent, and returns
  `{ gatewayKeyPresent: true }` otherwise. No `TYPESAFE_API_KEY` fallback — Requirement 1 and 2
  only test the Vercel_Gateway itself.
- **`lib/client.ts` — `buildClient(env, options): TypeSafeClient`.** Constructs the SDK client
  with `apiKey: env.AI_GATEWAY_API_KEY` and the candidate `baseURL`. Mirrors
  `spike/jev-openrouter/lib/client.ts`'s `buildClient`, minus the `typesafe` branch.
  `retry: { maxRetries: 0 }` and `logLevel: 'off'`, matching production's `transport-sdk.ts`
  configuration, so the spike's request shape matches what `createSdkTransport` will send.
- **`lib/raw.ts` — `sendRaw(env, input): Promise<RawResult>`.** Issues the JSON_Transport POST,
  parallel to `spike/jev-openrouter/lib/raw.ts`: builds the `Authorization: Bearer
  ${env.AI_GATEWAY_API_KEY}` header, sends `assets` as `data_base64`, and returns the parsed body
  or the raw error text (never the request headers) for the caller to sanitize.
- **`lib/sanitize.ts` — `assertNoSecret(serialized, env): void`.** Same shape as
  `spike/jev-openrouter/lib/sanitize.ts`'s check, with `SECRET_ENV_VARS = ['AI_GATEWAY_API_KEY']`.
  Throws `Error` naming the variable name when the serialized sample contains the current value
  of that variable.
- **`checks/models.ts` — `checkModels(env): Promise<ModelsCheckResult>`.** `GET
  /typesafe/v1/models` through the raw fetch path (no SDK method exists for this), recording
  whether a Jev-shaped model id is present and whether it carries a date suffix (Requirement 1.3).
- **`checks/primitives.ts` — `checkPrimitives(client): Promise<PrimitiveCheckResult>`.** One
  `choice`, one `noul`, one `score`, through the SDK client, recording outcome, latency, and a
  type-shape check against `@typesafe-ai/sdk`'s response types (Requirement 1.4), plus the actual
  request URL the SDK sent compared against `<baseURL>/v1/systemone` (Requirement 1.5).
- **`checks/mixed-state.ts` — `checkMixedState(env, fixture): Promise<ImageCheckResult>`.** Sends
  one image `noul` and one image `box` via `sendRaw` (Requirement 2.1), then one image request via
  the SDK client to observe whether Vercel accepts multipart (Requirement 2.2), recording HTTP
  status and sanitized error text for each. Also compares observed image size limits against
  `packages/ce/src/jev/limits.ts`'s `JEV_IMAGE_MAX_SIDE` (Requirement 2.3), and records whether the
  `box` answer is usable for the report Box highlight (Requirement 2.4), following the same
  pixel-reading judgment call the OpenRouter spike findings document used for its own Box check.
- **`checks/latency.ts` — `checkLatency(client, n): Promise<LatencyResult>`.** Runs `n >= 30`
  sequential `next_action`-shaped text requests, computes p50/p95 (Requirement 1.7), matching the
  method in `docs/journal/v0.0/spike-jev-openrouter.md` section 3 so the two numbers are
  comparable.
- **`run.ts` — orchestrator.** Calls the checks in order, sanitizes and writes each sample to
  `samples/<timestamp>/`, and writes a draft of `docs/journal/v0.0/spike-jev-vercel.md` using the
  section layout of `spike-jev-openrouter.md` (Requirement 3.1): run information, primitive
  compatibility, image requests, latency, error shapes, conclusion. The conclusion section is left
  for the maintainer to complete with the Go_Decision or No_Go_Decision — `run.ts` does not decide
  this, consistent with Requirement 3 making the decision a recorded human judgment, not a
  computed one.

### Implementation components (conditional on Go_Decision)

No new component is introduced; `vercel` is a new case for existing interfaces:

- **`JevGateway` / `HybridJevGateway`** (`jev/gateway.ts`): `HybridJevGatewayOptions['provider']`
  widens from `'openrouter' | 'typesafe'` to include `'vercel'`. `PINNED_MODELS`, `BASE_URLS`,
  `KEY_NAMES` each gain a `vercel` entry. `createJevGateway`'s `OPENROUTER_MODEL_FORM` validation
  branch (`if (provider === 'openrouter' && ...)`) gains a parallel `vercel` branch only if the
  Spike_Findings show Vercel rejects a model form OpenRouter accepts (Requirement 6.7); otherwise
  no new validation branch is added.
- **`SdkTransport` / `JsonTransport`** (`transport-sdk.ts`, `transport-json.ts`): unchanged
  interfaces. They already take `baseURL`, `apiKey`, `requestedModel` as plain strings; `vercel`
  supplies different values for these, nothing else.
- **`requireJevCredentials`** (`config/credentials.ts`): `KEY_NAME` map gains
  `vercel: 'AI_GATEWAY_API_KEY'`. The function body is untouched — it is already provider-generic.
- **`buildRedactedConfig`** (`config/redact.ts`): `CREDENTIAL_ENV_BY_PROVIDER` map gains the
  `vercel` entry. `collectSecretValues`'s `ALWAYS_SECRET` tuple gains `AI_GATEWAY_API_KEY`.
- **`CallLogEntrySchema`** (`jev/log.ts`): `provider` enum widens.
- **`openTarget`** (`runtime/target.ts`): `CE_SECRET_NAMES` constant gains `AI_GATEWAY_API_KEY`, so
  `effectiveSecretNames` and the child-env stripping loop cover it automatically — no other change
  in that file.
- **`renderNextSteps`** (`init/next-steps.ts`): adds one more conditional line reporting whether
  `AI_GATEWAY_API_KEY` is set when `vercel` is the resolved provider, alongside the existing
  `OPENROUTER_API_KEY` guidance kept as the primary suggestion (Requirement 10.3, 10.4).
- **`action.yml`, `action/src/github.ts`**: `action.yml`'s `jev-provider` input description text
  changes; `action/src/index.ts`'s existing secret-masking call (`core.setSecret`, wired through
  `action/src/github.ts`'s `mask` adapter) already masks any secret value handed to it generically
  — Requirement 11.4 is satisfied by passing `AI_GATEWAY_API_KEY`'s value through the same `mask`
  call already used for the other provider keys, not by adding new masking logic.

## Data Models

### Spike sample shapes (not shipped; local to `spike/jev-vercel/samples/`)

```typescript
interface ModelsCheckResult {
  requestedPath: '/typesafe/v1/models';
  status: number;
  jevModelPresent: boolean;
  modelIds: string[];
  hasDateSuffix: boolean;
}

interface PrimitiveSample {
  kind: 'choice' | 'noul' | 'score';
  outcome: 'ok' | 'error';
  latencyMs: number;
  matchesSdkTypes: boolean;
  returnedModelId: string | null;
  requestUrl: string; // observed, compared to <baseURL>/v1/systemone
  errorShape?: { message: string; error_type: string } | { error: { message: string; type: string } };
}

interface ImageCheckResult {
  jsonTransport: { noul: ImageAttempt; box: ImageAttempt };
  sdkMultipart: ImageAttempt; // Requirement 2.2
  observedMaxSide: number | 'not determined';
  boxUsableForHighlight: boolean | 'not determined';
}

interface ImageAttempt {
  outcome: 'ok' | 'error';
  httpStatus?: number;
  errorMessage?: string; // sanitized, no key value
}

interface LatencyResult {
  sampleSize: number; // >= 30
  p50Ms: number;
  p95Ms: number;
  failures: number;
}
```

These types exist only inside the Spike_Harness; they are not part of the production
`packages/ce` data model and are not added to `schemas/`.

### Implementation data model changes (conditional on Go_Decision)

```typescript
// config/schema.ts
jev: strict({
  provider: z.enum(['openrouter', 'typesafe', 'vercel']).optional(),
  model: z.string().optional(),
}).optional(),

// config/load.ts
credentials: { provider: 'openrouter' | 'typesafe' | 'vercel'; envVar: string };

// jev/gateway.ts
export const PINNED_MODELS = {
  openrouter: 'typesafe/jev-1.14',
  typesafe: 'typesafe/jev-1.14',
  vercel: /* the id the Spike_Findings choose, Requirement 3.2 */,
} as const satisfies Record<'openrouter' | 'typesafe' | 'vercel', string>;

export const BASE_URLS = {
  openrouter: 'https://openrouter.ai/api',
  typesafe: 'https://api.typesafe.ai',
  vercel: /* the base URL form the Spike_Findings confirm, Requirement 7.1 */,
} as const;

// jev/log.ts
provider: z.enum(['openrouter', 'typesafe', 'vercel']),
```

No `run.json` field is renamed or removed. `Returned_Model_Id` continues to be read from the
response body's `model` field (Requirement 6.6), unchanged by provider.

## Correctness Properties

PBT does not apply to this feature as a whole. The Spike (Requirements 1 to 3) is a human-run,
one-shot investigation against a live external service: each acceptance criterion asks for a
single recorded observation (one `GET /models` call, one of each primitive, one image attempt),
not a universal property over a input space CE controls. This is squarely the IaC/integration
case the workflow excludes from PBT — "testing external service behavior... behavior doesn't vary
meaningfully with input... high cost for repeated execution" — and Requirement 9.1 for the
(conditional) implementation phase explicitly confines all testing to the Fake_Gateway or an
injected `fetch`, never a real key.

That said, two narrow pieces of logic in the *conditional* implementation phase are pure functions
over a space CE controls, and do fit PBT once they exist: the sanitize/redaction idempotence rule
stated directly in Requirement 5.5, and the per-provider lookup-table completeness that the new
`vercel` entries must preserve. Both are testable today against the *existing* code
(`collectSecretValues`, `redactSecretValues`, `BASE_URLS`/`PINNED_MODELS`/`KEY_NAMES` key
agreement) using the fast-check arbitraries already present in `packages/ce/src/config/properties/`
and `packages/ce/src/jev/properties/`, extended with the `vercel` / `AI_GATEWAY_API_KEY` case once
Phase 2 lands. They are recorded here because Requirement 5.5 is itself phrased as a "for all"
statement in the requirements document.

*A property is a characteristic or behavior that should hold true across all valid executions of
a system — essentially, a formal statement about what the system should do. Properties serve as
the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Prework

<details>
<summary>Acceptance criteria testability analysis</summary>

See prework tool output below for the full per-criterion analysis. Summary: Requirements 1, 2, 3
are a human-run Spike against a live external service (INTEGRATION / SMOKE / not computable by
CE's own code); Requirements 4–12 are conditional implementation requirements, most of which
describe wiring (lookup table membership, string equality, documentation presence) rather than a
"for all inputs" behavior, with two exceptions: Requirement 5.5 (redaction idempotence, already a
"for all" statement) and the general shape of "the three provider maps (`PINNED_MODELS`,
`BASE_URLS`, `KEY_NAMES`) agree on their key set", which generalizes Requirement 4.1/4.4/6.1/6.4/7.1
into one property about table consistency across providers.

</details>

### Property 1: Redaction is idempotent and removes the Gateway_Key

*For all* strings `s` and *for all* Gateway_Key values `k` of at least 8 characters that appear in
`s`, redacting `s` once and redacting the already-redacted result produce the same string, and
neither result contains `k`.

**Validates: Requirements 5.5**

### Property 2: Provider lookup tables share one key set

*For all* three providers `p` in `{openrouter, typesafe, vercel}`, `p` is a key of `PINNED_MODELS`
if and only if it is a key of `BASE_URLS` and of `KEY_NAMES` — adding `vercel` to one table without
the other two is a property violation, not just a type error, since `createJevGateway` indexes all
three by the same `provider` value at runtime.

**Validates: Requirements 4.1, 4.4, 6.1, 6.4, 7.1**

### Reflection on redundancy

Both properties are independent: Property 1 is about string redaction, Property 2 is about map
key-set agreement, and neither implies the other. No further consolidation applies. Every other
acceptance criterion in Requirements 4–12 either names a single fixed example (e.g. "the default
stays `openrouter`", Requirement 4.7) or describes documentation/generated-file content, both of
which this design assigns to unit/example tests and snapshot-style schema checks rather than
properties.

## Error Handling

### Spike

- **Missing key (Requirement 1.2).** `lib/env.ts` checks `AI_GATEWAY_API_KEY` before any other
  step in `run.ts` runs. On absence it logs `AI_GATEWAY_API_KEY is not set (checked process
  environment and .env). No request was sent.` and calls `exit(1)`. No value is printed because
  only presence, never the value, is read into the log statement — identical to
  `spike/jev-openrouter/lib/env.ts`'s existing `openrouterKeyPresent` check.
- **Secret leakage guard (Requirement 2.5, 2.6).** `lib/sanitize.ts`'s `assertNoSecret` runs
  synchronously before every `writeFile` in `run.ts`. A match throws an `Error` whose message
  names `AI_GATEWAY_API_KEY` and nothing else; `run.ts` lets this propagate and exits non-zero
  rather than catching and continuing, so a sanitize failure stops the run instead of silently
  writing a partial, possibly-unsafe sample.
- **Per-request failures (model listing, primitive requests, image requests).** Every check
  function catches its own request's rejection and records it as an `ImageAttempt` /
  `PrimitiveSample` entry with `outcome: 'error'` and a sanitized error message (via the same
  `sanitize()` helper `spike/jev-openrouter/lib/sanitize.ts` uses for HTTP error bodies) —
  mirroring how `spike/jev-openrouter/checks/mixed-state.ts` records a failed SDK multipart
  attempt without aborting the rest of the harness. A single failing check never stops the
  harness; Requirement 1.9 requires that whatever a sample does not show be marked `not
  determined` / `not tested` rather than guessed at.
- **Ambiguous or incomplete results.** Any statement the samples do not directly support — per
  Requirement 1.9 and following the precedent of `docs/journal/v0.0/spike-jev-openrouter.md`'s own
  "not determined" / "not tested" markers — is written into the draft findings document as such,
  not inferred.

### Implementation (conditional on Go_Decision)

No new error category is introduced. `vercel` requests flow through the exact same
`classifyError` function in `jev/gateway.ts` that already maps `JsonTransportError`, SDK
`APIError` subclasses, and `TypeSafeError` to `FailureCategory` values — this function has no
`provider` parameter today and needs none for `vercel`, confirming Requirement 7.7's instruction
to map Vercel's error shapes to the *same* error categories already in use. The two error-body
shapes the requirements name — `{message, error_type}` (TypeSafe shape) and `{error: {message,
type}}` (gateway shape) — are both already sanitized as opaque text by
`transport-json.ts`'s `sanitize()` before being wrapped in a `JsonTransportError`; no shape-aware
parsing is added, consistent with "no SDK class escapes this function" already stated in
`gateway.ts`'s module docstring. If the Spike_Findings show the gateway-wrapped shape needs
distinguishing for a user-facing message, that decision is deferred to the implementation task,
not fixed by this design.

Credential, redaction, and target-env-stripping errors for `vercel` use the identical code paths
`openrouter` and `typesafe` use today (`requireJevCredentials`, `buildRedactedConfig`,
`effectiveSecretNames`) — Requirement 4.3's instruction that the error use "the same error shape"
is satisfied by construction, since these functions take the provider as data, not as a branch.

## Testing Strategy

### Spike

The Spike_Harness is not unit-tested the way `packages/ce` is; `spike/jev-openrouter/` has no test
suite either, because its job is one-shot human-reviewed observation against a live service, not
code whose correctness is verified by CI. The one thing worth a direct check before relying on the
harness is the secret-leakage guard (Requirement 2.5/2.6), so `spike/jev-vercel/lib/sanitize.test.ts`
is added — a small unit-test file, parallel to the general shape of
`packages/ce/src/config/secrets.test.ts` — asserting `assertNoSecret` throws when a sample
contains the current `AI_GATEWAY_API_KEY` value and passes when it does not, using a fake key
value, never a real one. This test does not require `npm test` at the repository root to pass
(the `spike/` tree is outside the `packages/*` workspace glob) and is run manually, same as the
rest of the harness.

### Implementation (conditional on Go_Decision)

**Dual testing approach**, matching the existing `jev/` and `config/` test suites:

- **Unit/example tests** (new cases added to existing files, not new test files, following the
  existing one-file-per-module convention):
  - `config/credentials.test.ts`: `vercel` + `AI_GATEWAY_API_KEY` present / missing / empty /
    whitespace-only (Requirement 9.2).
  - `config/redact.test.ts` (or wherever the existing `openrouter`/`typesafe` redaction cases
    live): `AI_GATEWAY_API_KEY` redacted from the config, `run.json`, `jev-calls.jsonl`, target env
    (Requirement 9.3).
  - `jev/gateway.test.ts`: `vercel` provider routes text through SDK_Transport, image through the
    Spike-selected transport, requests the `vercel` Pinned_Model, and both transports build the
    same `<base>/v1/systemone` URL (Requirement 9.4).
  - `jev/gateway.test.ts`: an image failure on `vercel` raises `JevImageError` and the run still
    resolves from text signals (Requirement 9.5), reusing the existing image-failure test fixture
    pattern already used for `openrouter`.
  - `jev/gateway.test.ts`: one case per Vercel error shape, `{message, error_type}` and
    `{error: {message, type}}` (Requirement 9.6).
  - `config/load.test.ts` / `config/env.test.ts`: `CE_JEV_PROVIDER=vercel` selects the provider; an
    unrecognized provider value fails validation listing all three accepted values (Requirement
    9.7, 4.6).
  - `action/src/*.test.ts`: `jev-provider: vercel` passes `AI_GATEWAY_API_KEY` through `env` and
    through the `mask` call (Requirement 11.4), and the missing-key case reports the same failure
    shape as the other providers (Requirement 11.5).
  - Schema staleness tests already in the repo (that fail when `schemas/*.json` is stale) extend to
    cover the regenerated `vercel` enum entry (Requirement 8.4) with no new test needed — they are
    generic over the schema's current shape already.

- **Property tests** (fast-check, `>= 100` iterations, fake gateway / injected `fetch` only,
  tagged per the two properties above):
  - Extend the existing redaction property test (in `config/properties/`) with
    `AI_GATEWAY_API_KEY`-shaped values in its arbitrary for Property 1, rather than writing a new
    property file — the property itself (idempotence, complete removal) is unchanged by adding a
    provider.
  - Add a small property test — in `jev/properties/` or as a lightweight unit assertion, since it
    is a static map comparison with no randomized input — that `Object.keys(PINNED_MODELS)`,
    `Object.keys(BASE_URLS)`, and `Object.keys(KEY_NAMES)` are the same set, for Property 2. Given
    the input space here is "the three providers," a plain assertion over the fixed set may be more
    direct than a generator; if a property form is used, the arbitrary draws from
    `fc.constantFrom('openrouter', 'typesafe', 'vercel')`.
  - Extend `config/properties/`'s or `evidence/arbitraries.ts`'s shared `jev.provider` /
    `credentials` arbitraries to include `vercel` / `AI_GATEWAY_API_KEY` (Requirement 9.8), so every
    existing property test that already exercises all providers picks up `vercel` automatically.

- **Architecture test**: `jev/architecture.test.ts` needs no new rule — its existing checks ("only
  files under jev/ import `@typesafe-ai/sdk`", "only `transport-json.ts` calls `fetch`") already
  apply to any new `vercel`-specific code added inside `jev/`, and Requirement 7.8/7.9 restate
  exactly what this test already enforces.

- **Commands**: `npm run typecheck` and `npm test` from the repository root must pass (Requirement
  9.9); `npm run generate:config-schema -w continuous-evidence` and (if the `CallLog` or
  `credentials` types changed) `npm run generate:run-schema -w continuous-evidence` must be run and
  committed, never hand-edited (Requirement 8.1, 8.2); `npm run build:action` must be rerun after
  source changes so `action/dist/` stays in sync (Requirement 11.6).
</content>
