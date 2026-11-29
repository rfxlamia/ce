# Visible page text in the decision state — Execution Index

**Date:** 2026-11-29
**Spec:** docs/pocket/spec/2026-11-29-decision-state-page-text/page-text-in-decision-state.md
**Source Plan:** ../execution-plan.md
**source-sha256:** cbf8b33ca9ab8fe23b6005371f2ec9f3204c066b6a725fea86c8da21ac4dc21e
**Total Tasks:** 4
**Total Phases:** 1

---

## Execution Flow

```
T1→T2→T3→T4
```

---

## Task Index

| Task ID | Name | Phase | Task File | Annotation |
|---|---|---|---|---|
| T1 | Collect visible text blocks in the observation snapshot | Phase 1 | [T1-collect-visible-text-blocks-in-the-observation-snapshot.md](tasks/T1-collect-visible-text-blocks-in-the-observation-snapshot.md) | [prereq] [test-risk] |
| T2 | Process text blocks into the `text:` state section | Phase 1 | [T2-process-text-blocks-into-the-text-state-section.md](tasks/T2-process-text-blocks-into-the-text-state-section.md) | [depends: T1] |
| T3 | Inject secret redaction per run and keep page text inside the loop | Phase 1 | [T3-inject-secret-redaction-per-run-and-keep-page-text-inside-the-loop.md](tasks/T3-inject-secret-redaction-per-run-and-keep-page-text-inside-the-loop.md) | [depends: T2] |
| T4 | Regenerate recordings, prove determinism and the image guard, record ADR 0003 | Phase 1 | [T4-regenerate-recordings-prove-determinism-and-the-image-guard-record-adr-0003.md](tasks/T4-regenerate-recordings-prove-determinism-and-the-image-guard-record-adr-0003.md) | [depends: T3] |
