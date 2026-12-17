# <Run title> — plan

Run: `<name>` · Branch: `<run branch>` · Planned: <date> · Approved at STOP 0: <date or pending>

<!-- A section whose heading ends in `(shared)` is read by the agents that execute the run. They select those sections
     by that mark and read nothing else of this file:
       awk '/^## /{shared = / \(shared\)$/} shared' PLAN.md
     Keep the mark on these headings, and keep every `## ` heading on one line. The unmarked sections are the
     planner's: what an executing agent needs from them is carried in each milestone's file. -->

## 1. Requirements (shared)
<What the human gets — including settled UX and behavior, and the experience criteria the human approved: what a user
must be able to do and see, and performance budgets where performance matters — and what is out of scope (non-goals),
sized to the work from `research/planning.md`. These are the human's: the run does not drop, weaken or change one without asking. Number
them (R1, R2, …): each gate and STOP report accounts for them one by one.>

## 2. Architecture
<The decisions the run depends on, numbered (§2.1, §2.2, …). The planner reads this section; the agents that
execute a milestone do not, so each milestone's file carries, under "Design", what its tasks need from here. Record
each consequential
choice as an ADR in DECISIONS.md and link it here, marked `human` when the human chose it and `orchestrator`
otherwise. The architecture is the approved means of meeting the requirements: the orchestrator corrects a detail
the code shows to be wrong, updates this section, and reports it.>

**Code shape.** <Start from what exists: the existing code the run reuses, extends or refactors for each capability it
needs, with paths, from the reuse survey (`research/reuse.md`) or the brief. Then where the run's new code goes: the units it adds, the one
job of each, and why nothing existing fits it; and the existing patterns it follows. Keep the design proportional—no speculative abstractions, excessive code,
or defensive scaffolding for unlikely edge cases. Name any pattern in the touched code that new work must not copy, and
what to do instead. A line per unit is enough. Packets carry the entries for a task's files, and the structure review
and the architecture lens judge against them.>

**Dependencies.** <Each library, framework, runtime, tool and external API the run relies on or adds: the version it
uses, the latest release found (`research/dependencies.md`, or a check of its own, with the date checked), and the reason for any gap, such as an
upgrade within an older major version or one deferred. Name anything the run builds that a maintained library already
does, and why. "None" when the run touches no dependency.>

## 3. Invariants (shared)
<Rules every agent and every task follows. Number them; agents and reviews cite them as I1, I2, …>

**Live surfaces.** <The live ref (`live` in `.archflow/config.yaml`) and its prototype paths, then each surface the run
changes that exists on that ref outside those paths: the shape it has there is what the run stays compatible with.
Add anything the human confirmed live outside git (an install, a deployment, data that must survive), with the shape to
keep. Everything else the run touches is in flight, its own work included until the human pushes it, and is changed in
place: no cutover, migration, shim, dual path or flag for it. "None" when the run changes nothing live. Keep it
current: add a surface found live during the work, or one the human pushes mid-run.>

**Test infrastructure.** <Each test framework, runner, fixture system or harness the run may add that the repository
does not already have, with why. The human approves this list at STOP 0; implementers check every task against it, and
anything beyond it is a halt for the human, even when a task row names it. "None" is the usual answer.>

## 4. Reference and validation
<What the work is compared against (a reference implementation, a spec, an existing system) and how to validate
against it: golden tests, probes, docs to diff. When the run has several domains, give each its own reference and
validation. Generated agents carry this, and a short version in `BRIEF.md` goes to every reviewer, verifier, gate lens and adjudicator.>

**Test policy.** <What a test in this run should cost as well as cover, using the active skill's guidance:
the layer each kind of behavior is tested at, which changed external boundaries get a real integration test and how few,
independent oracles (never derived from the implementation), avoiding useless/over-mocked/edge-case-padded tests, what
makes a test slow here and which group slow tests join, and how long the full suite takes today. Agents and `BRIEF.md`
carry it too.>

## 5. Commands (shared)
| Purpose | Command |
|---|---|
| Task check (implementers and fixers): the task's own test files, by name, plus typecheck such as `tsc --noEmit` or `cargo check`, and lint; never tests selected by what imports the changed files, a whole suite or a full build | `<command taking test files>` |
| Merge check (orchestrator, after the tasks in flight together are merged) | <each applicable task command once over its group's test files> |
| Full validation (orchestrator, at each context compaction and milestone gate): full build, full suite and slow test groups. Takes <duration> today | `<command>` |
| Install dependencies in a fresh worktree: the cheapest setup that is correct, such as an offline or cached install | `<command>` |

<List distinct task commands by domain. For a feature spanning domains, include all applicable commands in its
task row or the design subsections it cites.> Each run of the tests has one owner
(the protocol's "Where tests run"): implementers and fixers run the task check, reviewers read the result instead of
repeating it, and the orchestrator runs the merge check and full validation. Agents run install, build, typecheck, lint
and test commands directly — backgrounding anything expected to run longer than about two minutes on hosts whose shell
tool notifies on completion, and running in the foreground elsewhere. Full validation is just the full command, run the
same way.

## 6. Agents and routing (shared)
The agent follows the kind of work; the model follows the run's routing. Every sub-agent is spawned with Archforge
`spawn_agent`, its CLI, model and effort resolved per spawn from `.archflow/config.yaml` `run.roles` (the shipped
defaults for any role the repository does not set) by the skill's `scripts/prepare-spawn.mjs`. Prompting work (editing
an AI prompt or anything that goes into an AI prompt) runs on the `implementer` route or an escalation of it, never a
cheaper one.

