# Demo video: the live run

[Back to the demo guide](../DEMO.md#demo-video)

This folder keeps the Evidence bundle of the CE run shown in the demo video,
unchanged, so the numbers in the video can be checked.

It was a live run on 2026-12-01: `ce run` 0.1.1 with the Jev classifier
through OpenRouter (model `typesafe/jev-1.14-20261014`), not a replay.

| File | What it is |
| --- | --- |
| [`run.json`](./run-2026-12-01T10-46-24-431Z/run.json) | The run record: Claims, Assessment, steps with the alternatives considered, Outcome |
| [`report.html`](./run-2026-12-01T10-46-24-431Z/report.html) | The offline report. Download the folder and open it in a browser; GitHub shows the source, not the page |
| [`step-0.png`](./run-2026-12-01T10-46-24-431Z/step-0.png), [`step-1.png`](./run-2026-12-01T10-46-24-431Z/step-1.png), [`step-3-final.png`](./run-2026-12-01T10-46-24-431Z/step-3-final.png) | Screenshots CE took. In `step-1.png` the booking dialog runs past the bottom of the 1280 by 720 screen, and the Pay button is not visible |
| [`jev-calls.jsonl`](./run-2026-12-01T10-46-24-431Z/jev-calls.jsonl) | The classifier call log. It has no field for page text or image bytes |
| [`inputs/pr-event.json`](./inputs/pr-event.json) | The pull request event passed as `GITHUB_EVENT_PATH`. Its description declares one Claim under `## Claims` |
| [`inputs/ce.yml`](./inputs/ce.yml) | The configuration of the run |

What the record shows:

- Outcome `EVIDENCED`, reason `evidence-collected`, final state `reached`,
  4 steps in 9,768 ms.
- Claim `c1` comes from `description#claims`, the declared Claim, with
  `checks_adequate` 0.04.
- The loop worked on Claim `c2`, the pull request title, because it scored
  higher on `runtime_observable` (0.93 against 0.49 for `c1`). See
  [ADR 0005](../decisions/0005-claim-selection-score.md).
- Steps: click "Book the full exorcism", click "Haunting history", click
  "Promo code", then `done`.

Two things are not in this repository. The Subject is a staged booking app
made for the video. The browser footage in the video replays these four steps,
because CE runs headless and records screenshots, not video. The run's server
log (`target.log`) is left out: it only holds the start-up lines of the
staged app's dev server.

The bundle was checked before it was committed: it holds no API key value, no
token-like string, no local file path and no email address.
