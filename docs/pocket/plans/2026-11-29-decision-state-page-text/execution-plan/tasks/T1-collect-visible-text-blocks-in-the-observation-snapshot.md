# Task T1 — Collect visible text blocks in the observation snapshot

**Phase:** 1
**Depends:** none
**Source plan:** ../../execution-plan.md

---

### Pocket Packet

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
