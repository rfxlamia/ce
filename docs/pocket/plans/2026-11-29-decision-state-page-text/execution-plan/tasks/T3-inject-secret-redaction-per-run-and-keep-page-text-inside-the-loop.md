# Task T3 — Inject secret redaction per run and keep page text inside the loop

**Phase:** 1
**Depends:** T2
**Source plan:** ../../execution-plan.md

---

### Pocket Packet

### Task 3: Inject secret redaction per run and keep page text inside the loop [depends: T2]

## OBJECTIVE
1. Create `packages/ce/src/run/redact-text.ts`, exporting `makeRedactText(config: EffectiveConfig, env: NodeJS.ProcessEnv | Record<string, string | undefined>): (text: string) => string`. It uses `collectSecretValues(env)`, compiles `config.context?.redact ?? []` with `compileRedactPattern`, and returns `(t) => redact(t, {secrets, configuredPatterns, textKind: 'text'}).text`, as `context/resolve.ts` does.
2. `run/pipeline.ts`: `withDefaults` passes `makeRedactText` to `createBrowserCapability`. Export `withDefaults` as `/** @internal */` for the wiring test.
3. `runtime/capability.ts`: add `makeRedactText?: (config, env) => (text: string) => string` to `BrowserCapabilityDeps`. Call it once in `run()` after reading `config`, and pass `redactText` in `RunLoopInput`.
4. `runtime/loop.ts`: add `redactText?: (text: string) => string` to `RunLoopInput`, pass it to `buildDecisionRequest`, and set `textBlocks: []` in `redactObservation`.
5. Test-support changes:
   - `capability.test.ts`: the fake page gets a `texts` option, so `evaluate` returns `{elements: snapshots, texts}`.
   - `capability.test.ts`: add a state-capturing gateway wrapper that records `request.state` for text requests.
   - `loop.unit.test.ts`: `luFakePage` gets a `texts` option.
6. Add `runtime/layering.test.ts`.

Steps:
1. Write failing test for: a configured pattern and an env secret are redacted (AC14)
   Test file: `packages/ce/src/run/redact-text.test.ts`
   Level: unit
   Test intent: Given a config with `context.redact: ['ORD-\\d{6}']` and env `{OPENROUTER_API_KEY: '<fixed 40-char token>'}` / When `makeRedactText(config, env)` is applied to "Order ORD-123456 placed, key <token>." / Then the result contains neither "ORD-123456" nor the token
   Exercise through: `makeRedactText`
   Test doubles: none (pure)
   Expected RED: the module does not exist
2. Run test, verify FAIL: `cd packages/ce && npx vitest run src/run/redact-text.test.ts`. Implement. Verify PASS. Commit `feat(run): per-run page text redaction for the runtime (#70)`.
3. Write failing test for: `withDefaults` wiring supplies the factory (AC14, wiring)
   Test file: `packages/ce/src/run/pipeline.test.ts`
   Level: unit
   Test intent:
   - Given `vi.mock('../runtime/capability.js')` with a spy wrapping the real `createBrowserCapability`, and env `{OPENROUTER_API_KEY: '<fixed 40-char token>'}`.
   - When `withDefaults({cwd: '/tmp', env})` runs without `capabilities`.
   - Then the spy was called once with deps whose `makeRedactText` is a function.
   - And `makeRedactText({context: {redact: ['ORD-\\d{6}']}} as EffectiveConfig, env)('ORD-123456 <token>')` contains neither "ORD-123456" nor the token.
   Exercise through: `withDefaults` (exported as `/** @internal */`)
   Test doubles: a `vi.mock` spy on `createBrowserCapability` (a collaborator); no browser is launched
   Expected RED: the spy's deps have no `makeRedactText` (and `withDefaults` is not exported)
4. Run test, verify FAIL: `cd packages/ce && npx vitest run src/run/pipeline.test.ts -t "withDefaults"`. Implement: export `withDefaults` as `@internal`; `withDefaults` passes `makeRedactText` into `createBrowserCapability`. Verify PASS. Commit.
5. Write failing test for: the factory is called once per run and its function reaches the state (AC14, capability)
   Test file: `packages/ce/src/runtime/capability.test.ts`
   Level: unit
   Test intent: Given `createBrowserCapability` with a spy `makeRedactText` returning `(t) => t.replace('SECRET', '[redacted]')`, a fake page with `texts: ['Value SECRET here.']`, and the state-capturing scripted gateway / When `run()` executes / Then the spy was called exactly once with the run's `config`, and every captured state contains `- "Value [redacted] here."` and not "SECRET"
   Exercise through: `createBrowserCapability(deps).run(input)`
   Test doubles: the fake page (with a `texts` option), the state-capturing wrapper around `scriptedGateway('done')`, the spy factory
   Expected RED: the dep does not exist, and the state contains "SECRET"
6. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/capability.test.ts -t "makeRedactText"`. Implement steps 3–4 of the OBJECTIVE. Verify PASS. Commit.
7. Write failing test for: without a factory, only fixture redaction applies and the run succeeds (AC22, second sentence)
   Test file: `packages/ce/src/runtime/capability.test.ts`
   Level: unit
   Test intent: Given no `makeRedactText`, fixtures `{pw: 'hunter2'}`, and texts `['Value SECRET hunter2.']` / When `run()` executes / Then the run resolves, and the captured state contains "SECRET" and `[redacted]`, never "hunter2"
   Exercise through: `createBrowserCapability(deps).run(input)`
   Test doubles: as in step 5, without the factory
   Expected RED: before step 6 the `texts` option did not exist. After step 6, record GREEN as characterization, proven by temporarily making the factory required.
8. Run: `cd packages/ce && npx vitest run src/runtime/capability.test.ts -t "no factory"`. Commit.
9. Write failing test for: no page text in published results, on success and on failure (AC21)
   Test file: `packages/ce/src/runtime/loop.unit.test.ts`
   Level: unit
   Test intent:
   - (a) Given `luFakePage({texts: ['Private note.']})` / When `runLoop` completes / Then every `result.observations[*].textBlocks` and `result.steps[*].observation.textBlocks` is `[]` or undefined, and no JSON of the result contains "Private note."
   - (b) Given `luFakePage({texts: ['Private note.'], crashAfterClick: true})` / When `runLoop` rejects with `LoopStageError` / Then `JSON.stringify(error.partial)` does not contain "Private note."
   Exercise through: `runLoop`
   Test doubles: `luFakePage` (with the new `texts` option), the existing fake gateway and clock
   Expected RED: `redactObservation` spreads the source, so "Private note." appears in the published copies
10. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/loop.unit.test.ts -t "AC21"`. Implement `textBlocks: []` in `redactObservation`. Verify PASS. Commit.
11. Write failing test for: layering (AC22, first sentence)
    Test file: `packages/ce/src/runtime/layering.test.ts`
    Level: unit
    Test intent: Given a scanner `valueImportsFromContext(source)` defined in the test / When applied to the fixture string `import { redact } from '../context/redact.js';` / Then it reports one offense. When applied to `import type { X } from '../context/types.js';` / Then it reports none. When applied to every non-test `.ts` in `src/runtime/` / Then the total is zero.
    Exercise through: the scanner over a fixture string and the repo files
    Test doubles: none
    Expected RED: the scanner does not exist yet (the first assertion fails before it is written correctly)
12. Run test, verify FAIL then PASS: `cd packages/ce && npx vitest run src/runtime/layering.test.ts`. Commit.
13. Run `cd packages/ce && npx vitest run --project unit src/run src/runtime` and `npm run typecheck` (repo root). Commit any fixes.

> Test **intent** only, never test source code.

## REFERENCES LOADED
- Spec: design items 3–5; AC14, AC15, AC21, AC22.
- `packages/ce/src/context/resolve.ts` (around lines 301–310): how secrets and patterns are gathered.
- `packages/ce/src/context/redact.ts`: `redact`. `config/secrets.ts`: `collectSecretValues`. `config/redact-pattern.ts`: `compileRedactPattern`. `config/schema.ts`: `context.redact` is `z.array(string)`.
- `packages/ce/src/runtime/capability.ts`: `BrowserCapabilityDeps` (around line 161), `run()` (around lines 203–260).
- `packages/ce/src/runtime/capability.test.ts`: the fake page (around line 56), `scriptedGateway` (around line 102), `GatewayTestSupport`.
- `packages/ce/src/runtime/loop.unit.test.ts`: `luFakePage`, `crashAfterClick` (around lines 33–82 and 431).
- `packages/ce/src/runtime/loop.ts`: `RunLoopInput` (around line 85), `redactObservation` (around line 330).
- `packages/ce/src/run/pipeline.ts`: `withDefaults` (around line 61).

## WHY THIS APPROACH
Complexity: standard
Justification: cross-module wiring of `run/`, capability and loop under a layering constraint, plus test-support extensions.

## SANDWICH CONTEXT
[CRITICAL: runtime/ never value-imports context/; makeRedactText lives in run/ and is injected per run.]
You are implementing T3 for #70.
Spec: docs/pocket/spec/2026-11-29-decision-state-page-text/page-text-in-decision-state.md
Design decision: Option A, with the factory injected per run
Files in scope: run/redact-text.ts, run/redact-text.test.ts, run/pipeline.ts, run/pipeline.test.ts, runtime/capability.ts, runtime/capability.test.ts, runtime/loop.ts, runtime/loop.unit.test.ts, runtime/layering.test.ts
Available after: T2 (`buildDecisionRequest` accepts `redactText`)
Architecture rule: page text must not leave the loop. Published Observations carry `textBlocks: []`. `run.json` and `evidence/` are unchanged.
[RESTATE: runtime/ never value-imports context/; published observations carry no page text.]

## DELIVERABLE
- Given a configured pattern and an env secret, When `makeRedactText` is applied, Then both are removed (AC14)
- Given `withDefaults` without injected capabilities, Then `createBrowserCapability` receives a working `makeRedactText` (AC14 wiring)
- Given an injected factory, When a run executes, Then it is called once and its output reaches the state (AC14)
- Given no factory, Then only fixture redaction applies and the run succeeds (AC22)
- Given a run that succeeds or fails, Then the published results hold no page text (AC21)
- Given `runtime/` sources, Then there is no value import from `context/` (AC22)

Format: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED

## QUALITY BAR
Must-have:
  - Reuse `redact`, `collectSecretValues` and `compileRedactPattern`.
  - The test-support extensions are additive; existing tests are unchanged.
Must-not-have:
  - No change to `evidence/`, the `run.json` schema or `schemas/`.
Open question risks:
  - The `EffectiveConfig` path to `context.redact` differs → read `config/schema.ts` and `config/load.ts`; if unclear, NEEDS_CONTEXT
Red flags:
  - Work outside the listed files → DONE_WITH_CONCERNS

## STOP CONDITIONS
Done when: the T3 tests pass, typecheck is green, and the unit project is green.
Escalate when: the layering cannot be kept without moving redaction code into `runtime/`.
