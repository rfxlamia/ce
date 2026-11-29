# Task T4 — Regenerate recordings, prove determinism and the image guard, record ADR 0003

**Phase:** 1
**Depends:** T3
**Source plan:** ../../execution-plan.md

---

### Pocket Packet

### Task 4: Regenerate recordings, prove determinism and the image guard, record ADR 0003 [depends: T3]

## OBJECTIVE
1. In `runtime/dropdown-modal.loop.integration.test.ts`, wrap the gateway returned by `textGateway()` in a state-capturing wrapper (records `request.state` per text request), so the scenario exposes its state sequence.
2. Regenerate `jev/fixtures/runtime-dropdown-modal.recordings.json` with `CE_RECORD_FIXTURES=1 npx vitest run src/runtime/dropdown-modal.loop.integration.test.ts`. This uses the scripted decider only; no real Jev.
3. Add the AC18 characterization to `loop.finalstate.property.test.ts`.
4. Write ADR `docs/decisions/0003-page-text-in-decision-state.md`. It records:
   - the divergences from Kiro Req 3.9 and Req 1.9;
   - why Req 1.8 is unaffected;
   - the known limits: text-only changes are `unchanged` with no step screenshot; semantic injection is bounded by the final image and falls back to text signals on an image failure; dynamic text; flex and grid items become separate blocks;
   - the cost bound;
   - the AC1 amendment.
5. Rebuild `action/dist` with `npm run build:action`.

Steps:
1. Write failing test for: demo-app text in the state (AC1, amended)
   Test file: `packages/ce/src/runtime/dropdown-modal.loop.integration.test.ts`
   Level: integration (demo app with real Chromium, recordings replay)
   Test intent: Given the THEME_CLAIM scenario with the state-capturing wrapper / When `runScenario` runs / Then the first captured state contains the line `text:` and the line `- "Demo application"`
   Exercise through: `runScenario`
   Test doubles: the recordings replay (FakeJevGateway) inside `textGateway()`, wrapped by the capture
   Expected RED: replay throws `NoRecording`, because T2 and T3 changed every state hash. This proves the old recordings no longer match the new state.
2. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/dropdown-modal.loop.integration.test.ts -t "AC1"`
3. Regenerate the recordings (OBJECTIVE 2). Verify PASS. Also run `npx vitest run src/run/pipeline.e2e.test.ts src/run/pipeline.bundle.integration.test.ts`, the other consumers. Commit `test(runtime): regenerate dropdown-modal recordings with page text (#70)`.
4. Write test for: the state is identical across two runs (AC12)
   Test file: `packages/ce/src/runtime/dropdown-modal.loop.integration.test.ts`
   Level: integration
   Test intent: Given THEME_CLAIM / When `runScenario` is called twice in one test (each opens a new page; the build is shared via `beforeAll`) / Then the two captured state sequences are deep-equal and non-empty
   Exercise through: `runScenario`, twice
   Test doubles: the replay, wrapped by the capture
   Expected RED: characterization. Replay already fails on any state drift, so prove it with a mutation check: temporarily append `Date.now()` to one block in `selectTextBlocks`, see FAIL, then restore. Record this.
5. Run: `cd packages/ce && npx vitest run src/runtime/dropdown-modal.loop.integration.test.ts -t "AC12"`. Commit.
6. Write test for: the final image overrides a text-driven reach (AC18)
   Test file: `packages/ce/src/runtime/loop.finalstate.property.test.ts`
   Level: unit (property)
   Test intent: Given a fake page whose texts repeat the claim words, a fake gateway answering `state_reached_dom` 0.8 at step 0, and a final image answering `stateReached` 0.1 / When the loop finishes / Then `finalState` is `not_reached`
   Exercise through: `runLoop`
   Test doubles: the existing `loop.finalstate` fake page, extended to return the object shape `{elements, texts}` (additive option; the texts only document that page text cannot override the image), the fake gateway, the clock
   Expected RED: characterization of the existing guard. Prove it by mutation: temporarily skip the image override in `finish()`, see FAIL, then restore. Record this.
7. Run: `cd packages/ce && npx vitest run src/runtime/loop.finalstate.property.test.ts`. Commit `test(runtime): …`.
8. Write ADR 0003, run `npm run build:action`, then run `make check` from the repo root. Commit `docs(adr): page text in the decision state (#70)` and `chore(action): rebuild dist (#70)`.

> Test **intent** only, never test source code.

## REFERENCES LOADED
- Spec: AC1 (amended, see "Spec amendment"), AC12, AC18, "Known limits and risks", "Divergence".
- `packages/ce/src/runtime/dropdown-modal.loop.integration.test.ts`: `textGateway()` (around line 185), `runScenario` (around line 202), `beforeAll` build, `TIMEOUT`.
- `packages/ce/src/jev/fake.ts`: replay keyed by `stateHash`.
- `packages/ce/src/runtime/gateway.testsupport.ts`: `RecordedRequest` holds no state text, hence the wrapper.
- `examples/demo-app/index.html:121`: `<h1>Demo application</h1>`.
- `docs/decisions/0001-…` and `0002-…`: ADR format.

## WHY THIS APPROACH
Complexity: standard
Justification: fixture regeneration across three consumers, two characterization proofs, and the documentation of divergences.

## SANDWICH CONTEXT
[CRITICAL: Tests never call the real Jev API; recordings come from the scripted decider only.]
You are implementing T4 for #70.
Spec: docs/pocket/spec/2026-11-29-decision-state-page-text/page-text-in-decision-state.md
Design decision: Option A
Files in scope: jev/fixtures/runtime-dropdown-modal.recordings.json, runtime/dropdown-modal.loop.integration.test.ts, runtime/loop.finalstate.property.test.ts, docs/decisions/0003-page-text-in-decision-state.md, action/dist/*
Available after: T3
Architecture rule: `examples/demo-app`, `.kiro/` and `docs/journal/` are never edited.
[RESTATE: No real Jev calls; no demo-app or Kiro spec edits.]

## DELIVERABLE
- Given the demo app, When the state is built, Then it contains `- "Demo application"` (AC1, amended)
- Given two runs of the scenario, Then the state sequences are identical (AC12)
- Given a text-driven 0.8 and a final image of 0.1, Then `finalState` is `not_reached` (AC18)
- ADR 0003 records the divergences, the known limits and the AC1 amendment

Format: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED

## QUALITY BAR
Must-have:
  - `make check` is green (typecheck, all tests including integration, smoke-pack).
  - `action/dist` is rebuilt and committed.
  - With `CE_RECORD_FIXTURES=1`, the scripted decider is used for every run.
Must-not-have:
  - No change to the `recordings.json` `runtime.*` entries (`fake.test.ts`).
  - No GitHub issue is created; the follow-up for text-only changes is proposed to the user only.
Open question risks:
  - The demo "Theme: …" text changes after an interaction. That is deterministic per scenario.
Red flags:
  - Any real network call to Jev → STOP

## STOP CONDITIONS
Done when: AC1, AC12 and AC18 pass, and `make check` is green.
Escalate when: replay differs between two runs.
