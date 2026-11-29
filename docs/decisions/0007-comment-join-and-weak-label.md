# 0007. Comment join and weak-source label

## Status

Accepted

## Context

Issue #54 items 1 and 5, and issue #81 item 3, remain after ADR 0001.

ADR 0001 kept Decision D14: one comment line is one candidate. A sentence wrapped over two lines is lost. In `// The form shows a welcome message` / `// after the user saves their profile.`, the first line has no terminal punctuation and the second starts lowercase.

Comment-sourced Claims still compete with the title and description. They are a weak source. The outcome must not change because of that label.

Punctuation-only and reference-only fragments (`---`, `Refs #50`) still become candidates. They are not behavior.

Maintainer agreement (D2) is given.

## Decision

All changes are in candidate extraction and rendering. Jev never generates text. The outcome is still decided only in `outcome/resolve.ts`. `CANDIDATE_CAP`, source order, de-duplication, the path filter, and the directive filter are unchanged. There is no `run.schema.json` change. Comment-sourced Claims are detected from provenance.

### Join comment lines

`commentLines` assigns a `group` number. The counter bumps at each hunk start, each `//` / `#` / `--` run start, each `/* */` or `<!-- -->` block open, each docstring open, and each single-line block (`/* x */`). Lines from different comment constructs never share a group.

Consecutive Comment_Lines in the same group become one paragraph when every condition holds:

- new-file line numbers are consecutive (`line === prev.line + 1`);
- it is not the case that the previous content has no terminal punctuation and the next content does not start with a lowercase letter (so `// Setup` and `// Retries the call.` stay apart);
- neither content is empty (an empty `//` line ends the paragraph);
- neither is a directive (`isDirective`) — a directive line is dropped and ends the paragraph;
- the later line does not start a new item: content does not match `LIST_MARKER` and does not start with `@`.

The paragraph's trimmed contents are joined with a single space. Offsets map every character back to its source line. `splitSentences` is an offsets-returning core plus the existing string wrapper, so prose behaviour is byte-identical. A joined sentence is kept only if `isWholeSentence` holds. A trailing piece with no terminal punctuation is dropped.

Location is `path:a` when the sentence lies on one line, and `path:a-b` when it spans the lines of that sentence. Python docstring lines take the same path.

Known loss: an unchanged context comment line between two added lines makes a line gap, so those added lines are not joined.

### Non-claim text filter

`isNonClaimText` runs at the push sites in `extractCandidates`, not inside `splitProse`. It applies to every source except declared Claims (`--claim` and Claims-section items, ADR 0002).

It is true when the text has no letter (`!/\p{L}/u`), for example `---`, `***`, `#50`, `1.`. It is true when the whole text is only issue references with a keyword (`Refs #50`, `Closes #12, #13.`). `Refs #50 fixes the login redirect.` is not filtered. The filter runs before de-duplication, so a filtered text does not occupy a slot.

Documented misses: `Closes #12, closes #13.`, full issue URLs.

### Weak-source label

`isCommentCandidate` is true when `provider === 'git'` and `location` matches `path:line` or `path:a-b`. Commit provenance (`location: 'message'`) and file provenance (`location: path`) are false.

A comment-sourced Claim in the PR comment gets the fixed ASCII tag ` (from a code comment)` before the signal label: `- text (from a code comment) (signal: 0.50)`. The report adds `<span class="muted claim-weak">from a code comment, weak source</span>`. The tag does not change the outcome.

## Divergence

The Kiro spec `ce-context-resolver` is not edited. The code now differs from it, and from ADR 0001, in these places:

- Decision D14 and Requirements 9.2 and 9.3: comment candidate text is no longer an exact substring of one line. Location may be a range `path:a-b`.
- ADR 0001's sentence filter now runs per joined sentence.
- ADR 0001's sentence "Decision D14 and Requirements 9.2 and 9.3 are kept" is superseded.

## Consequences

- A wrapped comment sentence can become one candidate, with a line range.
- A comment-only Change still produces Claims. They are labeled as a weak source in the PR comment and the report. The outcome does not change.
- `Refs #N` and `---` never become candidates, unless they are declared (`--claim` or a Claims-section item).
- An unchanged context comment line between two added lines is not joined (documented loss).
- `Closes #12, closes #13.` and full issue URLs may still become candidates (documented misses).
- Lines joined across a removed (`-`) line: the new-file line numbers are consecutive, so they join.
- Inside comment text, a period followed by a lowercase word does not end a sentence, so `Uses e.g. a cache.` stays whole. Prose (title, description, commits) keeps the old split rule.
- `isCommentCandidate` reads the location shape `path:N` or `path:N-M` on `git` provenance. Real commit and file provenance never have that shape. A hand-built `git` provenance like `commit:3` would be labeled weak.
- The report CSS margin rule gains `.claim-weak`, so the committed report fixtures were regenerated. Their claim markup did not change.
