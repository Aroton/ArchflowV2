# <Run title> — plan

Run: `<name>` · Branch: `<run branch>` · Planned: <date> · Approved at STOP 0: <date or pending>

<!-- A section whose heading ends in `(shared)` is read by the agents that execute the run. They select those sections
     by that mark and read nothing else of this file:
       awk '/^## /{shared = / \(shared\)$/} shared' PLAN.md
     Keep the mark on these headings, and keep every `## ` heading on one line. The unmarked sections are the
     planner's: what an executing agent needs from them is carried in each milestone's file. -->

## 1. Requirements (shared)
<What the human gets — including settled UX and behavior — and what is out of scope (non-goals), sized to the work
from `research/planning.md`. These are the human's: the run does not drop, weaken or change one without asking. Number
them (R1, R2, …): each gate and STOP report accounts for them one by one.>

## 2. Architecture
<The decisions the run depends on, numbered (§2.1, §2.2, …). The planner reads this section; the agents that
execute a milestone do not, so each milestone's file carries, under "Design", what its tasks need from here. Record
each consequential
choice as an ADR in DECISIONS.md and link it here, marked `human` when the human chose it and `orchestrator`
otherwise. The architecture is the approved means of meeting the requirements: the orchestrator corrects a detail
the code shows to be wrong, updates this section, and reports it.>

**Code shape.** <Where the run's new code goes: the units it adds and the one job of each, the existing units it
extends, and the existing patterns it follows. Keep the design proportional—no speculative abstractions, excessive code,
or defensive scaffolding for unlikely edge cases. Name any pattern in the touched code that new work must not copy, and
what to do instead. A line per unit is enough. Packets carry the entries for a task's files, and the structure review
and the architecture lens judge against them.>

## 3. Invariants (shared)
<Rules every agent and every task follows. Number them; agents and reviews cite them as I1, I2, …>

## 4. Reference and validation
<What the work is compared against (a reference implementation, a spec, an existing system) and how to validate
against it: golden tests, probes, docs to diff. When the run has several domains, give each its own reference and
validation. Generated agents carry this, and a short version in `BRIEF.md` goes to every cross-model counter-review.>

**Test policy.** <What a test in this run should cost as well as cover, using the active skill's guidance:
the layer each kind of behavior is tested at, which changed external boundaries get a real integration test and how few,
independent oracles (never derived from the implementation), avoiding useless/over-mocked/edge-case-padded tests, what
makes a test slow here and which group slow tests join, and how long the full suite takes today. Agents and `BRIEF.md`
carry it too.>

## 5. Commands (shared)
| Purpose | Command |
|---|---|
| Task check (implementers and fixers): the task's own test files, by name, plus typecheck such as `tsc --noEmit` or `cargo check`, and lint; never tests selected by what imports the changed files, a whole suite or a full build | `<command taking test files>` |
| Merge check (orchestrator, once after the tasks in flight together are merged): the task check over those tasks' test files | `<the same command>` |
| Full validation (orchestrator, at the session handoff and the milestone gate): full build, full suite and slow test groups. Takes <duration> today | `<command>` |
| Install dependencies in a fresh worktree: the cheapest setup that is correct, such as an offline or cached install | `<command>` |

