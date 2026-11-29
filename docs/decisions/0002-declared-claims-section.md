# 0002. Declared claims from a Claims section

## Status

Accepted

## Context

The author of a pull request knows which behavior the Change is meant to have. Before this decision, the only way to say so was `--claim`, which a maintainer sets in the workflow. Every other candidate, including the pull request description, was sent to Jev for classification. On PR #53 the classified Claims came from comment fragments instead of the description (issue #54).

A `Claims` section in the description marks Declared_Claims, the same way `--claim` does. The rule applies to every pull request, including pull requests from forks. The runtime stays bounded by the target origin and the step budget: a fork author can choose what CE verifies, and cannot raise those bounds.

## Decision

One line scanner, `splitProseTagged` in `packages/ce/src/context/candidates.ts`, is the existing prose splitter plus a `claimsLevel` state. `splitProse` returns the same texts as before. Title and commit messages do not use the section rule.

### Heading

A line opens a Claims section only when, after trim:

```
/^#{1,4}[ \t]+claims?[ \t]*:?(?:[ \t]+#+)?[ \t]*$/i
```

The heading level is 1 to 4. The text is exactly `Claim` or `Claims`, case-insensitive, with an optional colon and optional trailing hashes. Examples that open a section: `## Claims`, `### claims:`, `# CLAIM`, `## Claims ##`.

These do not open a section:

- `## Claim reviewers` and `#### Claims not covered` (extra words)
- `##### Claims` (level 5 or 6)
- `## **Claims**` (markup in the heading text)
- `##Claims` (no space after the hashes)
- a setext heading (`Claims` followed by a line of `---` or `===`)
- a heading inside a fenced code block, including a fence that is never closed
- a heading inside an HTML comment (`<!-- -->`)

Trim runs before the test, so a CRLF line and an indented heading still match. `    ## Claims` opens a section, which is the same trim the scanner already uses for every heading.

### Section extent

`claimsLevel` stores the level of the open section. The section ends at the next heading of that level or a higher level (a smaller number), or at the end of the description. A deeper heading does not end it. A nested `### Claims` inside `## Claims` does not shrink the section: the close check runs first, and a deeper Claims heading does not replace `claimsLevel`, so a later `### Other` is still inside the outer section.

Fences and HTML comments are skipped by the existing branches, before the heading check, so a heading inside them does not open or close a section.

### Items

Each prose piece inside the section, list item or sentence, uses the existing splitting rules. The text is an exact substring of the description. Decision D32 still applies: an unchecked task item (`- [ ]`) and its continuation lines are dropped, including inside the section.

Provenance stays the description provider, which is `github`, with location `description#claims` (`DECLARED_CLAIMS_LOCATION`). `isDeclaredCandidate` is true for `provider: 'cli'`, and for `provider: 'github'` with that location. A `git` candidate with the same location is not declared. `assessment/claims.ts`, the eval fixture loader, and the eval runner treat those candidates as Declared_Claims: they are not sent to Jev for `is_behavior`, and the report shows them as declared. The assessment questions (surface and the rest) are still asked.

Text outside the section is a normal description candidate and is still classified by Jev.

### Order, cap, and budget

Source order is now: explicit `--claim` candidates, then Claims-section items, then the title, the rest of the description, commit messages, then comment lines. De-duplication still keeps the first occurrence in that order. `CANDIDATE_CAP` is still 50.

Section items sit before every non-cli source. Fifty or more items take the whole cap, and the title is evicted.

The Budgeter runs before extraction and can cut the description from the end. A cut that lands inside the section leaves the partial last item declared, because the scanner is still inside the section. A dropped description (`<description>` / `dropped`) removes the text, so it yields no declared candidates.

## Consequences

- A fork pull request author can name the behavior CE verifies by writing the section. The target origin and the step budget still bound the run.
- A section with 50 or more items leaves no room for the title, the rest of the description, commits, or comments.
- Budget truncation can declare a partial last item whose sentence was cut. A description that the budget drops loses every declared item in it, even though the author wrote the section.
- An indented `    ## Claims` counts. `## **Claims**`, `##Claims`, and setext headings do not.
- The same text in the title and in the section is one candidate, and it is declared, because the section item is extracted first.

## Divergence

The Kiro spec `ce-context-resolver` is not edited. The code now differs from it in three places:

- Candidate source order. The spec order is explicit claims, then the title, the description, commit messages, then comment lines. Claims-section items are extracted from the description but are placed immediately after explicit `--claim` candidates and before the title.
- Location. Description candidates in the spec use location `description`. Items from the section use `description#claims`.
- Classification. The spec sends description candidates to Jev. A candidate with location `description#claims` skips `is_behavior` classification, the same way a `cli` candidate does. The rest of the description is still classified.
