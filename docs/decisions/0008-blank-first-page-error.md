# 0008. Blank first page is ERROR

## Status

Accepted

## Context

Issue #66 item 4: a run before `--base /ce/` was added resolved `EVIDENCED` on a blank page. Target readiness checks only the HTTP status, so a 200 empty document still counted as a successful observation.

The Kiro spec `outcome-resolver` is not edited. This ADR records where the code now differs from it. Maintainer agreement (D2) is given.

## Decision

A blank first Observation is a target problem. The resolver returns `ERROR` with reason `target-blank`.

The Observation of step 0 is blank when `elements.length === 0` and it has no non-blank text block (`!(textBlocks ?? []).some((t) => t.trim() !== '')`). Only step 0 counts. A later blank page can be a legitimate navigation result.

`mapLoopResultToRuntimeResult` sets `evidence.firstObservationBlank: true` when `observations[0]` matches that predicate. It omits the key otherwise. `satisfiesMinimumEvidence` is unchanged. The loop does not stop early.

`resolveOutcome` inserts the check between no-observation and evidence-incomplete. Stage errors, SKIPPED, and UNSUPPORTED still win. A blank first page wins over evidence-incomplete.

SPEC 7.1 defines `ERROR` as "The CE process failed to complete." Our reading, the same one behind `no-observation` and `evidence-incomplete`: the Subject could not be observed, so CE could not produce Evidence. `UNSUPPORTED` does not fit, because a blank target is not a capability gap.

### Divergence from the Kiro spec `outcome-resolver`

The spec file is not edited. The stale text remains at:

- `.kiro/specs/outcome-resolver/requirements.md:81` (Decision D3: seven ordered returns)
- `.kiro/specs/outcome-resolver/requirements.md:59` (`ResolveReason` without `target-blank`)
- `.kiro/specs/outcome-resolver/requirements.md:185` (Requirement 5 criterion 1: EVIDENCED when observations exist and the evidence check passes)
- `.kiro/specs/outcome-resolver/requirements.md:189` (Requirement 5 criterion 5: incomplete evidence is always `evidence-incomplete`)
- `.kiro/specs/outcome-resolver/design.md:54` (seven ordered early returns)
- `.kiro/specs/outcome-resolver/design.md:169` (`ResolveReason`)
- `.kiro/specs/outcome-resolver/tasks.md:62` (seven ordered early returns)
- `.kiro/specs/observe-decide-execute-loop/requirements.md:87` (F6: `EvidenceSummary` fields)
- `.kiro/specs/observe-decide-execute-loop/requirements.md:383` (Requirement 13 criterion 10: a mapped result with an observation resolves to EVIDENCED)
- `.kiro/specs/evidence-bundle/requirements.md:213` (error.stage mapping table)
- `.kiro/specs/evidence-bundle/design.md:571` (Property 8 reason list)

Decision D3 gains one return: after no-observation, `firstObservationBlank === true` gives `ERROR` / `target-blank`. `ResolveReason` gains `target-blank`. `schemas/run.schema.json` adds the value to the reason enum.

## Consequences

- A run that recovers after a blank start still resolves `ERROR`. Only step 0 is checked.
- A page with only hidden role elements counts as non-blank, because `elements.length > 0`.
- A thrown `collectTexts` on a page with text but no roles reports blank: the Observation then has `elements: []` and no `textBlocks`.
- A canvas-only or image-only page with no actionable element and no text resolves `ERROR` (known limit).
