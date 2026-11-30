# Spike findings: Jev via Vercel AI Gateway

Findings for GitHub issue #90 (rfxlamia/ce). Every statement below comes from the sample files under `spike/jev-vercel/samples/` (git-ignored). Anything a sample does not show is marked `not determined` or `not tested`. No key value appears in this document or in the samples.

## Run information

| | Run A | Run B | Run C (used for findings) |
| --- | --- | --- | --- |
| Samples directory | `2026-11-30T145729Z` | `2026-11-30T150346Z` | `2026-11-30T150752Z` |
| Run start | 2026-11-30T14:57:17.052Z | 2026-11-30T15:03:33.367Z | 2026-11-30T15:07:38.793Z |
| Requested model | `typesafe/jev-1.14` | `typesafe-ai/jev` | `typesafe-ai/jev` |
| Models listing parsed correctly | no (0 ids read) | no (body is `{models: [...]}`, 0 ids read) | yes (27 ids) |
| Result | all requests 404 `model_not_found` | not used | all systemone requests 403 |

- SDK version: `@typesafe-ai/sdk` 0.7.0
- Node.js version: v26.13.1
- Run A used the OpenRouter model id `typesafe/jev-1.14` by mistake. The gateway answered `404 Model 'typesafe/jev-1.14' not found`. That was a harness bug and is fixed. Its image requests also got `400 Images are not turned on`, which names the header `TypeSafe-Danger-Zone-Images: true` as required for image or Box requests. The harness was fixed to send it.
- Run B hit a parser bug in the models check, fixed before run C.
- Run C is the run described in the sections below.
- A separate exploratory probe of another classifier is in the [Appendix](#appendix-exploratory-probe-of-modaicmo). It is not part of the Jev findings.
- Network location and time of day: not determined (not recorded by the harness).

### Models listing (`GET /typesafe/v1/models`, run C)

- HTTP status: 200
- Jev model listed: true
- Jev ids listed: `jev`, `jev-1.13.0`, `jev-1.14.0`. These have no `typesafe-ai/` prefix. The other 24 ids are other vendors' models (for example `modaic/mo`, `microsoft/decision-1.1`).
- Date suffix on any id: false. Versioned ids use semver (`jev-1.14.0`), not a date as on OpenRouter (`typesafe/jev-1.14-20261014`).
- Listing a model does not mean the account can call it (see below).

## 1. Primitive compatibility

Method: one `choice`, one `noul` and one `score` request through the SDK transport on a synthetic state, model `typesafe-ai/jev`.

| Request | Outcome (run C) | Latency | Matches SDK types | Returned model id |
| --- | --- | --- | --- | --- |
| choice | failed, HTTP 403 | 865 ms | not determined | none |
| noul | failed, HTTP 403 | 759 ms | not determined | none |
| score | failed, HTTP 403 | 425 ms | not determined | none |

The 403 body says free tier users do not have access to this model, and that AI Gateway credits are needed. Latencies above are error times, not model latency.

### Request URL and baseURL form

| baseURL | URL sent by the SDK | Result |
| --- | --- | --- |
| `https://ai-gateway.vercel.sh/typesafe` | `https://ai-gateway.vercel.sh/typesafe/v1/systemone` | matches the expected URL. The path reached the model check (403, not 404). |
| `https://ai-gateway.vercel.sh` | `https://ai-gateway.vercel.sh/v1/systemone` | `404 The requested resource was not found: /v1/systemone` |

The `baseURL` form with `/typesafe` is the one that reaches the route. This is shown by the 403 (access check) versus the 404 (no route).

**Status:** `not confirmed`. No primitive returned an answer, so SDK type compatibility and the returned model id are not determined. The base URL form is the only item this section confirms.

## 2. Image requests

Fixture: `fixtures/demo-app-screenshot.png`, 1280x800. Model requested: `typesafe-ai/jev`. Request URL: `https://ai-gateway.vercel.sh/typesafe/v1/systemone`.

| Request (run C) | Outcome | Returned model id |
| --- | --- | --- |
| JSON transport, image `noul` | failed, HTTP 403 `no_providers_available` | not determined |
| JSON transport, image `box` | failed, HTTP 403 `no_providers_available` | not determined |
| SDK multipart upload | failed, HTTP 403 | not determined |

- Image transport for the Vercel provider: **not determined.** All three variants were refused for access before the request body mattered, so the samples do not show whether JSON, multipart, or both work. The OpenRouter finding (multipart rejected, JSON accepted) is not carried over.
- Images header: run A showed that image requests without `TypeSafe-Danger-Zone-Images: true` get `400 Images are not turned on`. The header is required on this route (this differs from the OpenRouter finding, where it was not needed).
- Image size limit: fixture longest side 1280, CE limit `JEV_IMAGE_MAX_SIDE` 1536. No request was accepted, so any gateway limit is not determined. Oversize probe: not tested.
- Box coordinates, box usable for the report highlight, box encloses the subject: not determined (the box request did not succeed).

**Status:** `not determined`.

## 3. Latency

30 sequential `next_action`-shaped text requests (one `choice`, 100 options, model `typesafe-ai/jev`, no retries).

| | Vercel | OpenRouter run 1 | OpenRouter run 2 |
| --- | --- | --- | --- |
| p50 | not determined | 785 ms | 767 ms |
| p95 | not determined | 957 ms | 864 ms |

- Successes: 0. Failures: 30, all HTTP 403 (free tier). No successful sample, so no percentile.
- Budget fit (7.5 s per step) and difference to OpenRouter p95 (864 ms): not determined.
- Final image latency: not tested.

**Status:** `not determined`.

## 4. Error shapes

| Source | HTTP status | Shape | Notes |
| --- | --- | --- | --- |
| Run A primitives | 404 | `{error: {message, type}}`, type `model_not_found` | wrong model id |
| Run A image requests | 400 | `{message, error_type}`, `error_type` `invalid_request` (TypeSafe shape) | "Images are not turned on", header missing |
| Run C primitives, 30 latency samples, JSON image requests, SDK multipart image | 403 | `{error: {message, type}}`, type `no_providers_available` | free tier refusal, `RestrictedModelsError` / `PermissionDeniedError` |
| Run C, alternate baseURL (no `/typesafe`) | 404 | `{error: {message, type}}`, type `not_found_error` | route not found |

- Both shapes occur. Request validation errors (the 400 image header error) use the TypeSafe shape `{message, error_type}`. Model, tier, and route errors (404, 403) use the standard AI Gateway shape `{error: {message, type}}`. This matches the [Vercel documentation](https://vercel.com/docs/ai-gateway/sdks-and-apis/typesafe) ("Errors").
- Observed meanings: unknown model (404), restricted model for free tier (403), images not enabled (400).
- Authentication failure, rate limit, and insufficient credits as such: not tested. The free tier 403 carries a credits message but its `type` is `no_providers_available`, so it must not be assumed to map to an existing CE "insufficient credits" category without a test.

**Status:** `confirmed with differences` for the shape only (both the TypeSafe shape and the gateway shape occur).

## 5. Model identification

- Requested id that the gateway accepts as a route: `typesafe-ai/jev` (it produced a 403 access refusal, not a 404). The listing shows `jev` without prefix, so the id form needs a request that succeeds before it is trusted.
- Versioned candidates in the listing: `jev-1.13.0`, `jev-1.14.0`. None was requested successfully.
- Returned model id: not determined (no request succeeded).

## Conclusion

No-Go (deferred)

Decision by the user: revisit later. Issue rfxlamia/ce#90 stays open. This is a deferral, not a rejection of the Vercel provider.

- **Pinned_Model:** `not determined`. `jev-1.14.0` is listed as a candidate versioned id, but no request succeeded, so it is not pinned. `typesafe-ai/jev` is the unversioned alias that was requested.
- **Image transport:** not determined (all image requests got 403). Known requirement: the `TypeSafe-Danger-Zone-Images: true` header.
- **Base URL form:** `https://ai-gateway.vercel.sh/typesafe` (the SDK appends `/v1/systemone`). The form without `/typesafe` returns 404.
- **Error shape:** both occur. Request validation errors (400) use the TypeSafe shape `{message, error_type}`. Model, tier, and route errors (404, 403) use the standard AI Gateway shape `{error: {message, type}}`.

### Observed reasons

1. Jev is not available on the AI Gateway free tier. Every systemone request to `typesafe-ai/jev` returned 403 `no_providers_available`, including the primitives, the 30 latency samples, the JSON image requests, and the SDK multipart image request.
2. As a result there is no data on primitive compatibility, latency, image transport, box output, or the returned model id.

### Open items for a later issue

- Add AI Gateway credits to the account and re-run the harness (`npx tsx run.ts` in `spike/jev-vercel/`).
- Decide the pinned id (`jev-1.14.0` versus `typesafe-ai/jev`) from a successful returned model id.
- Determine the image transport (JSON `data_base64` versus SDK multipart) with the images header on.
- Test box coordinates against the screenshot and check that the box encloses the subject.
- Compare the Vercel p95 with the OpenRouter p95 of 864 ms.
- Test the error categories (authentication, rate limit, insufficient credits) and the image size limit.

### Task 5.3 (hybrid gateway decision)

No change to the hybrid gateway decision (`.kiro/steering/jev-gateway-decision.md`). Nothing was determined that changes the transport split, so no ADR is added.

## Appendix: exploratory probe of `modaic/mo`

Source: `samples/20261130T152728Z-mo/mo.json`. This is a different classifier, not Jev. It is out of scope for this spec, because an alternative classifier is a v0 non-goal. It will be tracked in a separate issue. It is recorded here only because it shows the endpoint and the free tier work for a model that is available.

Same endpoint (`typesafe/v1/systemone`), free tier, model `modaic/mo`:

| Request | HTTP status | Latency | Matches SDK types | Returned model id |
| --- | --- | --- | --- | --- |
| choice | 200 | 4719 ms | yes | `modaic/mo` |
| noul | 200 | 1546 ms | yes | `modaic/mo` |
| score | 200 | 1031 ms | yes | `modaic/mo` |
| image `noul` (raw JSON) | 200 | 1593 ms | yes | `modaic/mo` |

- The returned id has no version or date suffix.
- Four requests only. This is not a latency sample set and gives no p50 or p95.
- It shows the harness, base URL, and response shapes work end to end, so the Jev 403 comes from the account tier and not from the harness.
