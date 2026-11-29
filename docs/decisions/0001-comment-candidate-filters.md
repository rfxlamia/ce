# 0001. Comment candidate filters

## Status

Accepted. Partially superseded by [0007](0007-comment-join-and-weak-label.md): comment lines are now joined, and the sentence filter runs per joined sentence.

## Context

The CE run on PR #53 produced Claims from comment fragments in `apps/site/tests/*`. Those lines describe test mechanics, and some end mid-sentence. They are not statements about the behavior the Change is expected to have.

`extractCandidates` emitted each comment line as its own candidate (Decision D14 in the Kiro spec `ce-context-resolver`). A fragment therefore competed with the pull request title and description for the 50-candidate cap.

## Decision

Two filters, both built in. There is no `ce.yml` configuration.

### Path filter

`isSkippedCommentPath` skips every Test_File as the Budgeter already defines it (Requirement 7.2, `isTestFile` in `context/budget.ts`): a directory segment `test`, `tests`, `__tests__` or `e2e`, or `.test.` / `.spec.` in the base name. The comment filter reuses that function, so the two definitions cannot drift.

On top of it, a path is skipped when any directory segment (every `/`-separated segment except the last) is exactly one of these names, compared case-sensitively:

`__mocks__`, `__snapshots__`, `fixtures`, `__fixtures__`, `dist`

or when the base name contains one of:

`.testsupport.`, `.testing.`, `.arbitraries.`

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
- Test criteria whose inputs or expectations changed:
  - 11.3 (substring property): generated Comment_Lines are now either whole sentences, which must keep the substring and `location` property, or lowercase fragments, which must yield no candidate.
  - 11.17 (`/** … */` block example): the `* - not a list item` continuation line becomes `* - Not a list item.`.
  - 11.25 (Directive_Comment examples): the ordinary neighbor comments are whole sentences, for example `# Real comment.`.
  - 11.26: `// - [ ] todo` is no longer kept. `// - [ ] Todo.` is kept.
- Requirement 9.14 is unchanged: comment list markers are still content, never list items.
- Decision D14 and Requirements 9.2 and 9.3 are kept. One comment line is one candidate, the text is an exact substring of the source, and `location` is `path:line`.

## Consequences

- A multi-line comment keeps only its whole-sentence lines. A sentence wrapped over two lines is lost entirely: in `// The form shows a welcome message` / `// after the user saves their profile.`, the first line has no terminal punctuation and the second starts lowercase.
- A whole-sentence-shaped line of a multi-line comment still survives on non-test paths (known limit).
- The lowercase check looks only at the first character. A line that starts with a non-letter (`-`, a digit, a backtick, `[`) and ends in terminal punctuation passes, for example `// - not a list item.` (known limit).
- Decision D31's commented-out-code limit is reduced, not removed (for example `// Foo.bar().` still passes).

## Issue #54 coverage

- Item 2 is done: a built-in list, with no config.
- Item 3 was already satisfied by the ordering and is now locked by a test.
- Item 1 (join lines) is not done. The sentence filter is used instead, to keep Decision D14.
- Item 4 is already recorded in provenance.
- Item 5 is deferred: it touches the outcome.
- The acceptance line "a multi-line comment yields one candidate" is replaced by "only whole-sentence lines remain; fragments are dropped". The issue's acceptance text still says the former and must be updated to match this decision before the issue is closed.
- The acceptance line "Rerun on PR #53 produces Claims taken from its title and description, or an explicit outcome saying why not" is not verified by this change. The issue stays open until that rerun, or an equivalent run, is done.
