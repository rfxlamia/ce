# 0001. Comment candidate filters

## Status

Accepted

## Context

The CE run on PR #53 produced Claims from comment fragments in `apps/site/tests/*`. Those lines describe test mechanics, and some end mid-sentence. They are not statements about the behavior the Change is expected to have.

`extractCandidates` emitted each comment line as its own candidate (Decision D14 in the Kiro spec `ce-context-resolver`). A fragment therefore competed with the pull request title and description for the 50-candidate cap.

## Decision

Two filters, both built in. There is no `ce.yml` configuration.

### Path filter

`isSkippedCommentPath` splits the path on `/`. The directory segments are every segment except the last. A path is skipped when any directory segment is exactly one of these names, compared case-sensitively:

`test`, `tests`, `__tests__`, `__mocks__`, `__snapshots__`, `fixtures`, `__fixtures__`, `dist`, `e2e`

A path is also skipped when the basename contains one of:

`.test.`, `.spec.`, `.testsupport.`, `.testing.`, `.arbitraries.`

Intended hits in this repo: `packages/ce/src/jev/fixtures`, `packages/ce/src/evidence/report/fixtures`, `action/dist`.

### Sentence filter

`isWholeSentence` receives the already trimmed, marker-stripped comment content. It returns:

```
!/^\p{Ll}/u.test(content) && /[.!?。！？]["'”’)\]」』»]*$/u.test(content)
```

In `extractCandidates`, a skipped path is ignored before `commentLines` runs. After the existing empty and directive check, a line that is not a whole sentence is dropped. De-duplication and the cap still apply. Source ordering is unchanged: explicit claims, then the title, the description, commit messages, then comment lines. `CANDIDATE_CAP` is unchanged.

### Divergence from the Kiro spec `ce-context-resolver`

The spec file is not edited. This ADR records where the code now differs from it.

- The last sentence of Requirement 9.15 ("candidates from every other Comment_Line") no longer holds. A Comment_Line that is not a whole sentence is dropped, and every Comment_Line on a skipped path is dropped.
- Test criteria 11.12 and 11.26 changed inputs and expectations. The block-comment example now uses a whole sentence, and `// - [ ] todo` is no longer kept. `// - [ ] Todo.` is kept.
- Requirement 9.14 is unchanged: comment list markers are still content, never list items.
- Decision D14 and Requirements 9.2 and 9.3 are kept. One comment line is one candidate, the text is an exact substring of the source, and `location` is `path:line`.

## Consequences

- A multi-line comment keeps only its whole-sentence lines.
- A whole-sentence-shaped line of a multi-line comment still survives on non-test paths (known limit).
- Decision D31's commented-out-code limit is reduced, not removed (for example `// Foo.bar().` still passes).

## Issue #54 coverage

- Item 2 is done: a built-in list, with no config.
- Item 3 was already satisfied by the ordering and is now locked by a test.
- Item 1 (join lines) is not done. The sentence filter is used instead, to keep Decision D14.
- Item 4 is already recorded in provenance.
- Item 5 is deferred: it touches the outcome.
- The acceptance line "a multi-line comment yields one candidate" is replaced by "only whole-sentence lines remain; fragments are dropped".
