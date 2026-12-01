# Review contract

The approved review depth and findings format apply on both hosts.

## Review depth

Each task row carries a `review` depth, approved with the plan at STOP 0:

- **`full`**, the default: the task changes behavior. That covers source code, test logic, schemas, build or CI configuration, and anything that touches a path under an approval rule or a kind of change a constitution trigger names.
- **`light`**: a mistake in the task is cheap and easy to see. Examples include wording, formatting, generated files, or a rename the typecheck verifies.

New T3 plans require an independent cross-family reviewer at either depth. Full tasks also get a parallel second opinion from the implementer's family and a test specialist. Native Claude plans use an in-model reviewer on both depths, additional counter-review for full tasks, and cross-model coverage for light tasks at the milestone. The approved plan's coverage follows the work at handoff.

Depth follows what the diff does, not what the row expected. Raise a task to `full` whenever you judge it needs it, and always when a `light` task's diff turns out to change behavior; its reviewer says so. Lowering a task that changes behavior is the human's to waive. A task you add mid-run takes its depth from the same criteria.

## Findings format

Reviewers write one table per round:

```
| id | severity | source | file:line | claim | failure scenario | suggested fix |
```

- `source` says where the row came from:
  - `self`, `counter`, `tests`, `constitution`: a finding from that reviewer. A structure point from the counter-reviewer alone keeps source `counter` and starts its claim with `Structure:`; it is `structure+counter` only when the in-model structure pass made the same point. A point two reviewers raised independently is one row naming both, such as `self+counter`: agreement between model families is strong evidence, and a `counter` row the in-model reviewer missed marks where that family may be blind;
  - `structure`: the in-model reviewer's judgment of how the task leaves the code organized: a unit that now does two jobs, state or a rule kept in two places, a parallel pattern. The claim names what it costs the next change, and the suggested fix is the smallest reorganization that removes it;
  - `carried`: the deferred findings this task was meant to pick up. Those that are fixed share one row, which names each with its evidence; one still open, or only partly fixed, gets its own row at its original severity;
  - `unplanned`: work in the diff that the task row did not ask for. Sound work the reviewer would keep shares one row, an item to a clause. An item gets its own row only when the reviewer recommends `trim` or `revert`, when keeping it changes what a task row, a criterion or the architecture says, or when it has a concrete consequence;
  - `human-review`: a counter-review `human_review_reasons` entry, quoted in the claim, with the reviewer's check of whether the change it names is really in the diff.
- The column holds one of those values and nothing else, or two reviewer sources joined with `+`. A plan that adds a row kind of its own names its value. Anything more about where a row came from goes in the claim, so the run can later count what each reviewer found.
- Every row is one you decide and one you read on every later turn, so a reviewer writes a row only for something that needs a decision. What is merely true of the diff goes in the review's prose.
- The suggested fix must be concrete enough for a fixer with no other context.
- When a finding has knock-on effects, such as later tasks building on it or a pattern others will copy, the failure scenario says so. That is what decides fix now or defer.
- Every material counter-review point is in the table, as its own row or folded into the row it matches. A reviewer that disagrees with one keeps the row and gives its evidence; you decide.
- A fix-verify round starts with its own table, `| id | resolved | basis | evidence |`, one row per finding sent to the fixer, followed by a findings table only when the fix caused a regression.

Severity:

- **critical:** wrong behavior or a crash in scope, a broken build or broken tests, an invariant violation, or a departure from the architecture that breaks something or that later tasks would build on wrongly;
- **major:** a missing acceptance criterion, a fidelity error against the reference, missing tests for core behavior, or a `structure` problem later tasks will build on;
- **minor:** every other defect;
- **note:** not a defect, but a row you need to decide: sound unplanned work, a human-review reason, or a criterion or plan detail that the code shows to be wrong. Notes are not counted in the verdict.

Work is judged by what it does, not by whether the plan mentioned it. Doing more than the row asked, or departing from a plan detail in a way that works, is a `note` for you to decide. It becomes a finding only through a concrete consequence.
