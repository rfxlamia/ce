# 0010. Stop the loop on a repeated no-progress action

## Status

Accepted

## Context

Issue #66 item 1: on #63 the loop clicked the same link four times. Each click led to a page with the same title and the same actionable elements; only the URL nested deeper. The loop treated that as progress because history used digest-or-URL.

The Kiro spec `observe-decide-execute-loop` is not edited. This ADR records where the code now differs from it. Maintainer agreement (D2) is given.

## Decision

The loop stops with a new `StopReason` `no-progress` on the second no-progress execution of the same action. `fill` is never counted. The reaction is to stop, not to exclude the option.

Action key, built from the Observation the action was decided on (the pre-action Observation):

- `click` → `click:` plus the target element's `locator`. If the element is not found, the action is not counted.
- `goto` → `goto:` plus `action.url`.
- `fill`, `done`, `give_up` → never counted.

A no-progress execution is a successful on-origin action (`outcome !== 'timeout'` and not a give-up) after which the page did not change: the next Observation's `domDigest` equals the pre-action Observation's `domDigest` and its `textBlocks` equal the pre-action `textBlocks` (local unredacted values, element-wise; missing `textBlocks` is `[]`). URL and title are ignored. That is the #63 case. Including `textBlocks` means a click that only changes text (a counter, "Saved.") counts as progress (ADR 0003 notes `domDigest` is element-only).

The comparison lives in the exported helper `samePageContent` in `runtime/loop.ts`. Counts are per action key over the whole run (`Map<string, number>`), not consecutive. The hit is computed after the next Observation is observed and acted on at the end of the iteration, after `observations.push(publish(next)); observation = next; currentStep = nextStep;`. History and screenshots still use the existing `changed` (digest or URL).

Detection runs at the end of an iteration, before the top-of-loop budget checks. If the second no-progress execution is also the `maxSteps`-th action, the stop reason is `no-progress`.

The threshold is `NO_PROGRESS_REPEAT_LIMIT = 2` in `runtime/constants.ts`, next to `REACHED_THRESHOLD`. There is no config key.

`no-progress` takes the same `finish()` path as `max-steps`: text signals give `finalState`, the final capture and the Final_Image_Request run, `endedWithDone` stays false. Because `currentStep` advanced past `lastDecidedStep`, `shouldReplay` returns false (`loop.ts`, `lastDecidedStep !== currentStep`), exactly as after `max-steps` today.

The loop still does not decide the Outcome. No change in `outcome/`.

### Divergence from the Kiro spec `observe-decide-execute-loop`

The spec file is not edited. The stale text remains at:

- `.kiro/specs/observe-decide-execute-loop/requirements.md:152` (Loop_Result stop-reason list)
- `.kiro/specs/observe-decide-execute-loop/requirements.md:293-298` (Requirement 9; criterion 6 at :298 names only Max_Steps and the time budget)
- `.kiro/specs/observe-decide-execute-loop/design.md:31` (state diagram)
- `.kiro/specs/observe-decide-execute-loop/design.md:227` (`StopReason` type)
- `.kiro/specs/observe-decide-execute-loop/design.md:266` (stop conditions)
- `.kiro/specs/observe-decide-execute-loop/design.md:432` (budget property)

`StopReason` gains `no-progress`. `schemas/run.schema.json` adds the value to the stop-reason enum.

## Consequences

- A legitimate action whose effect shows in neither the actionable elements nor the page text (for example only the title or URL changes), repeated twice, stops the loop (accepted false positive).
- An A, B, A, B cycle stops on the second A, counted across the whole run, not consecutive, if both A runs made no progress.
- A click whose target is not in the decided Observation is not counted.
- Locators: role+name is skipped for ambiguous names and CSS-path locators are positional, so the same element can get a different key after sibling changes; this only misses a detection (fail-open).
- URL-only changes count as no progress (deliberate, #63).
- Replay of the start page does not run after `no-progress`, as after `max-steps`.
