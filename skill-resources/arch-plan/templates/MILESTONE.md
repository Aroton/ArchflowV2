# <Run title> — M<n>: <goal>

Detailed: <date> · Builds on: <the milestones whose merged work this one starts from, or none>

<!-- One file per milestone, written by the planner when the milestone is detailed. It is what the milestone is
     executed from: the orchestrator and the task agents read this file, and from PLAN.md only the sections marked
     `(shared)`. They do not read the plan's architecture or another milestone's file,
     so everything this milestone's tasks need from either is brought in here. Only the planner reads the whole plan. -->

## Design
<Everything specific to this milestone's tasks: the parts of the plan's architecture they depend on (name the section
each comes from), the interfaces earlier milestones merged that they build on, what this milestone adds, and its
code-shape entries. Keep standing run and domain conventions once in BRIEF.md and the domain agents rather than
repeating them in every milestone file or task packet. Number and structure subsections modularly (M<n>.1, M<n>.2, …)
so each task packet pulls only the subsections its row cites. A decision later milestones also depend on is recorded in
PLAN.md §2 as well.>

## Tasks
<!-- One row per logical feature. Cite design subsections covering the interfaces, constraints and test commands
     for every affected domain. -->
| id | goal | files | acceptance tests | depends on | agent | review | lane |
|---|---|---|---|---|---|---|---|
| M<n>-T1 | <feature> (M<n>.1, M<n>.2) | <paths> | <test files and checks for each behavior and how they work together> | — | `<name>-<domain>-implementer` | full | A |
| M<n>-T2 | <dependent feature> (M<n>.3) | <paths> | <test file, invariant and check that proves it> | M<n>-T1 | `<name>-<domain>-implementer`, `implementer` escalation 1: <reason> | full, `reviewer-2` escalation 1: <reason> | A |

<!-- `review`: `full` gets Reviewer 1 (another model family than the writer's, `reviews/<id>-r1.md`) and Reviewer 2 (the
     writer's family, `reviews/<id>-r2.md`); `light` gets Reviewer 1 alone. An escalation names the `run.roles` key and
     the step (`prepare-spawn.mjs resolve --escalation <n>`) with its reason. -->
