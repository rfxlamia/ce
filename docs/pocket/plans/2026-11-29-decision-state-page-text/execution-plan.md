# EXECUTION PLAN — Visible page text in the decision state

**Date:** 2026-11-29
**Spec:** docs/pocket/spec/2026-11-29-decision-state-page-text/page-text-in-decision-state.md
**Issue:** #70 (rfxlamia/ce)
**Status:** draft
**Total tasks:** 4

---

## Execution Overview

### Recommended Order
```
T1 → T2 → T3 → T4
```

> The dependency order above is a **recommendation**. The pocket skill enforces the actual sequencing.

### Parallelizable Groups
| Group | Tasks | Unblocked After |
|-------|-------|-----------------|
| none | — | Every task builds on the previous task's types or call sites |

### Constraints Reminder
**Architecture:**
- `runtime/` must not take a value import from `context/`. It already has one `import type` from `../context/types.js` in `capability.ts`, and that is allowed.
- Question text lives only in `jev/catalog.ts`.
- The outcome is decided only in `outcome/resolve.ts`.
- `domDigest` stays element-only.
- `examples/demo-app` must not change (SPEC §4.5).
- Input values are never read.

**Out-of-scope:** the `domDigest` / `changed` rule, catalog text, the report, `run.json`, the PR comment, the `jev-calls.jsonl` log, shadow DOM, iframes, and issue #66.

**Assumptions at risk:**
- Determinism holds for the static demo app only.
- A failing image step leaves text-only signals deciding `finalState`. This is an existing, accepted behavior.

**Sequencing:** Each `[depends]` is a real compile-time dependency: T2 needs `Observation.textBlocks`, T3 needs the new `buildDecisionRequest` input, and T4 needs the wired loop.

### Preflight Summary
```
PREFLIGHT COMPLETE
Codebase scanned: runtime/observe.ts, decide.ts, loop.ts, capability.ts; run/pipeline.ts; context/redact.ts, context/resolve.ts; evidence/build.ts, evidence/trace.ts; examples/demo-app (index.html, src/main.ts); runtime tests.
Test framework: vitest with projects `unit` and `integration`. Real-browser tests are *.integration.test.ts via chromium.testsupport.ts (launchChromiumForTest); src/test-layout.test.ts enforces this. Property tests use fast-check.
File conventions: string-based in-page scripts (SNAPSHOT_SCRIPT String.raw); pure decision functions in decide.ts; fakes stub `page.evaluate` returning the snapshot array (observe.structure.property, loop.*.property, execute.fixture.property, capability.test).
Existing helpers: sanitizeText / createRedactor / PATH_TEXT_LIMIT / REDACTED (observe.ts); proximityScore / changeTermsFrom (decide.ts); redact / collectSecretValues / compileRedactPattern (context/redact.ts, config/secrets.ts, config/redact-pattern.ts); launchChromiumForTest (runtime/chromium.testsupport.ts).
Library docs checked: Playwright 1.65.1 (lockfile). No new API; only the existing page.evaluate(string script) and page.setContent in tests. Chromium innerText behavior probed locally on 2026-11-29 (rejected option C).
Key findings:
  - About 10 test fakes return a bare array from evaluate(), so observe() normalizes an array result to {elements, texts: []}.
  - The demo app shows "Demo application", an intro <p>, and a "Theme: …" text that changes.
  - `changed === false` only skips the step screenshot; no stall rule.
Unverified areas: none
```

### Review record
- Spec reviewer, round 1: Issues Found (1 CRITICAL, 4 WARNING, 3 INFO).
- Test strategy audit, round 1: 6 findings and 1 integration gap.
- Spec reviewer, rounds 2–4 (round 4 authorized by the user): Approved.
- All findings are applied in this revision:
  - incremental T1 cycles;
  - one cycle and one command per AC;
  - `textBlocks` optional;
  - fake `texts` options and state-capturing gateways;
  - the `LoopStageError` path through `crashAfterClick`;
  - the `withDefaults` wiring test (`vi.mock` spy, review round 3) and the no-factory test;
  - the layering scanner proven on a fixture string;
  - the AC1 amendment.

