# Product

<!-- impeccable:product-schema 1 -->

Scope: the public landing page of Continuous Evidence (CE) in `apps/site/`. CE itself is defined in `SPEC.md` (normative) and the root `README.md`.

## Platform

web

## Stack
Existing: Vite 6, React 19, TypeScript (strict), vitest with happy-dom. Runtime dependencies are `react` and `react-dom` only (landing-page-skeleton spec, Requirement 1). Static build published to GitHub Pages at `https://rfxlamia.github.io/ce/` (Vite `base` is `/ce/` on build). Client-rendered, no pre-rendering.

## Users
Developers, open-source maintainers and code reviewers who arrive from the GitHub README or repository. They decide in under a minute whether CE is worth trying, then install it with `npm i -D continuous-evidence` and `npx ce init`. Teams and engineering leads are a secondary audience. Compliance teams and auditors are not a v0 audience.

## Product Purpose
The site explains what CE does and gets a visitor from curiosity to a first run. CE produces inspectable runtime Evidence for a software Change when existing Checks do not already provide enough evidence. Success is a visitor who understands the four outcomes and can copy the install and workflow snippets.

## Positioning
Three things a neighboring product could not truthfully copy:
- CE produces Evidence that can be inspected (report, screenshots, `run.json`), not opaque claims.
- CE does not duplicate adequate verification. An Assessment of "not required" (`SKIPPED`) is a valid result.
- `SKIPPED` (Evidence not needed) and `UNSUPPORTED` (Evidence needed, capability missing) are distinct outcomes, and the outcome is decided in deterministic code, not by a model.

## Operating Context
Visitors read on GitHub-adjacent surfaces and copy commands into a terminal or a workflow file. The page is also the Subject that CE observes in the repository's own dogfood run (milestone M6): the Site must know nothing about CE (no CE imports, no CE-specific test hooks).

## Capabilities and Constraints
- Sections: Problem, How CE decides (outcome tabs), Sample report, Quick start. Interactions: outcome tabs, config modal (`ce.yml` snippet), copy buttons with a polite live status.
- Core terms, one per concept: Change, Subject, Claim, Check, Assessment, Evidence. Outcomes: `SKIPPED`, `EVIDENCED`, `UNSUPPORTED`, `ERROR`.
- CE v0 is browser-first, needs a Jev API key, and is not a merge gate or deploy gate by default.
- The site must not claim that CE proves a Change is correct, acts as a merge or deploy gate, or provides compliance-grade or audit-grade evidence (SPEC sections 1.4 and non-goals).
- CE is not an AI-powered CI, a general-purpose coding agent, or a new testing framework.
- Open: the sample report is currently static and illustrative, not a real run.

## Brand Commitments
Name: Continuous Evidence (short form CE). Logo: `docs/img/logo.png`, `docs/img/logo-transparent.png`. Binding visual reference, stated by the owner: the look follows the Loupe template at `/Users/rfxlamia/Downloads/loupe`. How it is applied is decided later in new-work, not here.

## Evidence on Hand
- A real CE report from this repository's dogfood run may be shown on the site once it exists. The owner has approved this. Until then the sample report must stay labelled as illustrative.
- Do not invent testimonials, customers, benchmarks, pricing or adoption numbers. None exist.

## Product Principles
- Show Evidence, not assertions: prefer an inspectable artifact over a claim.
- Be exact about outcomes: never blur `SKIPPED` and `UNSUPPORTED`.
- Say what CE does not do as plainly as what it does.
- Every command and snippet on the page must be copyable and correct.
- The page stays independent of CE so that CE can verify it honestly.

## Accessibility & Inclusion
Keyboard operable tabs, modal and copy buttons. Copy status announced through a polite live region. Content must be visible without relying on motion. Specific standard not yet stated by the owner.
