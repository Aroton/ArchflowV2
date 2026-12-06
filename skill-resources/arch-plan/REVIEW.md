# Review contract

The approved review depth and findings format govern every review in a run.

## Review depth

Each task row carries a `review` depth, approved with the plan at STOP 0:

- **`full`**, the default: the task changes behavior. That covers source code, test logic, schemas, build or CI configuration, and anything that touches a path under an approval rule or a kind of change a constitution trigger names.
- **`light`**: a mistake in the task is cheap and easy to see. Examples include wording, formatting, generated files, or a rename the typecheck verifies.

Every task is reviewed by fresh agents that did not write the work, each spawned with Archforge `spawn_agent` at the parent repository root (they read the task worktree and write their own review file under `.archflow/runs/<name>/reviews/`):

- **`light`:** one reviewer, **Reviewer 1**, from a model family other than the writer's (`run.roles.reviewer-1`), writing `reviews/<id>-r1.md`.
- **`full`:** Reviewer 1 and, in parallel, **Reviewer 2** from the writer's own model family (`run.roles.reviewer-2`), writing `reviews/<id>-r2.md`.

"The writer" is the CLI family that actually wrote the work, including after an escalation to another family; the family rule holds for every reviewer step and escalation. Whole-milestone cross-model coverage still runs at the milestone gate.

Depth follows what the diff does, not what the row expected. Raise a task to `full` whenever you judge it needs it, and always when a `light` task's diff turns out to change behavior; its reviewer says so. Lowering a task that changes behavior is the human's to waive. A task you add mid-run takes its depth from the same criteria.

## Findings format

Review files are terse and decision-only: a verdict line, one findings table per round, and (after triage) one-line orchestrator decisions—no narrative review prose, acceptance-checklist recaps, or raw command dumps.

```
| id | severity | source | file:line | claim | failure scenario | suggested fix |
```

- `source` says where the row came from:
  - `self`: a finding from a reviewer of the writer's model family (Reviewer 2);
  - `structure`: the writer-family reviewer's judgment of how the task leaves the code organized and proportioned: a unit that now does two jobs, state or a rule kept in two places, a parallel pattern, over-engineering, speculative abstractions, excessive code volume, or dead code. The claim names what it costs the next change, and the suggested fix is the smallest simplification or reorganization that removes it;
  - `counter`: a finding from another model family: Reviewer 1, the delta review of a fix, or the whole-milestone review. A structure or test-hygiene point from that side alone keeps source `counter` and starts its claim with `Structure:` or `Test hygiene:`; it is `structure+counter` (or `self+counter`) only when the writer-family pass made the same point;
  - `tests`, `constitution`: a finding from a test run or from the constitution adjudicator;
  - `carried`: a deferred finding this task was meant to pick up that is still open or only partly fixed, at its original severity. Cleanly fixed carried findings need no table row—confirm them in one line of the reviewer's return `NOTES`;
  - `unplanned`: work in the diff that the task row did not ask for that needs a decision: the reviewer recommends `trim` or `revert`, keeping it changes what a task row, a criterion, or the architecture says, or it has a concrete consequence. Routine sound unplanned work that requires no action gets no table row—confirm it in one line of the reviewer's return `NOTES`;
  - `human-review`: a constitution `review_trigger` match the adjudicator reports, or an approval-rule match the orchestrator passes on, quoted in the claim, with the reviewer's check of whether the change it names is really in the diff.
- The column holds one of those values and nothing else, or two reviewer sources joined with `+`. A point two reviewers raised independently is one row naming both, such as `self+counter`: agreement between model families is strong evidence, and a `counter` row the writer-family reviewer missed marks where that family may be blind. A plan that adds a row kind of its own names its value. Anything more about where a row came from goes in the claim, so the run can later count what each reviewer found.
- Every row is one you decide and one you read on every later turn, so a reviewer writes a row only when the orchestrator actually has a decision to make. Routine confirmations (clean carried-fixed items, sound unplanned work that requires no action, or observations needing no change) go in the reviewer's return `NOTES`, not in the table or extra prose.
- Make the suggested fix concrete enough for a fixer with no other context.
- When a finding has knock-on effects, such as later tasks building on it or a pattern others will copy, the failure scenario says so. That is what decides fix now or defer.
- Each reviewer writes only its own file. When Reviewer 1 and Reviewer 2 overlap heavily, a merge reviewer folds `reviews/<id>-r2.md` (and any delta review file) into the latest round of `reviews/<id>-r1.md`; otherwise you read both files. Every material point ends up in a table, as its own row or folded into the row it matches. A reviewer that disagrees with one keeps the row and gives its evidence; you decide.
- A fix-verify round is appended to `reviews/<id>-r1.md` and starts with its own table, `| id | resolved | basis | evidence |`, one row per finding sent to the fixer, followed by a findings table only when the fix caused a regression.

Severity:

- **critical:** wrong behavior or a crash in scope, a broken build or broken tests, an invariant violation, or a departure from the architecture that breaks something or that later tasks would build on wrongly;
- **major:** a missing acceptance criterion, a fidelity error against the reference, missing tests for core behavior, or a `structure` problem later tasks will build on;
- **minor:** every other defect;
- **note:** not a defect, but a row the orchestrator actually has to decide: a `human-review` trigger, a criterion or plan detail that needs correcting, an `unplanned` item to trim/revert or that changes the plan or architecture, or pre-existing `structure` debt worth its own cleanup task. Do not emit `note` rows for routine clean carried-fixed items or routine sound unplanned work that requires no action. Notes are not counted in the verdict.

Work is judged by what it does, not by whether the plan mentioned it. Confirm routine sound unplanned work that needs no plan update in return `NOTES`; departing from a plan detail in a way that works and changes what the plan says is a `note` for you to decide. It becomes a finding only through a concrete consequence.
