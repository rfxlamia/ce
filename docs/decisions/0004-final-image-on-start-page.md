# 0004. Final image on the start page

## Status

Accepted

## Context

The final screenshot is the only image sent to Jev. The loop used to take it on the last page it reached. A click can leave the page that holds the Change: on the #68 run, step 0 was `/ce/` and the next step answered `done` on the placeholder `/ce/evidence/latest/`. The final image then showed the placeholder.

The Kiro spec `observe-decide-execute-loop` is not edited. This ADR records where the code now differs from it.

## Decision

Before the final screenshot, the loop may reload the page it started on (step 0). It does that only when all of the following hold:

- the stop reason is not `reached` or `aborted`, the run has not been aborted, and time remains;
- step 0 and the last decided step both have a `state_reached_dom` score, and the last score is strictly lower;
- the current page is still on the Target_Origin and its URL is not step 0's URL;
- the last observation was decided. A stop such as `max-steps`, where that page was never scored, does not reload.

Only step 0 is replayed. Step 0 is a fresh load of the target route, so `goto` of that URL reproduces it. A later step can be a SPA view, a modal, or form state that a reload does not reproduce.

The reload uses the same origin guard as a decided `goto`. If it times out or the guard blocks an off-origin redirect, the loop does not throw. It logs one refusal, `final page: return to step 0 failed`, and takes the screenshot on the page that is still loaded (`return-failed`). If the run is aborted while the reload is in flight, there is no screenshot and the reason stays `last`.

After a reload that succeeds, the loop compares the new DOM digest with step 0's. An equal digest is `start-page`. A different digest is `return-mismatch`: the screenshot is still taken there, and the record says the page may not be the one step 0 saw.

`run.json` `runtime.finalPage` is `{ step, reason }`. `reason` is `last`, `start-page`, `return-mismatch`, or `return-failed`. `step` is 0 for `start-page` and `return-mismatch`, otherwise the last observation's step (including `return-failed`, where the reload failed and the last page is still loaded). The file stays `step-<last>-final.png`. No new Jev request is sent, and no question text changes. The raw start URL stays in loop memory. It is not added to the published result.

### Divergence from the Kiro spec `observe-decide-execute-loop`

- Requirement 8.5 takes the final screenshot on the last page. The loop now reloads step 0 first when that page scored strictly better.
- Requirement 10.9 still sends one Final_Image_Request, and still skips it when there is no screenshot. The image may show step 0 rather than the last page. `runtime.finalPage` says which.

## Consequences

- A tie, a better last page, a `reached` stop, an abort, a spent budget, or an unscored last page keeps the old behavior: the screenshot stays on the last page (`reason: 'last'`).
- `return-mismatch` still sends the final image. The digest check reports that the reloaded page is not step 0's DOM. It does not withhold the image.
- Leaving the Target_Origin and then stopping with `give_up` still takes no screenshot and sends no image.
- The screenshot file name does not change when the loop goes back. Readers use `runtime.finalPage.step` to see which page the image shows.
