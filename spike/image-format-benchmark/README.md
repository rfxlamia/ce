# Image-format benchmark (issue #91)

Throwaway tooling for the experiment in `.kiro/specs/final-image-opaque-export-experiment/`. It compares the current canvas RGBA PNG export of the final screenshot with a Node-encoded RGBA PNG, an RGB PNG and a canvas JPEG, plus a no-resize control. It is not a workspace member, declares no dependency (it uses the packages already installed at the repository root) and changes no production behavior. Nothing under `packages/`, `action/` or `.github/` imports it.

Every mode except a live `run` needs no key and no network. A live run needs a human-written Gate 2 approval file and a key in the environment. The default and the only mode used in CI is `--dry-run`, which uses a synthetic `fetch` and writes records marked `dry-run`.

Run from the repository root:

```sh
# one-time, outside the repository: build the demo app, then capture the two screenshots
(cd examples/demo-app && npx vite build --outDir <tmp>/demo-dist --emptyOutDir)
npx tsx spike/image-format-benchmark/cli.ts capture  --dist <tmp>/demo-dist --out <dir>

CFG=docs/journal/v0.0/samples/issue-91-image-export/experiment.json
npx tsx spike/image-format-benchmark/cli.ts generate --config $CFG   # needs Chromium
npx tsx spike/image-format-benchmark/cli.ts inspect  --config $CFG
npx tsx spike/image-format-benchmark/cli.ts run      --config $CFG --dry-run
npx tsx spike/image-format-benchmark/cli.ts analyze  --samples <path to samples.jsonl>

# offline review of a human-written Gate 2 approval file (no request, no key)
npx tsx spike/image-format-benchmark/cli.ts check-approval --config $CFG --approval <gate2-approval.json>

# live, only after Gate 2 (OPENROUTER_API_KEY from the environment, never a file in the repo)
npx tsx spike/image-format-benchmark/cli.ts run --config $CFG --approval <gate2-approval.json>
```

Checks, from this directory:

```sh
npx tsc --noEmit -p tsconfig.json
npx vitest run          # unit tests use the fake Jev gateway; variants.integration.test.ts needs Chromium
```

`gate2-approval.json` carries the request cap, the maximum total cost, the conservative per-request cost bound and the verified prices. The agent never writes it. The runner counts every network attempt against the cap and stops before a request that could exceed the remaining budget.

## Gate 2 approval file and live commands

The schema, the proposed values with their official sources and the PowerShell commands for a live run are in `.kiro/specs/final-image-opaque-export-experiment/design.md`, section "Gate 2 preparation". The file `gate2-approval.json` is written and signed by a human. It holds numbers and a name, never a key.

## Live run

`live-run.ps1` is the single command for the Gate 2 run, to be run by the human in their own PowerShell session: `powershell -File spike/image-format-benchmark/live-run.ps1`. It refuses to start without `gate2-approval.json`, refuses when a live run already exists, checks the dedicated key's metadata (limit equal to `providerKeyLimitUsd`, no reset, enough remaining credit, not a management key), runs `check-approval`, runs the experiment (preflight first, at most the approved attempts), analyzes, and compares the cost with the provider's own usage figure. It never prints the key.
