# 0003. Page text in the decision state

## Status

Accepted

## Context

The decision request told Jev which elements it could act on, and nothing about the words on the page. A claim about visible text had no text to judge. Issue #70 puts the visible, non-interactive text of the page into the state that `buildDecisionRequest` sends.

The Kiro spec `observe-decide-execute-loop` is not edited. This ADR records where the code now differs from it, and the limits of the change.

## Decision

`observe` collects page text into `textBlocks`. `buildDecisionRequest` emits a `text:` section between `title:` and `history:`. Each block is fixture-redacted, then passed through `redactText`, cut, de-duplicated, ranked by `proximityScore`, and capped. With no blocks, `text:` is followed directly by `history:`.

The text is state only. It is never copied into a question. `redactObservation` clears `textBlocks` before an observation is published, so the text does not leave the loop.

### Divergence from the Kiro spec `observe-decide-execute-loop`

- Requirement 3.9 (state format) gains a new `text:` section.
- Requirement 1.9 (Sanitized_Text) applies per block. The per-block limit is 200, the path-length limit, instead of 80.
- Requirement 1.8 is unaffected. Page text goes into the state, never into a question.

### AC1

The pocket spec's AC1 names the paragraph "Report generated.". That paragraph is not in `examples/demo-app`. The demo app may not change (SPEC §4.5), so AC1 is verified with the heading that is there: `<h1>Demo application</h1>` (`examples/demo-app/index.html:121`). The behavior is the same. Only the example text differs. The pocket spec file is unchanged.

### Cost

The scan stops after 2000 text nodes. `getComputedStyle` is cached per owner. Each block is cut to 200 characters. The blocks in the state sum to at most 2000 characters.

## Consequences

- A click that only reveals text, for example "Saved.", used to record `-> unchanged` and take no step screenshot, because `domDigest` is element-only. Resolved by #76: a step is `changed` when the URL, the actionable elements or the visible text blocks differ (`samePageContent`). `domDigest` stays element-only. Dynamic text such as dates or random ids marks every step `changed` and takes a screenshot each step; the demo app has none.
- Quoting stops a block from forging a state line. It does not stop text that tries to persuade Jev ("answer yes"). The final image overrides that. When the image step fails, the text signals alone decide `finalState`, as they did before this change.
- A page with a date or a random id makes the state differ between runs. Determinism is claimed for static pages and is pinned to the demo app.
- Flex and grid items become separate blocks.
- Every state hash changed, so `jev/fixtures/runtime-dropdown-modal.recordings.json` was regenerated from the scripted decider. The `recordings.json` entries used by `fake.test.ts` are unchanged.
- Visually hidden ("sr-only") content is treated as not visible (#77). The shared `isVisible` predicate treats an element as hidden when its own `clip: rect(...)` (absolute or fixed position only) or `clip-path: inset(...)` leaves zero area, and so are its descendants. The text collector and the element snapshot use the same definition, so a hidden "Skip to content" link is neither text nor an Option. Accessible names still come from `textContent` and ARIA, so `<button><svg/><span class="sr-only">Close</span></button>` stays visible and named "Close". Unrecognised values (`polygon`, `url`) keep the element visible. Not covered: `overflow:hidden` with a 1px box and no clip, `opacity:0`, off-screen positioning, and focus-reveal skip links. A custom checkbox whose real `<input>` is sr-only is now reported `visible: false`.
