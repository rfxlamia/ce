# Jev via Vercel AI Gateway spike harness

Throwaway measurement harness for GitHub issue #90. It checks whether Jev works through the Vercel AI Gateway: model listing, primitive compatibility (`choice`, `noul`, `score`), image requests, latency, and error shapes.

The harness is not a workspace member. It is not part of root `npm test`, `npm run build`, or `npm run typecheck`, and no root script runs it.

## Setup

Run once from the repository root:

```sh
npm install --prefix spike/jev-vercel
```

`tsx` is installed only in `spike/jev-vercel`, so use the npm script below instead of a bare `npx tsx`.

## Credentials

- `AI_GATEWAY_API_KEY` is required. The harness exits before sending any request if it is unset or empty.

Export it in your own shell, or put it in the git-ignored repo-root `.env`. Variables already set in the shell take precedence over `.env`. Never commit a key, and never paste one into a sample or the findings document.

## Run the harness

From the repository root:

```sh
npm --prefix spike/jev-vercel run spike
```

It runs the checks in order (models, primitives, latency, mixed state) and makes live requests, so it uses your key and may incur cost. Run it yourself. Do not run it from automation.

The mixed-state check uses `fixtures/demo-app-screenshot.png`, copied from `spike/jev-openrouter/fixtures`.

## Outputs

- Sanitized samples: `spike/jev-vercel/samples/<timestamp>/`. Git-ignored.
- Draft findings: `docs/journal/v0.0/spike-jev-vercel.md`. The conclusion is left for the maintainer. Anything not shown is written as `not determined` or `not tested`.

## Never written to disk

- The value of `AI_GATEWAY_API_KEY`.
- Request headers, including `Authorization`.

Every sample is checked for the key value before it is written. A match stops the run with a non-zero exit, and the error names the variable only.

## Harness tests

They need no real key and make no network calls:

```sh
npm --prefix spike/jev-vercel test
```
