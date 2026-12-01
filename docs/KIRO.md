# How Kiro Was Used to Build Continuous Evidence

[Back to the README](../README.md) · [Hackathon overview](./HACKATHON.md) · [Demo guide](./DEMO.md)

This is the Kiro write-up for the Kiroween 2026 submission. It answers each
prompt in the [official rules](https://kiroween.devpost.com/rules) and points
to the file in this repository that backs each answer.

Counts were measured on 2026-12-01 at commit `206b738` on `main`, the state
before this write-up was added, with the commands in the
[appendix](#appendix-how-the-numbers-were-measured). Statements
that only the owner can make are marked **owner's account**.

## At a glance

| Rule prompt | What was used | Where to check |
| --- | --- | --- |
| Kiro IDE, CLI, Web, Crew | Kiro IDE and Kiro CLI. Web and Crew were not used | [Kiro IDE and Kiro CLI](#kiro-ide-and-kiro-cli) |
| Custom agents | Not used. Custom skills instead | [`.kiro/skills/`](../.kiro/skills/) |
| Agent hooks | 2 hooks: typecheck and tests on save, SPEC review when the agent stops | [`.kiro/hooks/`](../.kiro/hooks/) |
| Spec-driven development | 17 specs, each with requirements, design and tasks | [`.kiro/specs/`](../.kiro/specs/) |
| Steering docs | 5 files: product, tech, structure, workflow and one recorded decision | [`.kiro/steering/`](../.kiro/steering/) |
| MCP | Playwright MCP in the workspace settings | [`.kiro/settings/mcp.json`](../.kiro/settings/mcp.json) |
| Property-based testing | 129 property test files; 220 numbered properties across 15 specs | [Property-based testing](#property-based-testing) |
| Kiro powers | None configured in this repository | |

## Kiro IDE and Kiro CLI

**Owner's account.** Both were used, and the owner saw no large difference
between them in results. The choice depended on the machine. The owner works
as a full-stack IoT software engineer and often runs other projects in
parallel with CE. When the machine was busy with heavy programs, the owner
used Kiro CLI to keep CPU load down. When working on CE alone, the owner used
Kiro IDE.

Both read the same `.kiro/` directory, so specs, steering, hooks and skills
apply in either one.

## Spec-driven development

Each feature started as a GitHub issue and became a folder in
[`.kiro/specs/`](../.kiro/specs/). Every one of the 17 folders has
`requirements.md`, `design.md`, `tasks.md`, `tasks.meta.json` and
`.config.kiro`. Four also keep supporting notes, such as a packaging spike
result or a private-repository image check.

How a spec is structured, using
[`outcome-resolver`](../.kiro/specs/outcome-resolver/) as the example:

- `requirements.md` opens with the issue it implements and the parts of
  [`SPEC.md`](../SPEC.md) that are normative for it. A "Facts verified in the
  code" list records what the source looked like before any change. Each
  requirement has acceptance criteria, and a final requirement maps every
  item of the issue to the requirements that cover it.
- `design.md` turns the requirements into numbered correctness properties
  ("Property 1: Resolution is always exactly one Outcome") that the tests
  later check.
- `tasks.md` is the checklist that Kiro worked through.

Task status in each spec, as it stands in `tasks.md`:

| Spec | Numbered properties | Tasks |
| --- | ---: | --- |
| `ce-config-loader` | 18 | 53 done, 1 in progress (`[-]`, the final "verify and open the pull request" task) |
| `ce-context-resolver` | 16 | 45 of 45 done |
| `ce-testing-spike` | 1 | 31 of 31 done |
| `claims-assessment-eval` | 20 | 64 of 64 done |
| `e2e-scenarios-public-demo` | 0 | 22 of 22 done |
| `evidence-bundle` | 31 | 56 of 56 done |
| `github-action-pr-comment` | 11 | 49 of 49 done |
| `inline-screenshot-in-pr` | 14 | 48 of 48 done |
| `jev-gateway` | 20 | 69 of 69 done |
| `kiro-foundation` | 0 | 16 of 16 done |
| `landing-page-skeleton` | 5 | 28 done, 1 open, 5 manual maintainer steps marked `[~]` |
| `observe-decide-execute-loop` | 24 | 64 of 64 done |
| `outcome-resolver` | 21 | 44 of 44 done |
| `report-html-evidence-page` | 13 | 57 of 57 done |
| `run-vertical-slice` | 10 | 30 of 30 done |
| `runtime-target` | 14 | 47 of 47 done |
| `vercel-ai-gateway-jev-provider` | 2 | 21 of 59 done. Not shipped: the released `jev.provider` values are `openrouter` and `typesafe` |

Specs were a baseline, not a contract that never changed. Some ADRs record
where the code later departed from a spec and why. For example,
[ADR 0005](./decisions/0005-claim-selection-score.md) fixes how the runtime
picks the one Claim it works on.

**Owner's account.** Before a spec was approved through to its task list,
the owner analyzed it with Claude Code. Kiro then executed the tasks.

**Owner's account, compared with vibe coding.** The owner sees spec-driven
development as "vibe engineering" rather than vibe coding. With requirements,
a design and a task list, the work is no longer only writing code with AI
help. It becomes assembling decisions, the parts of an engineering process,
with AI help.

## Steering docs

Five files in [`.kiro/steering/`](../.kiro/steering/). Four have the front
matter `inclusion: always`. `workflow.md` has no front matter.

| File | What it holds |
| --- | --- |
| [`product.md`](../.kiro/steering/product.md) | What CE is and is not, the six core terms, the four Outcomes, and the rule that `SKIPPED` and `UNSUPPORTED` are never treated as the same |
| [`tech.md`](../.kiro/steering/tech.md) | The stack, where secrets live, and the design rule that Jev chooses among options and never generates text |
| [`structure.md`](../.kiro/steering/structure.md) | The package layout and two placement rules: question text lives only in `jev/catalog.ts`, and the Outcome is decided only in `outcome/resolve.ts` |
| [`jev-gateway-decision.md`](../.kiro/steering/jev-gateway-decision.md) | The decision from a spike: text requests go through the SDK, image requests through raw JSON, and only `jev/` knows that |
| [`workflow.md`](../.kiro/steering/workflow.md) | Commands, test conventions, and which skill to use for which kind of work |

**Owner's account.** `product.md` made the biggest difference. It gives Kiro
the shared context of what is being built, without spending context on
repeated searches or on tagging the same files again and again.

Two placement rules in `structure.md` are also enforced by architecture
tests, so they cannot drift silently: the single Outcome decider in
[`outcome/architecture.test.ts`](../packages/ce/src/outcome/architecture.test.ts),
and the SDK confined to `jev/` in
[`jev/architecture.test.ts`](../packages/ce/src/jev/architecture.test.ts).

## Agent hooks

Two hooks in [`.kiro/hooks/`](../.kiro/hooks/):

- [`quality-on-save.json`](../.kiro/hooks/quality-on-save.json): on
  `PostFileSave` for a TypeScript file under `packages/`, run
  `npm run typecheck`, then `npm test` if the typecheck passes, and report the
  failing file, line or test.
- [`spec-review.json`](../.kiro/hooks/spec-review.json): on `Stop`, check
  whether code under `packages/`, `examples/` or `action/` changed. If it did,
  extract every line of `SPEC.md` that contains `MUST` or `MUST NOT` and
  report any conflict with the changed code, by SPEC section and line range.
  It reports and never edits.

**Owner's account.** The hooks did two things for the process. The SPEC
review kept the agent from over-engineering: work could not quietly go
against `SPEC.md`, the rules of v0. The save hook made sure the typecheck and
the tests ran before the agent claimed that a task was done.

This repository does not record a case where either hook caught a specific
bug, so none is claimed here.

## MCP

[`.kiro/settings/mcp.json`](../.kiro/settings/mcp.json) configures Playwright
MCP for inspecting [`examples/demo-app`](../examples/demo-app/) from inside
Kiro. **Owner's account:** it was used in several places, such as the early
spike that tested Jev through OpenRouter
([`spike/jev-openrouter/`](../spike/jev-openrouter/)). It is separate from the Playwright library that CE itself uses to drive
the browser. [`tech.md`](../.kiro/steering/tech.md) also records that Context7
MCP is configured per developer at the user level with their own key, and is
never declared in the repository.

## Property-based testing

There are 129 property test files (`*.property.test.ts`), all using
fast-check:

| Area | Files |
| --- | ---: |
| `evidence` (bundle writer, report) | 43 |
| `runtime` (Observe, Decide, Execute loop) | 32 |
| `assessment` | 14 |
| `run` (pipeline) | 12 |
| `action` (GitHub Action) | 12 |
| `outcome` (Outcome resolver) | 10 |
| `jev`, `init`, `eval`, spike | 6 |

The properties come from the specs. `outcome-resolver/design.md` defines 21,
including "Resolution is always exactly one Outcome", "A Stage_Error always
wins" and "UNSUPPORTED iff required and the surface is outside the effective
catalog". These encode the rules of [`SPEC.md`](../SPEC.md) section 7.1 as
invariants over generated inputs, which example-based unit tests cannot cover
in the same way.

PBT was enabled for requirements that state an invariant: the four Outcomes,
the exit-code mapping, redaction, the bundle schema, and the bounded runtime
loop. Most properties run 100 to 300 generated cases.

Did PBT catch an issue that unit tests missed? The repository does not record
one, and the owner does not recall a case, so none is claimed.

## Custom skills instead of custom agents

No custom agents were created. Kiro loads skills from
[`.kiro/skills/`](../.kiro/skills/) instead, and `workflow.md` routes each
kind of work to one: `triage` for intake, `hotfix` for small changes,
`pocket-grinding` and `pocket-planning` for multi-phase work, `code-review`
before a pull request.

The 29 skill folders there are copies of existing skills, and none was
written for CE. See
[Pre-existing work](#pre-existing-work-and-third-party-material).

## Kiro and Claude Code

**Owner's account.** Kiro was the executor. It implemented most issues, about
80% of the work by the owner's estimate. Claude Code was used for issue triage,
for discussing `SPEC.md` v0, and for reviewing `.kiro/specs/**` before a spec
was approved through to its task list.

What the repository shows:

- Claude Code setup: [`CLAUDE.md`](../CLAUDE.md), `.claude/settings.json`, and
  `.claude/hooks/`, whose two scripts are Claude Code ports of the two Kiro
  hooks.
- 7 of the 30 most recent issues end with "Generated by Claude Code", which
  fits its triage role.
- 9 of the 269 commits on `main` mention Claude in the message. That is a
  floor for Claude Code involvement, and it says nothing about which tool
  produced the other 260 commits.
- Pocket planning artifacts in [`docs/pocket/plans/`](./pocket/plans/).

What cannot be claimed: the repository does not attribute each feature to a
tool, and Kiro did not build CE alone.

## Pre-existing work and third-party material

The rules ask entrants to disclose pre-existing work. The repository history
starts on 2026-11-24, inside the Submission Period.

**Owner's account.** CE is a new project, started after the owner received
Kiro credits. No CE code was carried over from an earlier project. The idea
had been on the owner's mind for a while: with AI, the owner now handles three
to five pull requests a day at work, and tests built on mocks sometimes let a
regression through because nobody ran the change locally first, out of
forgetfulness or parallel work. CE is meant to be that missing slice.

- **Skills.** The 29 skill folders in `.kiro/skills/` are copies of existing
  skills. A 30th entry, `brag`, is a symlink to a local copy under the
  gitignored `.agents/` directory, so it does not resolve in a clone. Per the
  owner, the skills come from the owner's own workflow plugin
  [pocketto](https://github.com/rfxlamia/pocketto) (the `pocket-*` skills and
  related ones) and from [mattpocock/skills](https://github.com/mattpocock/skills).
  `antislop*` comes from `antislop-ai` (see [`AGENTS.md`](../AGENTS.md)),
  `impeccable` is a third-party design skill, and `brag` is recorded as
  `latent-spaces/brag` in the gitignored `skills-lock.json`. The origin of the
  remaining folders is not recorded in the repository.
- **Libraries.** npm dependencies are listed in each `package.json`: among
  them Playwright, zod, vitest, fast-check and the TypeSafe SDK.
- **Demo video.** The staged app in the video is not in this repository. The
  video was made with [HyperFrames](https://hyperframes.heygen.com/) and
  narrated with ElevenLabs on the Starter plan, which permits commercial use
  of the output. Music: "Happy Beats / Business Moves Vol. 1" by Sascha Ende,
  under the [ende.app standard license](https://ende.app/en/standard-license)
  (CC BY 4.0, credited in the video). Sound effects: Kenney
  ([interface](https://kenney.nl/assets/interface-sounds),
  [impact](https://kenney.nl/assets/impact-sounds),
  [UI](https://kenney.nl/assets/ui-audio) and
  [casino](https://kenney.nl/assets/casino-audio) packs, CC0).

## Appendix: how the numbers were measured

Run from the repository root. Quote the globs in zsh.

```sh
git rev-parse --short HEAD                               # 206b738
ls -d .kiro/specs/*/ | wc -l                             # 17
for d in .kiro/specs/*/; do echo "$d $(grep -c '^### Property ' "$d/design.md")"; done
for d in .kiro/specs/*/; do
  echo "$d done=$(grep -cE '^\s*- \[[xX]\]' "$d/tasks.md") open=$(grep -cE '^\s*- \[ \]' "$d/tasks.md") other=$(grep -cE '^\s*- \[[^ xX]\]' "$d/tasks.md")"
done
grep -l '^inclusion: always' .kiro/steering/*.md          # 4 files
ls .kiro/hooks                                           # 2 files
find .kiro/skills -mindepth 1 -maxdepth 1 -type d | wc -l  # 29 folders
find .kiro/skills -mindepth 1 -maxdepth 1 -type l          # .kiro/skills/brag (symlink)
git ls-files '*.property.test.ts' | wc -l                # 129
git log --oneline | wc -l                                # 269
git log -i --grep=claude --oneline | wc -l               # 9
git log --reverse --format=%ad --date=short | head -1    # 2026-11-24
gh issue list --repo rfxlamia/ce --state all --limit 30 --json body \
  -q '[.[] | select(.body | test("Generated by \\[?Claude Code"))] | length'  # 7
```