<Add a task check row per domain when a domain validates its work differently.> Each run of the tests has one owner
(the protocol's "Where tests run"): implementers and fixers run the task check, reviewers read the result instead of
repeating it, and the orchestrator runs the merge check and full validation. In Claude Code, every install, build, typecheck, lint,
and test command goes through the skill's `scripts/wait.sh`, which keeps a waiting agent's prompt cache warm and
manages CPU, RAM, and slot concurrency across all worktrees so parallel tasks use the machine without thrashing. Full
validation uses `wait.sh run --full` between batches to run exclusively across all usable CPUs.

## 6. Agents and routing (shared)
The agent follows the kind of work. The model follows the run's routing: implementers write ordinary code on the cheaper model, prompting work (editing an AI prompt or anything that goes into an AI prompt) always runs on `opus` (Opus 5.5) at `high` and never `sonnet`, reviewers judge on the stronger one, and other tasks leave those defaults only through a hatch named below.

### Agents
| Agent (`subagent_type`) | Covers | Why it is its own agent | Default model / effort |
|---|---|---|---|
| `<name>-<domain>-implementer` | <the domain and its paths> | <what its guidance holds that the rest of the run does not: its reference, how it is validated, how it goes wrong> | `sonnet` / `high` (or `opus` / `high` for a prompting domain) |
| `<name>-<domain>-reviewer` | task-review, merge, fix-verify and verify for that domain's tasks | <the lenses that work is reviewed through> | `opus` / `high` |
| `<name>-implementer` | tasks outside every domain | general; the packet carries what a task needs | `sonnet` / `high` |
| `<name>-reviewer` | reviews of those tasks; deferral, gate lenses | general | `opus` / `high` |

<One implementer and reviewer pair per domain, sized by the active skill. When the whole run is one kind of
work, keep only the general pair and give it that guidance.>

### Model and effort
| Work | Agent | Model / effort |
|---|---|---|
| Orchestrate | this session | `opus` / `high` |
| Explore during planning | general-purpose + override | `haiku` / `xhigh` |
| Write the first plan; a human's revision of the requirements, architecture or invariants | general-purpose + override | `fable` / `high` (always the strongest model) |
| Detail a later milestone; every other revision, including every revision from a review | general-purpose + override | `opus` / `high` (`fable` when the milestone is marked so, or on escalation) |
| Implement; fix (ordinary code) | the task's implementer agent | `sonnet` / `high` |
| Implement; fix (prompting work: editing an AI prompt or anything that goes into an AI prompt) | the task's implementer agent (override if default is `sonnet`) | `opus` / `high` (Opus 5.5 — never `sonnet`) |
| Task review, `full` or `light`; fix verify of a rework, an `opus` fix, or a critical or major fix with no independent test; verify | the domain's reviewer | `opus` / `high` |
| Fix verify of test- or reference-backed fixes, or of minor fixes | the domain's reviewer + override | `sonnet` / `high` |
| Counter-review merge (only when many points overlap or human-review triggers need diff verification); check of a purely mechanical fix | the domain's reviewer + override | `sonnet` / `medium` |
| Deferral pass | `<name>-reviewer` | `opus` / `high` |
| Fidelity and architecture lenses | `<name>-reviewer` + override | `fable` / `high` |
| Dogfood and runtime lenses | `<name>-reviewer` | `opus` / `high` |

### Escape hatches
Tasks that leave those defaults (see "Escape hatches" in the protocol); prompting work always runs on `opus/high` by default routing rather than as an optional hatch. Each hatch's reason is on its task row: an
`opus/high` implementer for a task that is hard to write, a `fable` review for one whose errors would hide. At run time
the orchestrator opens others on what a review shows, and reports them at each handoff.

<Total: n `opus` implementers, n `fable` reviews, of n tasks. "None" is a good answer when the rows carry their own
checks.>

## 7. Milestones and STOPs (shared)
| Milestone | Goal | Detail | Gate lenses | STOP |
|---|---|---|---|---|
| M1 | <goal> | detailed now: `milestones/M1.md` | <fidelity, architecture, …> | — |
| M2 | <goal> | detailed at start, `opus` <or `fable`: the architecture decision it leaves open> | <…> | STOP 1: <what the human does> |

<A milestone is one complete set of work that is designed together: what must be built and seen working before the
rest can be designed well. The plan chooses each gate's lenses,
except that the last milestone always runs fidelity, over every requirement in §1, and runtime.>

## 8. Tasks (shared)
Sizes: S ≤ ~150 changed lines, M ≤ ~300, L ≤ ~400 (split larger rows before spawning; target well under ~80 turns). `Tn` hard dependency, `Tn (soft)` preference.

Review depth: `full` is the default for tasks that change behavior or fall under an approval rule or constitution trigger.
`light` is for work whose mistakes are cheap and easy to see, such as wording, formatting, or generated files.
<Name any kind of task in this run that is `light` for a reason not listed here.>

The constitution is judged on the plan and at each milestone gate, not on every task. <Name any rule whose trigger
the human asked to have checked as each task lands.>

The task rows are not in this file. Each milestone's rows, and the design only that milestone needs, are in
`milestones/M<n>.md`, written from `shared/templates/MILESTONE.md` when the milestone is detailed.

## 9. Risks (shared)
<What could invalidate the plan, and how the run will notice early.>