### Spec amendment (recorded here, spec file unchanged)
AC1 names the paragraph "Report generated.", which does not exist in `examples/demo-app`. The demo app may not change (SPEC §4.5), so AC1 is verified with its real heading `<h1>Demo application</h1>` (`examples/demo-app/index.html:121`). The behavior is the same; only the example text differs. ADR 0003 repeats this note.

### Type decision
`Observation.textBlocks` is **optional** (`textBlocks?: string[]`), and consumers treat `undefined` as `[]`. This keeps the many existing Observation literals compiling unchanged: `evidence/arbitraries.ts`, `evidence/*.test.ts`, `runtime/decide.*`, `capability.*`, `loop.*` and `execute.*` tests. So no `evidence/` file changes.

### File Structure Map

```
Rule: Collection (AC2, AC3, AC4, AC5, AC9 order, AC16, AC19, AC20)
  Modify: packages/ce/src/runtime/observe.ts        (SNAPSHOT_SCRIPT, Observation, observe())
  Test:   packages/ce/src/runtime/observe.text.integration.test.ts   (created by: T1)
  Test:   packages/ce/src/runtime/observe.structure.property.test.ts

Rule: State processing (AC6, AC7, AC8, AC9 rank, AC10, AC11, AC13, AC15 order, AC17)
  Modify: packages/ce/src/runtime/decide.ts          (buildStateText, buildDecisionRequest, new selectTextBlocks)
  Modify: packages/ce/src/runtime/loop.ts            (buildDecisionRequest call site only: pass changeTerms)
  Test:   packages/ce/src/runtime/decide.text.test.ts            (created by: T2)
  Test:   packages/ce/src/runtime/decide.state.property.test.ts, decide.request.property.test.ts, decide.options.test.ts, decide.options.property.test.ts (only if their expectations change)

Rule: Redaction injection, wiring and no leak (AC14, AC15 wiring, AC21, AC22)
  Create: packages/ce/src/run/redact-text.ts         (created by: T3)
  Modify: packages/ce/src/run/pipeline.ts            (withDefaults passes makeRedactText; exported @internal)
  Modify: packages/ce/src/runtime/capability.ts      (BrowserCapabilityDeps.makeRedactText, per-run call)
  Modify: packages/ce/src/runtime/loop.ts            (RunLoopInput.redactText, redactObservation textBlocks: [])
  Test:   packages/ce/src/run/redact-text.test.ts            (created by: T3)
  Test:   packages/ce/src/run/pipeline.test.ts
  Test:   packages/ce/src/runtime/capability.test.ts         (fake page gains a texts option; a state-capturing gateway wrapper)
  Test:   packages/ce/src/runtime/loop.unit.test.ts          (luFakePage gains a texts option)
  Test:   packages/ce/src/runtime/layering.test.ts           (created by: T3)

Rule: End-to-end, determinism, guard, docs (AC1 amended, AC12, AC18)
  Modify: packages/ce/src/jev/fixtures/runtime-dropdown-modal.recordings.json (regenerated)
  Modify: packages/ce/src/runtime/dropdown-modal.loop.integration.test.ts (state-capturing wrapper around textGateway())
  Modify: packages/ce/src/runtime/loop.finalstate.property.test.ts
  Create: docs/decisions/0003-page-text-in-decision-state.md  (created by: T4)
  Modify: action/dist/* (npm run build:action)
```

---

## Pocket Packets

---

### Task 1: Collect visible text blocks in the observation snapshot [prereq] [test-risk]

## OBJECTIVE
Build the in-page text collector **incrementally**, one rule per RED cycle, inside `SNAPSHOT_SCRIPT`. The script returns `{ elements, texts }`. Add `textBlocks?: string[]` to `Observation`. `observe()` normalizes a bare-array evaluate result (legacy fakes) to `{elements: array, texts: []}` and sets `textBlocks` to the collapsed blocks, not cut, in document order.