### Agents
| Agent (persona file `.claude/agents/<agent>.md`) | Covers | Why it is its own agent |
|---|---|---|
| `<name>-<domain>-implementer` | <the domain and its paths> | <what its guidance holds that the rest of the run does not: its reference, how it is validated, how it goes wrong> |
| `<name>-<domain>-reviewer` | Reviewer 1 and Reviewer 2, merge, fix-verify, delta-review and verify for that domain's tasks | <the lenses that work is reviewed through> |
| `<name>-implementer` | tasks outside every domain | general; the packet carries what a task needs |
| `<name>-reviewer` | reviews of those tasks; deferral, gate lenses, milestone-review, constitution adjudication (accounting for every active rule) | general |

<One implementer and reviewer pair per domain, sized by the active skill. When the whole run is one kind of
work, keep only the general pair and give it that guidance. Implementers and fixers run with `cwd` set to the task
worktree; every other agent runs at the parent repository root.>

### Model and effort
<The effective route of each role, as approved at STOP 0: `cli` / `model` / `effort`, and its `escalate` steps.>

| Work | Agent | `run.roles` key | Route |
|---|---|---|---|
| Orchestrate the planning, through STOP 0 | the planning session | `plan-orchestrator` | <route> |
| Orchestrate execution, from the plan's approval | this session | `orchestrator` | <route> |
| Explore, survey reuse, research dependencies and the experience, probe feasibility during planning | the host's built-in sub-agents, each with its `planning-agents/` file | — | host default |
| Research an open question during planning, one seat per model family | `planning-agents/solution-researcher.md` | `solution-research` (panel) | <seats used> |
| Sketch alternative architectures during planning, one seat per model family | `planning-agents/alternative-designer.md` | `alternative-design` (panel) | <seats used, or not run> |
| Write the first plan; a human's revision of the requirements, architecture or invariants | planner, no persona | `first-plan` | <route> |
| Detail a later milestone; every other revision, including every revision from a review | planner, no persona | `milestone-detail` (escalation when the milestone is marked so) | <route> |
| Review the plan | no persona | `plan-review` | <route> |
| Judge the constitution: on the plan, and at each gate from a family none of the milestone's writers used | `<name>-reviewer`, adjudicator mode | `adjudicator` | <route> |
| Implement; fix | the task's implementer | `implementer` | <route> |
| Task review, every task: Reviewer 1, from another model family than the writer's | the domain's reviewer | `reviewer-1` | <route> |
| Task review, `full` tasks: Reviewer 2, from the writer's model family | the domain's reviewer | `reviewer-2` | <route> |
| Fix verify of test- or reference-backed fixes, minor fixes, or a purely mechanical fix | the domain's reviewer | `verifier-fast` | <route> |
| Fix verify of a rework, derived logic, or a critical or major fix with no independent test; verify a doubted finding | the domain's reviewer | `verifier-deep` | <route> |
| Delta review of a fix to derived logic, a rework, or a defect only another family found, from another family than the fixer's: `reviews/<id>-cr<k>.md` | the domain's reviewer, delta-review mode | `reviewer-1` | <route> |
| Merge overlapping reviews (only when many points overlap or human-review triggers need diff verification) | the domain's reviewer | `merge-reviewer` | <route> |
| Deferral pass | `<name>-reviewer` | `deferral` | <route> |
| Gate lenses: fidelity, architecture, dogfood, runtime | `<name>-reviewer` | `gate-fidelity`, `gate-architecture`, `gate-dogfood`, `gate-runtime` | <routes> |
| Whole-milestone review at each gate, from another family than the milestone's main writer: `reviews/gate-M<n>-cr.md` | `<name>-reviewer`, milestone-review mode | `reviewer-1` | <route> |

In-session context compaction follows `run.compaction` (thresholds per model, else its `default`).

### Escape hatches
Tasks that leave those defaults (see "Escape hatches" in the protocol), each by an escalation step of its role
(`prepare-spawn.mjs resolve --escalation <n>`). Each hatch's reason is on its task row: an escalated implementer for a
task that is hard to write, an escalated reviewer for one whose errors would hide. At run time the orchestrator opens
others on what a review shows, and records each on the round's decision line and the task's log line.

<Total: n escalated implementers, n escalated reviews, of n tasks. "None" is a good answer when the rows carry their own
checks.>

## 7. Milestones and STOPs (shared)
| Milestone | Goal | Detail | Gate lenses | STOP |
|---|---|---|---|---|
| M1 | <goal> | detailed now: `milestones/M1.md` | <fidelity, architecture, …> | — |
| M2 | <goal> | detailed at start, `milestone-detail` <or its escalation: the architecture decision it leaves open> | <…> | STOP 1: <what the human does> |

<A milestone is one complete set of work that is designed together: what must be built and seen working before the
rest can be designed well. The plan chooses each gate's lenses,
except that the last milestone always runs fidelity, over every requirement in §1, and runtime.>

## 8. Tasks (shared)
Each task delivers one logical feature or independently testable outcome. Its implementation, integration and tests
go through review together. `Tn` is a hard dependency and `Tn (soft)` is a preference.

Review depth: `full` is the default for tasks that change behavior or fall under an approval rule or constitution trigger,
and gets two reviewers: Reviewer 1 from another model family than the writer's, and Reviewer 2 from the writer's.
`light` is for work whose mistakes are cheap and easy to see, such as wording, formatting, or generated files, and gets
Reviewer 1 alone.
<Name any kind of task in this run that is `light` for a reason not listed here.>

The constitution is judged on the plan and at each milestone gate, not on every task. <Name any rule whose trigger
the human asked to have checked as each task lands.>

The task rows are not in this file. Each milestone's rows, and the design only that milestone needs, are in
`milestones/M<n>.md`, written from `shared/templates/MILESTONE.md` when the milestone is detailed.

## 9. Risks (shared)
<What could invalidate the plan, and how the run will notice early.>
