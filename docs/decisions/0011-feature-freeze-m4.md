# 0011. Feature freeze at the end of milestone M4

## Status

Accepted

## Context

The GitHub milestone "M4 Memikat" has a due date of 2026-12-03, and its description says "Feature freeze at the end". Issue #15 ("[M4] E2E scenarios + public demo") repeats this as a checklist item. No document defined what the freeze forbids or allows.

The freeze is a process rule, not product code. It is expressed as this record, checks that already exist in CI, and a milestone state a reviewer can inspect.

## Decision

### Freeze date

The freeze starts on 2026-12-03, the due date of milestone "M4 Memikat", or on the date the last M4 issue merges, whichever is earlier. It stays in effect until the maintainer opens the next milestone for features.

### Scope

The freeze covers:

- `packages/ce`
- `apps/site`
- `examples/demo-app`
- `action/` (including `action.yml` and the committed bundle in `action/dist/`)
- workflow files (`.github/workflows/`)

### Forbidden

- A new Outcome (beyond `SKIPPED`, `EVIDENCED`, `UNSUPPORTED`, `ERROR`).
- A new Surface or capability.
- A new Jev question, or a reworded existing question, in `packages/ce/src/jev/catalog.ts`.
- A new `ce.yml` key.
- A new Action input.
- A new `run.json` field.

### Allowed

- A fix for a defect in existing behavior.
- A test.
- Documentation.
- A dependency security update.
- A change to the Site or Public_Demo content.

### Enforcement

Existing checks already catch the machine-detectable part. No new CI job is added.

- `packages/ce/src/jev/catalog.snapshot.test.ts` fails when the catalog differs from `catalog.snapshot.json`, so a new or reworded question fails CI unless the snapshot is regenerated on purpose.
- `packages/ce/src/config/json-schema.test.ts` fails when `schemas/ce.schema.json` is stale, so a new `ce.yml` key fails CI unless the schema is regenerated.
- `packages/ce/src/evidence/json-schema.staleness.test.ts` fails when `schemas/run.schema.json` is stale, so a new `run.json` field fails CI unless the schema is regenerated.

Reviewers check the rest (a new Outcome, Surface, capability or Action input) against this record.

### Exceptions

The maintainer (rfxlamia) is the only person who may grant an exception. To request one, open an issue labelled `freeze-exception` that states what is needed and why it cannot wait. The pull request that uses the exception links that issue. The maintainer's decision is recorded on the issue.

### Runtime behavior

This ADR changes no runtime behavior of CE, the Action or the Demo_App.

## Consequences

- One-time manual step when this ADR merges: triage every open issue of milestone "M4 Memikat". Each is closed, moved to a later milestone (deferred), or relabelled as a defect fix. No open M4 issue may describe new scope afterwards. This is done by the maintainer by hand and is not automated.
- A feature that misses M4 waits for the next milestone.
- Regenerating `catalog.snapshot.json`, `ce.schema.json` or `run.schema.json` during the freeze needs a `freeze-exception` issue, because a regenerated file means a forbidden change.
- Because the guard relies on existing tests, a forbidden change that touches neither the catalog nor a schema (for example a new Action input) is caught by review only.
- The README links to this record (task 9.2).