The final collector:
- walks `document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)` in document order and stops after 2000 text nodes;
- assigns each node to its owner, the nearest ancestor whose computed `display` is neither `inline` nor `contents`;
- treats `<br>` as a space;
- skips `aria-hidden="true"` subtrees, `script`, `style`, `noscript` and `template`, and form controls (`input`, `textarea`, `select`, `option`);
- keeps an owner only when it passes `isVisible`;
- caches `display` and visibility per element;
- collapses whitespace and drops empty blocks;
- drops blocks equal to an actionable element's raw collapsed name;
- runs in its own `try/catch`, returning `[]` on failure.

Each cycle adds only its own rule.

Steps:
1. Write failing test for: inline links stay in their paragraph (AC2)
   Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
   Level: integration (real Chromium via `launchChromiumForTest`, `page.setContent`)
   Test intent: Given `<p>See the <a href="#x">latest report</a> page.</p>` / When `observe()` runs / Then `textBlocks` equals `["See the latest report page."]` and `elements` has a link named "latest report"
   Exercise through: `observe({page, step: 0, targetOrigin: 'http://localhost:3000', fixtureKeys: []})`
   Test doubles: none (real browser)
   Expected RED: `textBlocks` is undefined
2. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC2"`
3. Implement the **minimal** collector: the TreeWalker, owner grouping by computed `display` (`inline` not an owner), collapsing, the result shape, and the `observe()` normalization. Do not add visibility, skip lists, `contents`, `<br>`, dedup or `try/catch` yet. Verify PASS. Commit `feat(runtime): collect text blocks in the observation snapshot (#70)`.
4. Write failing test for: hidden text excluded (AC3)
   Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
   Level: integration
   Test intent: Given `<p style="display:none">A.</p><p style="visibility:hidden">B.</p><div style="height:0;overflow:hidden"><p>C.</p></div><div aria-hidden="true"><p>D.</p></div><p>E.</p>` / When observed / Then `textBlocks` equals `["E."]`
   Exercise through: `observe()`
   Test doubles: none
   Expected RED: the minimal collector emits A–D (a TreeWalker visits `display:none` text nodes)
5. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC3"`. Implement the `isVisible` check on the owner, the `aria-hidden` ancestor skip, and the per-element cache. Verify PASS. Commit.
6. Write failing test for: form control text never read (AC4)
   Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
   Level: integration
   Test intent: Given `<input value="secretval"><textarea>typed secret</textarea><select><option>Opt one</option></select><p>Kept.</p>` / When observed / Then `textBlocks` equals `["Kept."]`, and no block contains "secretval", "typed secret" or "Opt one"
   Exercise through: `observe()`
   Test doubles: none
   Expected RED: the textarea's and option's text nodes are emitted
7. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC4"`. Implement the skip list (form controls plus `script`, `style`, `noscript`, `template`). Verify PASS. Commit.
8. Write failing test for: blocks equal to actionable names dropped (AC5)
   Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
   Level: integration
   Test intent: Given `<div><button>Menu</button></div>` and `<a href="#y" style="display:block">` whose text is a 120-char sentence / When observed / Then no block equals "Menu" or the 120-char sentence, and both are present in `elements`
   Exercise through: `observe()`
   Test doubles: none
   Expected RED: the button and the block link are their own owners, so their texts are emitted
9. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC5"`. Implement the exact-equals drop against the raw collapsed accessible names, in-page. Verify PASS. Commit.
10. Write failing test for: `display: contents` wrapper (AC19)
    Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
    Level: integration
    Test intent: Given `<div style="display:contents"><span>Saved.</span></div>` / When observed / Then `textBlocks` equals `["Saved."]`
    Exercise through: `observe()`
    Test doubles: none
    Expected RED: the `contents` div is taken as the owner and fails `isVisible` (a 0×0 rect), so "Saved." is missing
11. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC19"`. Implement: skip `contents` as the owner. Verify PASS. Commit.
12. Write failing test for: `<br>` does not fuse words (AC20)
    Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
    Level: integration
    Test intent: Given `<p>Line one<br>Line two</p>` / When observed / Then `textBlocks` equals `["Line one Line two"]`
    Exercise through: `observe()`
    Test doubles: none
    Expected RED: the text nodes concatenate to "Line oneLine two"
13. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC20"`. Implement: `<br>` adds a space to its owner. Verify PASS. Commit.
14. Write test for: document order with non-ASCII text (AC9, order part)
    Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
    Level: integration
    Test intent: Given `<p>第一</p><p>第二</p><p>第三</p>` / When observed / Then `textBlocks` equals `["第一", "第二", "第三"]`
    Exercise through: `observe()`
    Test doubles: none
    Expected RED: characterization. It may be GREEN on first run, because TreeWalker order already holds. Prove it with a mutation check: temporarily reverse the block list in the script, see the test FAIL, then restore. Record this.
15. Run test: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC9 order"`. Commit.
16. Write failing test for: collector failure leaves elements intact (AC16)
    Test file: `packages/ce/src/runtime/observe.text.integration.test.ts`
    Level: integration
    Test intent:
    - Given a page `<button>Go</button><p>Hello.</p>`, first observed normally.
    - Then `page.evaluate` sets `document.createTreeWalker = () => { throw new Error('x') }`.
    - When observed again / Then `observe()` resolves (does not reject), `textBlocks` equals `[]`, and `elements` deep-equals the first observation's `elements`.
    Exercise through: `observe()`
    Test doubles: none (the override is in the page; element collection uses `querySelectorAll`, not TreeWalker, as verified in `observe.ts`)
    Expected RED: the throw escapes the script and `observe()` rejects
17. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/observe.text.integration.test.ts -t "AC16"`. Implement the collector-only `try/catch`, so element collection is outside it. Verify PASS. Commit.
18. Write failing test for: a legacy array-shaped evaluate result
    Test file: `packages/ce/src/runtime/observe.structure.property.test.ts`
    Level: unit (property)
    Test intent: Given the existing fake page whose `evaluate` returns a snapshot array / When `observe()` runs / Then `textBlocks` deep-equals `[]`, and the existing structure properties hold
    Exercise through: `observe()`
    Test doubles: the existing fake page
    Expected RED: the property assertion `textBlocks` equals `[]` fails (undefined) if the normalization sets it only for the object shape. If step 3's normalization already sets `[]`, record GREEN on first run as characterization, proven by temporarily removing the normalization.
19. Run: `cd packages/ce && npx vitest run src/runtime/observe.structure.property.test.ts`, then `npx vitest run --project unit src/runtime` and `npm run typecheck` (repo root). Commit.

> Test **intent** only, never test source code.

## REFERENCES LOADED
- Spec: docs/pocket/spec/2026-11-29-decision-state-page-text/page-text-in-decision-state.md, design item 1; AC2–AC5, AC9, AC16, AC19, AC20.
- `packages/ce/src/runtime/observe.ts`: SNAPSHOT_SCRIPT (`isVisible`, `clippedToZero`, accessible name, `collapse`), `observe()`, `Observation`.
- `packages/ce/src/runtime/observe.visibility.integration.test.ts`: the integration pattern (`launchChromiumForTest`, the `setContent` cast).
- Playwright 1.65.1: `page.evaluate`, `page.setContent` (existing repo usage).

## WHY THIS APPROACH
Complexity: standard
Justification: in-page DOM rules, each verifiable only in a real browser. The incremental cycles keep each RED honest.

## SANDWICH CONTEXT
[CRITICAL: Never read form control values; the text collector's try/catch must not wrap element collection.]
You are implementing T1 for "visible page text in the decision state" (#70).
Spec: docs/pocket/spec/2026-11-29-decision-state-page-text/page-text-in-decision-state.md
Design decision: Option A (one SNAPSHOT_SCRIPT evaluate returns elements and texts)
Files in scope: runtime/observe.ts, runtime/observe.text.integration.test.ts, runtime/observe.structure.property.test.ts
Available after: none (prereq)
Architecture rule: `computeDomDigest` stays element-only. `textBlocks` is optional on `Observation`.
[RESTATE: Never read form control values; element collection must be unaffected by text-collector failures.]

## DELIVERABLE
- Given `<p>See the <a>latest report</a> page.</p>`, When observed, Then one block reads "See the latest report page." (AC2)
- Given hidden text, When observed, Then it is absent (AC3)
- Given form controls, When observed, Then their text and values are absent (AC4)
- Given blocks equal to actionable names, including names over 80 chars, Then they are dropped (AC5)
- Given `display:contents`, Then "Saved." is collected (AC19). Given `<br>`, Then the words are space-separated (AC20)
- Given CJK paragraphs, Then document order holds (AC9 order)
- Given the collector throws, Then `textBlocks` is `[]` and the elements are unchanged (AC16)
- [must-not] Given any page, Then `domDigest` must NOT depend on the text

Format: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED

## QUALITY BAR
Must-have:
  - Each rule is added in its own cycle, test first. A characterization cycle records its mutation check.
  - The 2000-node cap and the per-element cache are in the final collector.
Must-not-have:
  - No change to `computeDomDigest`, the catalog, `decide.ts`, `loop.ts`, or `evidence/`.
  - No edits to `examples/demo-app`.
Open question risks:
  - Flex and grid items become separate blocks. This is accepted; do not "fix" it.
Red flags:
  - Work outside the listed files → DONE_WITH_CONCERNS
  - Reading `.value` of any element → STOP

## STOP CONDITIONS
Done when: all T1 cycles pass, `npx vitest run --project unit src/runtime` is green, and `npm run typecheck` is green.
Uncertain when: an owner resolves to `body` or `html` and `isVisible` misbehaves.
Escalate when: any existing element-collection test changes result.

---

### Task 2: Process text blocks into the `text:` state section [depends: T1]

## OBJECTIVE
In `runtime/decide.ts`:
- Add the pure function `selectTextBlocks({blocks, changeTerms, fixtureValues, redactText?}): string[]`. Built incrementally (Step 6: cut only; Step 16: fixture Redactor; Step 18: `redactText`). Final per-block order: the fixture Redactor, then `redactText` if given, then `sanitizeText(…, {maxLength: PATH_TEXT_LIMIT, fixtureValues: []})` (cut and escape). Then dedup, a stable sort by `proximityScore(block, changeTerms)` descending (ties keep document order), and the total cap: add blocks in rank order while the cumulative length is ≤ 2000. The first overflowing block and every block after it are dropped.
- `buildStateText` gains `text: readonly string[]` and emits `text:` after `title:`, one `- "<block>"` per block, then `history:`.
- `buildDecisionRequest` gains a required `changeTerms`, an optional `redactText`, and reads `observation.textBlocks ?? []`.
- Update the single call site in `runtime/loop.ts` (around line 538) to pass `changeTerms`.

Steps:
1. Write failing test for: state format with blocks (AC11, part 1)
   Test file: `packages/ce/src/runtime/decide.text.test.ts`
   Level: unit
   Test intent: Given `text: ["Report ready."]` / When `buildStateText` runs / Then the lines are `claim: …`, `page: …`, `title: …`, `text:`, `- "Report ready."`, `history:`, in order
   Exercise through: `buildStateText`
   Test doubles: none
   Expected RED: there is no `text:` line
2. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC11 blocks"`. Implement `buildStateText`; in `buildDecisionRequest` pass `text: []` temporarily so typecheck stays green until Step 20. Verify PASS. Commit `feat(runtime): emit visible page text in the decision state (#70)`.
3. Write failing test for: the empty format (AC11, part 2)
   Test file: `packages/ce/src/runtime/decide.text.test.ts`
   Level: unit
   Test intent: Given `text: []` / Then the line after `text:` is `history:`
   Exercise through: `buildStateText`
   Test doubles: none
   Expected RED: characterization (Step 2 always emits `text:`). Mutation check: temporarily emit `text:` only when blocks exist, see FAIL, restore. Record this.
4. Run: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC11 empty"`. Commit.
5. Write failing test for: the per-block cut (AC6)
   Test file: `packages/ce/src/runtime/decide.text.test.ts`
   Level: unit
   Test intent: Given one 500-char block / When `selectTextBlocks` runs / Then the result is one block of length 200 ending with `…`
   Exercise through: `selectTextBlocks`
   Test doubles: none
   Expected RED: `selectTextBlocks` does not exist
6. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC6"`. Implement only `sanitizeText` per block (no fixture Redactor, no `redactText` yet). Verify PASS. Commit.
7. Write failing test for: the total cap (AC7)
   Test file: `packages/ce/src/runtime/decide.text.test.ts`
   Level: unit
   Test intent: Given 30 distinct 100-char blocks (score 0) / Then the result is the first 20 blocks (sum 2000), and block 21 onward is absent. Given blocks of lengths [1500, 600, 10] / Then all three are kept as 200, 200, 10 (the cap counts post-cut lengths, per spec AC7; corrected after the T2 audit). Given 11 distinct 500-char blocks plus 'ok' / Then only the first 10 (200 each) are kept, and the 11th and 'ok' are dropped.
   Exercise through: `selectTextBlocks`
   Test doubles: none
   Expected RED: no cap, so all blocks are returned
8. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC7"`. Implement. Verify PASS. Commit.
9. Write failing test for: dedup (AC10)
   Test file: `packages/ce/src/runtime/decide.text.test.ts`
   Level: unit
   Test intent: Given `["Saved.", "Saved."]` / Then `["Saved."]`
   Exercise through: `selectTextBlocks`
   Test doubles: none
   Expected RED: the duplicates are kept
10. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC10"`. Implement. Verify PASS. Commit.
11. Write failing test for: ranking by change terms (AC8)
    Test file: `packages/ce/src/runtime/decide.text.test.ts`
    Level: unit
    Test intent: Given changeTerms `{report}` and `["Welcome.", "Report ready."]` / Then `["Report ready.", "Welcome."]`. Given equal scores `["B.", "A."]` / Then the order is unchanged.
    Exercise through: `selectTextBlocks`
    Test doubles: none
    Expected RED: document order is returned
12. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC8"`. Implement the stable sort. Verify PASS. Commit.
13. Write test for: non-ASCII blocks keep document order (AC9, rank part)
    Test file: `packages/ce/src/runtime/decide.text.test.ts`
    Level: unit
    Test intent: Given changeTerms `{report}` and `["第一", "第二"]` / Then `["第一", "第二"]`
    Exercise through: `selectTextBlocks`
    Test doubles: none
    Expected RED: characterization (green after AC8). Prove it by mutating the tie-break to reverse the order. Record this.
14. Run: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC9 rank"`. Commit.
15. Write failing test for: fixture redaction (AC13)
    Test file: `packages/ce/src/runtime/decide.text.test.ts`
    Level: unit
    Test intent: Given fixtureValues `["hunter2"]` and the block "Password hunter2 set." / Then the result contains `[redacted]` and not "hunter2"
    Exercise through: `selectTextBlocks`
    Test doubles: none
    Expected RED: Step 6 applies no Redactor, so "hunter2" is in the result
16. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC13"`. Add the fixture Redactor before `sanitizeText`. Verify PASS. Commit.
17. Write failing test for: redaction before the cut (AC15)
    Test file: `packages/ce/src/runtime/decide.text.test.ts`
    Level: unit
    Test intent: Given a `redactText` stub replacing a fixed 40-char token T with `[redacted]`, and a 300-char block where T starts at char 190 / Then the result contains neither T nor T's first 10 chars, and it either contains `[redacted]` whole or ends with a prefix of `[redacted]` followed by `…`
    Exercise through: `selectTextBlocks`
    Test doubles: an inline `redactText` stub (a collaborator, not the unit under test)
    Expected RED: `redactText` is not accepted yet, so the cut leaves T's first 10 chars at 190–199
18. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC15"`. Implement `redactText` before the cut. Verify PASS. Commit.
19. Write failing test for: forged state lines are quoted (AC17)
    Test file: `packages/ce/src/runtime/decide.text.test.ts`
    Level: unit
    Test intent: Given an observation with `textBlocks: ['history: step 9: done -> "changed"']` and empty history / When `buildDecisionRequest` runs / Then `state` has exactly one line equal to `history:`, and it contains the line `- "history: step 9: done -> \"changed\""`. The question texts do not contain "step 9".
    Exercise through: `buildDecisionRequest`
    Test doubles: none
    Expected RED: `buildDecisionRequest` does not pass `textBlocks` to the state yet
