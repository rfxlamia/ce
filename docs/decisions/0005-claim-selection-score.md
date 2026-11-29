# 0005. Claim selection score

## Status

Accepted

## Context

`selectClaim` picks the one Claim the browser loop works on. Ranking by `runtimeObservable` alone let a vague pull request title (is_behavior 0.84, runtimeObservable 0.94) beat a concrete description claim (is_behavior 0.93, runtimeObservable 0.93). On the same final image Jev scored the title 0.40–0.51 and the concrete claim 0.95–0.96, against a threshold of 0.7.

An offline replay of 65 stored eval runs across 23 fixtures moved picks from headings and titles ("**New Features**", conventional-commit titles) to concrete behavior sentences under the product rule.

The Kiro spec `observe-decide-execute-loop` is not edited. This ADR records where the code now differs from it. The stale ranking text remains at:

- `.kiro/specs/observe-decide-execute-loop/requirements.md:379` (Requirement 13 criterion 6)
- `.kiro/specs/observe-decide-execute-loop/tasks.md:222`
- `.kiro/specs/observe-decide-execute-loop/design.md:293`

`.kiro/` is read-only for this change.

## Decision

The pools stay the same. `selectClaim` still filters in order: needed `browser_ui` Claims, then `browser_ui` Claims, then all Claims. Inside the chosen pool it ranks by

```text
score = (claim.probability ?? 1) * runtimeObservable
```

`claim.probability` is the `is_behavior` probability. A missing `perClaim` entry counts as `runtimeObservable` 0, as before. Comparison is strict `>`, so a tie keeps the first Claim in `claims` order.

A declared Claim has `probability: null`. It counts as probability 1. That is a user decision, so a declared Claim is preferred over a classified Claim with the same `runtimeObservable`.

### Divergence from the Kiro spec `observe-decide-execute-loop`

- Requirement 13.6 ranks the chosen pool by the highest `runtimeObservable`. The loop now ranks by the product of `is_behavior` (`claim.probability`) and `runtimeObservable`.
- A declared Claim, which Requirement 13.6 does not score separately, counts as probability 1.

## Consequences

- The gate case (is_behavior 0.84 / 0.93 / 0.85 and runtimeObservable 0.94 / 0.93 / 0.94) selects the concrete claim. The products are about 0.79, 0.865, and 0.80.
- Evidence for the rule: GitHub Actions run 46263777783 on draft pull request #79, and the offline replay of 65 eval runs / 23 fixtures.
- The product of two classifier probabilities can have a thin margin. In the gate case the scores are about 0.865, 0.80, and 0.79.
- The selection score is not recorded in `run.json`. Only the chosen claim is.
