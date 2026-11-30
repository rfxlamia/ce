# 0009. The final image signal decides the final state

## Status

Accepted

## Context

Issue #66 item 3: in `finish()` (`packages/ce/src/runtime/loop.ts`), a successful Final_Image_Request sets `finalState` on its own. The text signals (State_Reached_DOM at or above the Reached_Threshold on any step, or a `done` answer) are used only when the image request fails. The issue asked which signal wins when they disagree, for example DOM `state_reached` says reached and the image says not reached.

This is the behavior the Kiro spec `observe-decide-execute-loop` already requires (Requirement 10 criteria 5 and 6). The code does not diverge from the spec. This ADR records the maintainer decision (D2) to keep it, and why.

## Decision

The image signal wins. When the Final_Image_Request succeeds and returns `state_reached`, `finalState` is `reached` when that probability is at least the Reached_Threshold (0.7), and `not_reached` otherwise. The text signals decide only when the image request fails or returns no `state_reached`. There is no combining rule such as an average, a maximum, or a vote.

Reasons:

- The final screenshot is the Evidence a reviewer looks at. A `reached` verdict that the screenshot does not support would make the report claim more than it shows (SPEC 1.1: Evidence must be inspectable).
- The text signals come from step states, which can describe a page the final screenshot does not show. The known case is the #68 run, where the loop answered `done` on a page other than the changed page. ADR 0004 now replays the start page for the final capture in that case, which removes the main source of disagreement.
- One deterministic rule keeps the decision in code and easy to test. Jev still only chooses; it does not combine.

## Consequences

- A run where DOM `state_reached` says reached and the image says not reached ends `not_reached`. Both values stay in `run.json` (`finalImage.signals.stateReachedDom`, the last DOM score the loop recorded, and `finalImage.signals.stateReached`, the image score), so a reader can see the disagreement.
- A Change whose state is visible in the DOM text but not in the screenshot (for example text below the captured area, or text that only screen readers expose) can end `not_reached`. The full-page final screenshot from #64 reduces the first case.
- The outcome is unaffected: `finalState` does not decide `SKIPPED`, `EVIDENCED`, `UNSUPPORTED`, or `ERROR`; `outcome/resolve.ts` still does. It does affect the exit code: when `output.fail-on` includes `evidenced-not-reached`, an `EVIDENCED` run whose image says not reached exits 3 (`outcome/exit-code.ts`).
- Revisit this decision if eval data shows the image signal is systematically wrong where the DOM signal is right.