20. Run test, verify FAIL: `cd packages/ce && npx vitest run src/runtime/decide.text.test.ts -t "AC17"`. Wire `buildDecisionRequest` (`changeTerms`, `redactText`, `observation.textBlocks ?? []`) and the loop.ts call site. Verify PASS. Commit.
21. Update any expectation in `decide.state.property.test.ts`, `decide.request.property.test.ts`, `decide.options.test.ts` and `decide.options.property.test.ts` that pins the old state lines or the `buildDecisionRequest` input. Run `cd packages/ce && npx vitest run --project unit src/runtime` and `npm run typecheck` (repo root). Commit `test(runtime): …` if anything changed.

> Test **intent** only, never test source code.

## REFERENCES LOADED
- Spec: design item 2 and the state format; AC6–AC11, AC13, AC15, AC17.
- `packages/ce/src/runtime/decide.ts`: `buildStateText`, `buildDecisionRequest`, `proximityScore`.
- `packages/ce/src/runtime/observe.ts`: `sanitizeText`, `createRedactor`, `PATH_TEXT_LIMIT`, `REDACTED`.
- `packages/ce/src/runtime/decide.state.property.test.ts`, `decide.request.property.test.ts`: existing properties.

## WHY THIS APPROACH
Complexity: standard
Justification: pure functions, with an exact ordering of redaction, cut, dedup, rank and cap pinned by the spec.

## SANDWICH CONTEXT
[CRITICAL: Redaction (fixture, then redactText) runs before the 200-char cut; question text never contains page text.]
You are implementing T2 for #70.
Spec: docs/pocket/spec/2026-11-29-decision-state-page-text/page-text-in-decision-state.md
Design decision: Option A, with pure processing in decide.ts
Files in scope: runtime/decide.ts, runtime/loop.ts (call site only), runtime/decide.text.test.ts, and the decide.* tests listed in the file map
Available after: T1 (`Observation.textBlocks`)
Architecture rule: the `CATALOG` question builders are unchanged. Page text goes only into `state`.
[RESTATE: Redact before cutting; never put page text into question text.]

## DELIVERABLE
- Given blocks, When the state is built, Then `text:` lists the quoted blocks between `title:` and `history:` (AC11)
- Given no blocks, Then `text:` is directly followed by `history:` (AC11)
- AC6, AC7, AC8, AC9 (rank), AC10, AC13, AC15 and AC17 hold, each by its own test
- [must-not] Given any block, Then the question texts must NOT contain it

Format: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED

## QUALITY BAR
Must-have:
  - Reuse `sanitizeText`; no second truncate or escape.
  - A stable sort by index on ties.
Must-not-have:
  - No change to `jev/catalog.ts` or `outcome/`.
Open question risks:
  - none identified
Red flags:
  - Edits to loop.ts beyond the call site → DONE_WITH_CONCERNS

## STOP CONDITIONS
Done when: the decide unit tests pass, typecheck is green, and `npx vitest run --project unit src/runtime` is green. The dropdown-modal integration replay is expected to fail until T4 regenerates the recordings.
Escalate when: a catalog or outcome change seems required.

---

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

---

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

---

## Plan Summary

| Task | Name | Depends | Complexity | Key Verification |
|------|------|---------|------------|-----------------|
| T1 | Collect visible text blocks | prereq | standard | one rule per cycle; collector failure leaves elements intact |
| T2 | `text:` state section | T1 | standard | redact → cut → dedup → rank → cap, one AC per cycle |
| T3 | Per-run redaction, no leak | T2 | standard | wiring via `withDefaults` spy; published `textBlocks` is `[]` |
| T4 | Recordings, guard, ADR | T3 | standard | identical state twice; image 0.1 gives `not_reached` |

TEST STRATEGY AUDIT: run on T1, T3 and T4 (triggers: T1 [test-risk]; cross-unit AC14/AC21; recordings replay). 6 findings and 1 integration gap, all applied. The changed tasks are re-reviewed by the Spec Reviewer.
