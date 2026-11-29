# 0006. Flip-capable uncertainty band

## Status

Accepted

## Context

A Subject is `uncertain` when either probability sits inside the closed uncertainty band. With `on-uncertain: evidence`, that alone sets `required`. The band also fires when the other probability has already decided "not needed".

precision-166 is the case. Runtime observable is 0.28, far below the observable threshold 0.6. Checks adequate is 0.61, inside the band around the adequate threshold 0.7 (band 0.1). The observable probability alone decides not needed. The adequate band hit still marked the Subject uncertain and required evidence.

Issue #38 recomputed the rule on frozen samples. No new Jev call was made.

| setting | L2 SKIPPED | troupe C1 caught | troupe required |
| --- | --- | --- | --- |
| shipped band | 1/20 | 14/16, 14/16, 8/9 | 54/54 |
| flip-capable band | 2/20 | 14/16, 14/16, 8/9 | 54/54 |

The flip-capable band skips one more precision sample. Troupe recall does not change.

The Kiro spec `claims-assessment-eval` is not edited. This ADR records where the code now differs from it. The stale text remains at:

- `.kiro/specs/claims-assessment-eval/requirements.md:92` (Decision D4)
- `.kiro/specs/claims-assessment-eval/requirements.md:142` (glossary "Uncertain")
- `.kiro/specs/claims-assessment-eval/requirements.md:255` (Requirement 6 criterion 3)
- `.kiro/specs/claims-assessment-eval/requirements.md:263` (Requirement 6 criterion 11, band 0)
- `.kiro/specs/claims-assessment-eval/requirements.md:275` (Requirement 7 criterion 4)
- `.kiro/specs/claims-assessment-eval/design.md:597` (Property 10)
- `.kiro/specs/claims-assessment-eval/design.md:609` (Property 12: `inBand` lists every in-band probability)
- `docs/journal/v0.0/design.md:182`
- `docs/journal/v0.0/requirements.md:112` (R5.5)

`.kiro/` and `docs/journal/` are read-only for this change. Maintainer agreement (D2) is given.

## Decision

A Subject is `uncertain` only when a band hit could flip the probability rule for `needed`. Write `o` for the observable threshold, `a` for the adequate threshold, `b` for the band, `RO` for `runtimeObservable`, and `CA` for `checksAdequate`. The band stays closed:

```text
roInBand = |RO − o| ≤ b
caInBand = |CA − a| ≤ b
flipRO   = roInBand && (CA < a || caInBand)
flipCA   = caInBand && (RO ≥ o || roInBand)
uncertain = flipRO || flipCA
```

The flags are the whole test. The combiner does not compute `a + b` or `o − b`. Those sums disagree with `|x − t| ≤ b` on a floating-point ulp. Up to that closed edge, the rule matches `(RO in band && CA < a + b) || (CA in band && RO ≥ o − b)`.

`policyDecision.inBand` lists those same hits, in subject order, runtime observable before checks adequate. A probability inside the band that cannot flip the rule is left out. `uncertain` is `hits.length > 0`, so the flag and the record come from one computation.

When the band is 0, `uncertain` is true if and only if `(RO == o && (CA < a || CA == a)) || (CA == a && (RO ≥ o || RO == o))`.

The rule is relative to the probability rule (`probabilityNeeded`: `RO ≥ o` and `CA < a`), not to final `needed`. A `backend_internal` or `non_runtime` Subject keeps `uncertain` by the same formula. Suppressing `needed` does not clear it. A suppressed-surface Subject can stay uncertain although its `needed` can never be true. That preserves the recorded decision for fixture `mocked-payment-retry-503`: the surface is misclassified `backend_internal`, runtime observable 0.55 is inside the band, and checks adequate is low, so the Subject stays uncertain and `needed` stays false.

No config key changes. `uncertainty-band` and `on-uncertain` stay as they are.

### Divergence from the Kiro spec `claims-assessment-eval`

- Decision D4 and Requirement 6 criterion 3 mark a Subject uncertain when either probability is inside the closed band. The combiner now marks it uncertain only when that hit can flip `probabilityNeeded`.
- The glossary entry "Uncertain" points at Decision D4. The predicate in code is the flip-capable rule above.
- Property 10 states `uncertain` as the disjunction of the two closed-band tests, including band 0 as uncertain on any exact equality. Band 0 now follows the equality form above. Requirement 6 criterion 11 ("true only if a probability equals its threshold") still holds. Exact equality no longer implies `uncertain`.
- Property 12 and Requirement 7 criterion 4 say `inBand` lists every probability that was within the band. `inBand` now lists only the flip-capable hits.

## Consequences

- precision-166 (runtime observable 0.28, checks adequate 0.61, thresholds 0.6 and 0.7, band 0.1) is not uncertain and not required.
- The mirror (runtime observable 0.62 inside the band, checks adequate 0.95 far above adequate) is not uncertain.
- Both probabilities in band, a runtime-observable hit with checks adequate low, and a checks-adequate hit with runtime observable high stay uncertain. The last of those is also `needed`.
- `mocked-payment-retry-503` stays uncertain with `needed` false.
- Evidence for the rule: the #38 recompute table. L2 SKIPPED moves from 1/20 to 2/20. Troupe C1 caught stays 14/16, 14/16, 8/9, and troupe required stays 54/54.
- `needed`, `required`, `decidedBy`, and surface suppression are unchanged apart from the new meaning of `uncertain`. The outcome is still mapped only in `outcome/resolve.ts`.
