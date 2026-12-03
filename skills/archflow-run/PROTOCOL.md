# Run protocol

This is the working procedure for `/archflow-run`. The skill's trust boundaries are the hard rules. Everything here is a calibrated default: adapt it to the work, and record material changes in the run's `DECISIONS.md`.

A run's state lives in its files and in git, not in any session's context. Any fresh session can pick up where the last one stopped.

Planning has its own file, `PLANNING.md`: the planning agents, the run's generated agents ("Run agents"), and the test policy defaults ("What tests to write"). Read it when planning. An execution session needs only this file.

## Run files

```
.archflow/runs/<name>/
  PLAN.md          the whole run: requirements, architecture, invariants, commands, routing, milestones, STOPs
  milestones/      active M<n>.md: what the milestone is executed from, its design and its task table (compacted on completion)
  PROGRESS.md      live state (typically ≤ 5–10 KB): status line, pending question, resume notes, milestone board, active-milestone task log, decisions to report, gate log
  DEFERRED.md      the open deferred findings, each with the task that owns it; read by owner, and whole at a deferral pass
  HISTORY.md       minimal record: closed won't-fix deferred findings and brief milestone routing summaries if useful; not read at resume
  DECISIONS.md     active ADR log: ## ADR-NNN <title> (decided by human | orchestrator, status, context, decision, consequences, how to undo)
  BRIEF.md         the reference-and-validation brief every counter-review receives
  research/        planning.md (the planner's brief) and pre-M1 explorers' notes (removed after M1 completes)
  packets/         per-task context packets (gitignored, regenerated on demand)
  worktrees.tsv    run-owned delegated checkout paths and release status
  worktrees/       run-local scratch review worktrees (gitignored)
  reviews/         <id>-r1.md, <id>-cr<k>.md, plan-cr<k>.md, plan-M<n>-cr<k>.md, gate-<milestone>-<lens>.md, gate-<milestone>-cr.md, deferral-<milestone>.md, STOP-<n>-report.md (no <id>-impl.md by default)
.claude/agents/<name>[-<domain>]-<role>.md   generated run agents (Claude Code); see "Run agents"
```

**Single-owner writes (no double output).** Every sub-agent or script that produces a `.archflow/runs/<name>/` artifact writes that file directly to disk and returns only a short status block (typically ≤15 lines)—never paste full notes, findings tables, diffs, or reports into chat for the orchestrator to re-output:
- **Explorers** write `research/<topic>.md` directly and return only the path + 2–3 bullets on open forks/constraints.
- **Planners** write `PLAN.md`, `milestones/M<n>.md`, `DECISIONS.md`, `BRIEF.md`, `.claude/agents/*` (and on first plan, initial `PROGRESS.md`, `DEFERRED.md`, `HISTORY.md`, `.gitignore`, `reviews/`).
- **Review sub-agents** write their own review document directly: `reviews/<id>-r1.md` (`task-review`, `fix-verify`, `verify`, optional `merge`), `reviews/gate-M<n>-<lens>.md` (one file per gate lens), and `reviews/deferral-M<n>.md` (`deferral`).
- **Counter-review (`scripts/counter-review.sh`)** writes `reviews/<id>-cr<k>.md`, `reviews/plan-cr<k>.md`, `reviews/plan-M<n>-cr<k>.md`, and `reviews/gate-M<n>-cr.md` directly from the CLI output with zero LLM tokens, leaving only a slim metadata-only `result.json` linking to that document in `packets/`.
- **The orchestrator** never copies sub-agent prose or counter-review findings into another markdown file and never keeps duplicate audit logs: it reads only the compact lines needed to decide (`grep '^|'`, verdict lines, `DECISIONS.md` index) and writes only its own triage decision lines, live control state (`PROGRESS.md`, `DEFERRED.md`, `worktrees.tsv`), material `DECISIONS.md` ADRs, and lean STOP checkpoints.

`PROGRESS.md` starts with one status line:

```
**STATUS: PLANNING | AWAITING USER (STOP n) | AWAITING USER (halt) | RUNNING | COMPLETE**
```

Follow it with one sentence on where to resume.

**The goal is high-quality shipped software, not a complete prose audit log (git is the fallback record).** `PROGRESS.md` holds strictly live state (typically ≤ 5–10 KB), because every session reads it whole and carries it on every turn, and the planner reads it again for each later milestone. Keep its active-milestone `Task log` to one compact line per task (`- <id> — <short sha> — <full|light> — <model> — <c/M/m; s> <n fix>`, typically ~100 bytes — do not retell findings or review narratives), and rewrite `Resume here` at every handoff to active state only rather than accumulating per-session lesson paragraphs (graduate durable repo conventions to `CLAUDE.md`/docs or concise domain agent bullets). `HISTORY.md` is a minimal record for closed `won't fix` deferred findings (so the final STOP report can still surface won't-fix items) and brief milestone routing summaries if useful—do not write verbose per-session reports or dump finished task-log lines there, since git `<name> <id>:` commits are the record. Open deferred findings live in `DEFERRED.md` and are read by owner. Left to accumulate prose history, one run's `PROGRESS.md` reached 141 KB in seven sessions.

**Removing or resetting the run.** Use the [shared worktree contract](shared/WORKTREES.md) and its cleanup command after the human authorizes removal. Run files and generated agents are deleted in one local commit, after the accounted-for worktrees are removed. When shipping completed milestones mid-run and continuing remaining milestones without prior-milestone baggage, follow Mode 2 of [the compaction contract](shared/COMPACT.md).

## Resume (start of every execution session)

1. Read `PROGRESS.md` and the current milestone's file, `milestones/M<n>.md`: it is what the milestone is executed from. From `PLAN.md` read only the shared part, the sections whose heading ends in `(shared)`: requirements, invariants, commands, routing, milestones, the task conventions and risks. Select them by the mark instead of opening the file:

   ```bash
   awk '/^## /{shared = / \(shared\)$/} shared' <run dir>/PLAN.md
   ```

   The unmarked sections, the architecture and the reference, are the planner's: the milestone's file carries what its tasks need from them, and the planner is the one reader of the whole plan. Open one of them only when a decision in front of you turns on it. Do not read `HISTORY.md` or, outside a deferral pass, the whole of `DEFERRED.md`, and do not read research or reference material yourself; sub-agents read it through packets.
   - Read `DECISIONS.md` as an index: `grep -n -A1 '^## ADR' <run dir>/DECISIONS.md` lists each decision's title with who made it. Open a decision in full when the work at hand touches its subject, and always before you decide something a decision marked `human` covers.
2. Run `git status`, `git log --oneline -15` and `git worktree list`.
   - Each merged task has a commit whose subject starts with `<name> <id>:`. When the task log and git disagree, git wins: correct the log.
   - Uncommitted changes or leftover agent worktrees mean a previous session died mid-task. Send them to a reviewer before spawning new work, then merge or discard them deliberately.
3. Compute the ready set: tasks in the current milestone whose dependencies are all merged and that are not already in flight.

## Model routing

`PLAN.md` holds the routing: which generated agent, model and effort handle each task. The two are chosen separately. The agent follows the kind of work, because that decides what guidance the task needs (see "Run agents" in `PLANNING.md`). The model follows one rule: the cheapest model that can write the work writes it, and the stronger model is spent on reviewing it.

Three roles frame the run's cost:

- **The orchestrator runs on `opus` at `high` effort.** Its context is re-read on every turn of a long session, so its model sets a large part of what a run costs. It keeps the judgment that needs the whole run in view: the requirements, the packets, the decision on each finding, merges, and the conversation with the human.
- **The first plan is written on the strongest model available (`fable` today), always.** An error in the plan is repeated in every task built on it, and writing it is one bounded spawn, not a session. The planner is also how the strongest model's understanding reaches every cheaper agent: through the architecture, the invariants, the interfaces and the checks it writes into the rows. Later planning works inside that architecture, with merged code to read, so it runs on `opus` and reaches `fable` only when it has to decide the architecture again (see "Planner routing").
- **Exploration runs on the cheapest model (`haiku`), at `xhigh` effort.** Locating code and describing what is there needs no strong model, but the planner builds on the notes, and Haiku is the one model that keeps gaining well past `high`. At its price the extra effort costs little; the planner reads the notes and looks up the rest itself.

**Sonnet writes ordinary code, Opus reviews — except prompting work, which always runs on Opus.** On the same model, writing a task costs about twice what reviewing it does. Every task is reviewed by an `opus` reviewer that did not write it, and every behavior change by another model family as well. That net is what lets a cheaper model write ordinary code: most of what it gets wrong on a first pass comes back as findings, and a fix round on the cheap model costs little.

**Never use `sonnet` for prompting work — always use `opus` (Opus 5.5) at `high`.** Anytime an implementer or fixer is editing an AI prompt, or anything that goes into an AI prompt (system or user prompts, prompt templates, few-shot examples, tool descriptions or schemas, rubrics, skills, agent instructions, or code/data that constructs or feeds prompt text), route it to `opus` at `high`. Prompt wording and interaction flaws are subtle, behavioral, and rarely caught cleanly by mechanical tests, so cheaper writers degrade output quality disproportionately. Defaults for the current Claude models:

| Work | Model | Effort |
|---|---|---|
| Orchestrate (this session) | `opus` | `high` |
| Explore during planning: locate code, map files, collect conventions and commands | `haiku` | `xhigh` |
| Research that needs judgment: compare approaches, read a specification or a design | `sonnet` | `medium` |
| Write the first plan; a revision the human asks for that changes the requirements, the architecture or the invariants | `fable` | `high` |
| Detail a later milestone; every other plan revision, including every revision from a review | `opus` | `high` (`fable` on the triggers in "Planner routing") |
| Implement, and fix (ordinary code); fix verify of a round whose fixes are all test- or reference-backed, or minor | `sonnet` | `high` |
| Implement, and fix: **prompting work** (editing an AI prompt, or anything that goes into an AI prompt) | `opus` (Opus 5.5) | `high` (**never `sonnet`**) |
| Task review, of a `full` or a `light` task; fix verify of a rework, an `opus` or `fable` fix, or a critical or major fix with no independent test; verify a doubted finding; deferral pass | `opus` | `high` |
| Merge a heavily overlapping counter-review (or check `human_review_reasons` against the diff); check a purely mechanical fix | `sonnet` | `medium` |
| Fidelity and architecture gate lenses | `fable` | `high` |
| Dogfood and runtime gate lenses | `opus` | `high` |

### Planner routing

A planner job is routed by whether it decides the run's architecture. The first plan does, with no code yet to read, and that is where the strongest model buys the most. Later planning mostly works out rows inside the architecture it set, from merged code, which `opus` does well; the cross-model counter-review of each milestone's file and the `fable` gate lenses still judge what it writes.

- **First plan:** `fable` / `high`.
- **A revision the human asks for:** `fable` / `high` when it changes the requirements, the architecture or the invariants; `opus` / `high` otherwise.
- **A revision from a review**, carrying out the counter-review points you accepted on the plan or on a milestone's file: `opus` / `high`, always. The reviewer found the defect and you decided it, so the planner carries out a decision rather than making one. A plan-stage revision still reaches the human at STOP 0.
- **Milestone detail:** `opus` / `high`, moving to a fresh `fable` / `high` planner when:
  - the plan's milestone table marks the milestone `fable`, with a reason. The first planner does this for a milestone whose architecture it knowingly leaves open, and the human approves it at STOP 0;
  - the last gate's fidelity or architecture lens confirmed a critical or major, so the design the milestone builds on has been shown wrong;
  - the `opus` planner returns `escalate`: the milestone needs a change to what a requirement, an architecture decision or an invariant in `PLAN.md` commits the run to, or an agent added or re-scoped. It writes nothing then, and names what has to be decided; put that in the `fable` planner's prompt.

  When an `opus` milestone planner returns `done`, read its diff of `PLAN.md` and `.claude/agents/`. A change there beyond correcting a detail, as you could yourself, is one that should have escalated: give the milestone to a fresh `fable` planner, with the `opus` planner's file as a draft. Record which route detailed each milestone, and why, under "Decisions to report".

### Escape hatches

Prompting work follows the standing rule above (always `opus` / `high`, never `sonnet`), not an optional hatch—even when a task is small or well-specified. If a run has a domain dedicated to prompting work, its implementer agent defaults to `opus` / `high` in its frontmatter and in `PLAN.md`; otherwise mark every task row that touches an AI prompt or anything that goes into an AI prompt with `opus/high: prompting work`.

For all other work, a task leaves the defaults only through a hatch. There are two kinds of reason, and they send a stronger model to different places:

- **The task is hard to write.** A cheaper model would get it wrong or badly shaped, and review would catch it. The cost is rework: fix rounds, or a shape later tasks have already copied. The hatch is an **`opus` implementer**.
- **The task is hard to check.** An error would pass its tests and both reviewers, because the tests come from the same reasoning as the code. The cost is a silent failure: lost data, a double charge, a broken access boundary. The hatch is a **`fable` reviewer**, with an `opus` implementer. The strongest model goes to the review because reviewing on it costs about half of implementing on it.

**At plan time** the planner assigns hatches, since it sees the whole design before any code exists. It reaches for them in this order:

1. **Write the check into the row.** State the invariant and the oracle that proves it: the reference values, the crash point after every commit compared with the uninterrupted run, the property that must hold for every input. A task with such an oracle is checkable whoever writes it, and often needs no stronger model at all.
2. **Split or sharpen the row.** A row that seems to need a stronger writer is usually too large or leaves too much open.
3. **Name an `opus` implementer** when the row still cannot be made small or tight enough: it defines an interface or a pattern that several later rows build on, so the shape should be right the first time; it leaves real design decisions to the implementer; or it integrates many units at once.
4. **Name a `fable` reviewer** when the task is of the kind that fails silently: concurrency and idempotency, a security or access boundary, money, deleting or migrating data, a novel algorithm.

Each hatch carries its reason in a clause on the task row, and the plan gives their total. The human sees the list at STOP 0 and approves it with the plan, so what the run spends above the defaults is known before it starts. Hatches the planner adds when it details a later milestone are listed, with reasons and the new total, under "Decisions to report". Hatches (apart from standing prompting-work rows) are typically a handful per milestone for `opus` and a few per run for `fable`; many more than that means step 1 or 2 was skipped. A `fable` implementer is not a planner's hatch: it happens only when the human names the task.

**At run time** a hatch opens on what the first attempt shows, not on a prediction:

- the first review finds a critical: that round's fixer runs on `opus`. A round has one fixer, on the model its hardest finding needs;
- a fix fails its verify, or an implementer or fixer returns `blocked`: the next fresh agent runs one model up, at the same effort, and no higher than `opus`;
- a critical is still open after two fix rounds on `opus`: one `fable` fixer takes the next round. Its fix gets the cross-model delta review as well as the verify, and a critical it leaves open is a halt for the human.

A spawn that fails without doing its job has shown nothing about the task. An agent that dies on a usage limit, a rate limit or a tooling error is not `blocked`, and its task does not move up a model: run it again on the same model when the limit allows. When the limit will not clear soon, let what is in flight finish, hand off, and tell the human which allowance ran out and when the run can continue.

Nothing else reaches `fable` at run time. A task that still fails on `opus` at `high` without a critical is rescoped, deferred or taken to the human, who may name a stronger model for it. Record a run-time hatch on the round's decision line.

How to use the table:

- **Always name the effort.** The models' own defaults differ (Opus runs at `medium` when none is given, Sonnet and Fable at `high`), so write `model` and `effort` into each generated agent's frontmatter and pass both on every spawn that differs from it. This skill asks for those per-spawn values; follow the plan's table.
- **A reviewer is at least as strong as the work it reviews.** The defaults give that, except for the verify of a `fable` fixer, which the delta review backs. A generated reviewer serves several modes, so its frontmatter carries the task-review default and the other modes are per-spawn overrides.
- **Fixes and their checks are routed by the finding, not the task.** Most findings on a hard task are still small: a missing case, a test that cannot fail, a wrong clock read. A fix starts on `sonnet` whatever wrote the task, unless the fix edits an AI prompt or anything that goes into an AI prompt (prompting work always runs on `opus` at `high`, never `sonnet`) or a run-time hatch applies. A fix verify is a closed question with a stated basis, so it is routed by how the fix can be checked, not by how bad the finding was: whether a test fails before the fix and passes after, with expected values the fixer did not compute, is as easy to answer for a major as for a minor. It never needs `fable`, even for a task with a `fable` reviewer. Run it on `sonnet` at `medium` when every finding is purely mechanical (a rename, a reindent, a moved import), and on `sonnet` at `high` by default: when every fix is backed by a test or the reference, whatever its severity, and when a fix that rests on `reading` is `minor`. Keep `opus` at `high` only for a rework, a fix written on `opus` or `fable`, or a critical or major finding whose fix has no independent test (the fixer's `ORACLE` says `own computation` or `no test`, or it did not see the test fail first). One such finding moves the round to `opus`, so when a round mixes a few of them with many test-backed fixes, give them their own fixer and verify. When a fix's reasoning needs a second opinion, that is the cross-model delta review, not a stronger verifier from the same family.
- **The strongest model is usually the scarcest.** On a subscription it has its own, smaller allowance, and a run can exhaust it while the other models have barely been used. It is spent on the first plan, the fidelity and architecture lenses, the reviews the plan names, a milestone's detail when it escalates, and the rare `fable` fixer. When a `fable` spawn fails on the allowance, or the human says it is short, the named reviews fall back to `opus` first, then the lenses; record each fallback under "Decisions to report". Planner work routed to `fable` waits for the allowance, or for the human to name another model.
- **`high` is the floor for implementing, fixing and reviewing.** A model usually loses a good deal between `high` and `medium`. `medium` is for `sonnet` on mechanical work: merging a finished counter-review, checking a rename or a reindent.
- **Raise the model before the effort.** Most of a model's gain arrives by `high`; `xhigh` and `max` cost many more tokens for an uneven gain. Haiku is the exception: it is cheap enough, and gains enough, to explore at `xhigh`. `xhigh` on `opus` or `fable` is the human's to name.
- **Cost scales with the tier.** Per token, Opus costs about twice Sonnet and Fable about twice Opus, and Haiku costs a small fraction of Sonnet.
- **The first plan's route does not move down.** The plan may adapt every other row, including which later milestones are detailed on `fable`. Writing the first plan stays on the strongest model.
- **A task that spans domains is split** (see "Run agents" in `PLANNING.md`), as one that mixes levels of difficulty is.
- **Report what the routing bought.** The task log records which model wrote each task and how many fix rounds it took, and a brief milestone routing summary in `HISTORY.md` (if useful) totals them at milestone end before the task log is cleared. That is how the human, and the planner of the next milestone, learn whether the cheaper writer is holding up or the hatches need to move.

Model names age. When newer models exist, keep the shape (the cheapest model explores, a cheap one writes, a stronger one orchestrates and reviews, the strongest writes the first plan and any later planning that changes its architecture, judges each milestone and reviews the rare task whose errors hide) and record the run's mapping in `PLAN.md`.

## Changing the agents mid-run

"Run agents" in `PLANNING.md` describes the run's agents and what makes a kind of work its own domain. A task you add goes to the implementer of the domain its work belongs to, or to the general one.

The run learns what its agents should have been told. When the same finding returns across a domain's tasks, the lesson belongs in that domain's agents: add the line yourself, in the implementer and the reviewer, and record it as the skill's "Who decides" describes. A gate teaches the same way. A critical or major confirmed there is something a task review let through, so add what a task reviewer would have had to look for to that reviewer's lenses, unless the problem could only be seen in several tasks taken together, which is what the gate is for. Keep each agent's added `Domain guidance` section lean (typically ≤ ~2–4 KB): when updating agents mid-run, compacting a milestone, or detailing a later milestone, prune obsolete lessons and retired-milestone guidance so they are not paid for on every future spawn. Adding, removing or re-scoping an agent is a plan revision and goes to a fresh planner, as does a milestone that opens a new domain. Agent definitions load when a session starts, so a new or changed agent takes effect in the next fresh session. Until then, send that work to the general agent with the guidance in its packet.

## Sub-agent contract

**Packet.** Before spawning, assemble `packets/<id>.md` mechanically with shell commands (`grep`/`awk` extracting the task row, its direct dependency rows, `grep -n '→ <id>' <run dir>/DEFERRED.md`, and the cited milestone design subsection from `milestones/M<n>.md`) so you spend zero output tokens copying milestone prose by hand. Keep it lean, typically ~10–15 KB (well under 25k tokens). Standing milestone or domain conventions belong once in `BRIEF.md` and the domain agent—do not copy-paste them into every packet. Only write directly into the packet when attaching verbatim external reference material that the agent cannot fetch from the sandbox. Agents read the packet instead of the design documents.

**Prompt.** Pass the packet's absolute path, because worktrees do not contain the gitignored packet directory. Also pass the agent's mode, the base commit, any extra task-specific pointers, and the exact output paths. The generated agent definition already carries the standing guidance, the context-budget rules and the return format, so a prompt is typically 20–40 lines.

**Return format.** Every agent ends with a short block, typically 15 lines or fewer. Implementers return what the reviewer or fixer needs directly in this block—omit `reviews/<id>-impl.md` by default, writing a separate file only when a large artifact genuinely does not fit:

```
STATUS: done | blocked | needs-decision
FILES: <written/changed paths>
VERDICT: <one line; reviewers: PASS | FIXES-NEEDED (n critical, n major, n minor)>
NOTES: <≤3 bullets>
EXTRA: <implementers and fixers: work done beyond the task row or the listed findings, each with why it was needed; or none>
ALREADY-THERE: <optional, implementers: pre-existing structural debt spotted in touched files, with path and cost; omit if none>
QUESTIONS: <only if blocked/needs-decision>
```

`EXTRA` is how a sub-agent hands you work it judged necessary but was not asked for: a defect fixed in code the task depends on, a caller or test its change broke, a criterion it found to be wrong. The agent does the work and reports it; you decide whether it stays, in step 5 of the per-task loop. When an implementer reports `ALREADY-THERE`, pass that short line into the task reviewer's prompt alongside `EXTRA` so the reviewer logs actionable pre-existing structural debt once as a `note` row in `reviews/<id>-r1.md` (which the architecture gate lens reads)—do not manually copy it into `PROGRESS.md` on every task.

`needs-decision` means the agent stopped because going on would drop or weaken a requirement, contradict a decision marked `human`, or do something risky the packet does not cover. Decide it yourself whenever the skill's "Who decides" makes it yours, which it usually is when the question is only that the packet or `DECISIONS.md` did not cover the case. Halt for the human only when the decision is on their list: put the question to them in your own words, with the context they need, the choices, and your recommendation, as the skill's "Talking to the human" describes. Either way, the answer goes to a fresh agent, never back to the one that asked.

**Never resume an idle agent.** A sub-agent's prompt cache lasts about five minutes. An agent resumed or messaged after that re-reads its whole context uncached, which typically costs more than a fresh agent reading one packet and one review file. So:

- every spawn is a fresh agent that finishes its job in one go and returns;
- fixes go to a fresh fixer, the check of a fix to a fresh reviewer, and decisions to a fresh agent with the decision in its prompt;
- no sub-agent step waits on a review. The orchestrator runs the counter-review itself, alongside the reviewer rather than before it; each writes its own review document directly, and the orchestrator spawns a merge-mode reviewer only when overlapping findings or `human_review_reasons` warrant it. The orchestrator is the one session that waits, and its own cache outlives a typical review;
- a sub-agent that waits on a command keeps its cache warm, and parallel worktrees do not overload the host. A command that looks quick alone can stall past five minutes when several worktrees build or test at once, so agents route **every** install, build, compile, typecheck, lint, test, and heavy script through this skill's `scripts/wait.sh` (only trivial instant commands such as `git`, `grep`, `awk`, `jq`, and `ls` run bare). It runs the command in the background and returns as soon as it finishes, or after 100 seconds when it is still running; each return is a small turn that refreshes the cache, and the agent waits again until the command finishes. The wait is that short because Claude Code moves a foreground command to the background after three minutes, or at its two-minute default timeout, and the agent then gets a notice instead of the line to run next. `wait.sh stop <handle>` ends a stuck command together with its cgroup scope and everything it started. The script also manages host CPU, RAM, and I/O across worktrees (see "Where tests run"); a `queued` line in the log is that wait, not a stuck command. Generated agents carry the script's absolute path.

## Where tests run

The same tests on the same bytes say the same thing however often they run, and every run takes the machine from the other tasks. So each run of the tests has one owner and one reason:

| Tier | Who runs it | What it runs | When, and where |
|---|---|---|---|
| Task check | the implementer or fixer | the task's own tests: the test files its row names and the ones it wrote or edited, plus typecheck-level checks such as `tsc --noEmit` or `cargo check`, and lint | while it works, in its worktree |
| Merge check | you | the same check, once, over the test files of the tasks you just merged | after the tasks that were in flight together are merged, in this checkout |
| Full validation | you | the full build (a whole-workspace or release compile, a bundle), the full suite and every slow test group | at the session handoff and at a milestone gate, in this checkout |

- **The task check is the task's own tests, not every test near its files.** A command that picks tests by what imports the changed files, such as `vitest related` or `jest --findRelatedTests`, runs most of a suite when a core file changes; the plan's command takes test files by name. The typecheck covers what the task's own tests cannot see: a caller elsewhere that no longer compiles.
- **Task reviewers are read-only by default: they do not repeat the task check.** The implementer ran it on the bytes under review, and its return gives the command, the result and how long it took. Task reviewers review by reading the diff and tests—they do not routinely run builds, typechecks, test suites, or golden probes. A single minimal probe (in a scratch directory outside the worktree) runs only when reading cannot settle a concrete serious defect. The run that does not rely on an agent's report is your merge check.
- **The merge check tests what nobody has run.** Tasks in flight together each passed on the base they started from, not on each other. One run over their test files after they merge covers the combination. A failure is a fix task (see below).
- **Full validation is not a per-merge step.** Run it once at the handoff and once at a milestone gate, before the gate lenses, and not between merges. When it fails, attribute the failure by reading it: the failing test, then the task whose files it exercises. Bisect only when that leaves it open, and bisect with the failing tests alone, never the whole suite. The failure is then a fix task.
- **Every one of these goes through `scripts/wait.sh`,** yours included, as does every install, build, typecheck, lint, or test command. The script auto-sizes machine-wide slots from host CPUs and RAM (unless `ARCHFLOW_WAIT_SLOTS` says otherwise), queues excess commands FIFO, gates additional concurrent jobs when free RAM is low, caps each slot's CPU affinity mask so tools do not explode worker pools, and on Linux runs each job in a transient `systemd` user scope under `archflow-jobs.slice` (`CPUWeight=100`, `IOWeight=20`, runtime slice CPU/memory guardrails) so the kernel dynamically splits and reclaims CPU across active jobs without thrashing. For your own runs, start it as a background call with `ARCHFLOW_WAIT_SLICE` set longer than the command needs, so one notification wakes you when it ends; use `wait.sh run --full '<command>'` for full validation between batches so it waits for all slots and runs with all usable CPUs.
- An agent that thinks a build or broader verification is needed says so in NOTES; you decide whether it is worth a run before the handoff.

**A failure after the merge is a fix task.** The code that fails is already on the run branch and its worktree is gone, so the fix is new work. Write a row for it: the failing tests as its acceptance tests, the implementer agent of the task whose change caused the failure, and a review depth by the usual criteria. Run it through the per-task loop to its own commit. A trivial fixup, as step 5 of the loop allows, you may still make in this checkout: commit it on its own and list it in that task's review file as not separately reviewed. Anything larger that you repaired here yourself would be code only its author has read, which is what the loop exists to prevent.

Cost is reviewed like correctness. An implementer reports how long its check took, the task's `verification.txt` passes that to the cross-model counter-reviewer, and a reviewer treats a test that is slower than what it proves requires, or that repeats another test's protection, as a finding whose suggested fix names the cheaper test or the one to remove. Record how long the full suite took in each handoff. When it has grown out of proportion to what a milestone added, say so in the gate row and make the slowest tests a task.

## Review depth

See [review depth in the shared review contract](shared/REVIEW.md#review-depth).

## Per-task loop

A change gets one open-ended review. A fresh reviewer asked to review again finds something every time, because it has no memory of the round before, so a second open-ended pass over the same work mostly re-judges what the first already judged. After a fix, the question is narrower, and it has an answer: is each finding fixed, and did the fix break anything? Steps 2–5 are the review; step 6 is that check.

1. **Implement.**
   - Spawn the implementer agent the task's row names, in implement mode, with worktree isolation, on `opus` at `high` when the task is prompting work (editing an AI prompt or anything that goes into an AI prompt — never `sonnet`) or when the row carries that hatch. Its setup brings the fresh worktree to the base commit you name (`git reset --hard <sha>` is safe in a fresh worktree) and installs dependencies.
   - It writes code and tests, runs the plan's task check on the task's own test files until it passes, reports the command, the result and how long it took along with what the reviewer or fixer needs (plus an optional `ALREADY-THERE:` line for pre-existing structural debt) in its short return block, and never commits. Omit `reviews/<id>-impl.md` by default; write it only when a large artifact genuinely does not fit in the return block.
   - Run tasks in parallel only when their file sets do not overlap: typically a handful at once. `wait.sh` keeps their installs and checks from all running at the same moment, so a batch wider than the machine can check mostly waits in its queue.
2. **Review, once.** When the implementer returns, start the task's reviews together. Each review writes its own document directly. Other tasks keep moving while they run.
   - Spawn a fresh reviewer: the reviewer agent of the task's domain, which also takes this task's later merge, fix-verify and verify spawns. It runs on `fable` when the row names a `fable` review. Give it the worktree path, the base commit, the packet, the task's review depth, the implementer's `EXTRA`, `ALREADY-THERE` (if any), reported check result, and return-block notes (or `reviews/<id>-impl.md` only if one was written), and the output file `<run dir>/reviews/<id>-r1.md` as an absolute path in this session's checkout. It reviews the diff and its tests against the acceptance criteria by reading them—not routinely running builds, typechecks, test suites, or golden probes, running a single minimal scratch probe only when reading cannot settle a concrete serious defect—writes its findings table directly to `reviews/<id>-r1.md`, and returns only its ≤15-line verdict block without waiting for the counter-review.
   - For a `full` task, run the cross-model counter-review on its worktree yourself, in the background (see below), passing `<run dir>/reviews/<id>-cr1.md` as its markdown output path so `counter-review.sh` writes `reviews/<id>-cr1.md` directly with zero LLM tokens.
3. **Combine or read the counter-review** (tasks with a required counter-review). Never copy or re-output counter-review findings into `reviews/<id>-r1.md` yourself. When both have finished and the counter-review produced any reports:
   - if `reviews/<id>-cr1.md` shows `outcome: no_issues_found` with no `[structure]`/`[test-hygiene]` advice and no `human_review_reasons`: nothing to merge or edit—move straight to step 4/5;
   - if `reviews/<id>-cr1.md` has concise findings (typically ≤3 points) with little overlap and no `human_review_reasons` that need diff inspection: read `reviews/<id>-cr1.md` directly and keep it as its own review document—label each point `CR1`, `CR2`, … on your terse one-line decision lines appended right under `reviews/<id>-cr1.md` in step 5 (and pass both `reviews/<id>-r1.md` and `reviews/<id>-cr1.md` to the fixer and `fix-verify` if fixing);
   - otherwise (substantial overlap with `reviews/<id>-r1.md`, or `human_review_reasons` to verify against the worktree diff): spawn a fresh reviewer in merge mode (`sonnet` / `medium`), with `reviews/<id>-r1.md`, the worktree path, the packet, and `reviews/<id>-cr1.md`. It folds matching points into `reviews/<id>-r1.md`, adds rows for distinct points and verified `human-review` triggers, updates the verdict, and returns only its ≤15-line block.
   Then:
   - read only the verdict line and findings table of `reviews/<id>-r1.md` (`grep '^|' <review>`) and `reviews/<id>-cr1.md` (if unmerged);
   - a failed counter-review still blocks the task until it runs or the human waives it;
   - a `human-review` reason is yours to triage (see "Human-review reasons" below): it becomes a halt only when it names a decision that is the human's.
4. **Verify a doubted finding (optional).** When you doubt a finding you would act on, send it to a fresh reviewer whose job is to disprove it, ideally with a minimal test. Pass the review file's absolute path (`reviews/<id>-r1.md` or `reviews/<id>-cr1.md`); it appends `CONFIRMED` or `REJECTED` with evidence directly into that review file and returns only its ≤15-line block. Batch doubted findings into one verifier. A row both model families raised independently is rarely wrong; a row from one source with no demonstrated failure is where a verify is worth its cost.
5. **Decide and fix.** Decide every finding in `reviews/<id>-r1.md` (and `reviews/<id>-cr1.md` if unmerged). For a finding, do not decide by severity alone: severity tells you how bad it is; whether to fix it now depends on what leaving it costs.
   - **Unplanned work** (source `unplanned`, and the implementer's or fixer's `EXTRA`): keep, trim or revert it. This is your call, not the human's, unless keeping it would be a decision on the human's list.
     - Keep it when the task needed it, or when it is a correct fix that costs less to keep than to redo.
     - Trim or revert it when it widens the run without need, or move it to its own task when it deserves its own review.
     - When keeping it changes what the task row, a criterion or the architecture says, correct the plan (`PLAN.md`, or the row in its milestone file) and the packet, so later checks judge against the corrected row, and record the call as the skill's "Who decides" describes.
     - A reverted piece goes to the fixer with the other fix-now rows.
   - **A criterion or plan detail the code has shown to be wrong:** correct the plan instead of bending the code to it, on the same terms.
   - **Fix now** every confirmed critical, and any major where leaving it costs more later (or a minor riding along in a round that is already fixing a critical or major):
     - it has knock-on effects: dependent tasks build on the code, it shapes an interface or pattern others will copy, or it would make a later fix touch more files;
     - it is a real bug, not a style point: wrong output in an edge case, lost data, a security or resource leak;
     - the fix is cheap now while a fixer is already running, and expensive to rebuild later;
     - no later task touches that code, so deferring means nobody owns it.
   - **Minor-only reviews (0 critical, 0 major):** do not spin up a fresh fixer + fix-verify round by default. Fix now only when a minor is a real bug or has knock-on effects on later tasks. Handle trivial polish (typically ≤ 10 lines) as an orchestrator fixup noted in the review file, and defer or dismiss non-essential polish.
   - **A `structure` row** is decided the same way, and its knock-on effect is usually the whole question: fix it now when later tasks will build on that shape or copy it, because every one of them then pays for it and a later reorganization touches all of them. A small one goes to the fixer with the task's other findings. One that would reshape code other tasks are working in, or that was there before the task, becomes a task of its own, so the reorganization gets its own review and does not hide inside a behavior change. A run is meant to leave the code better organized than it found it, not only working.
   - **Defer** when it does not matter yet: it is cosmetic, a task that will rework that code anyway is the better place for it, or fixing it now would widen this task's scope. Record why in `DEFERRED.md` (see below).
   - **Dismiss** a finding that is wrong or not worth doing at all, with the reason in the review file.
   - Write each decision as a terse line under the round's table in `reviews/<id>-r1.md` (and under `reviews/<id>-cr1.md` if unmerged, labeling points `CR1`, `CR2`, … so the fixer and `fix-verify` have stable IDs): `<row id>: fix | defer → <owner> | dismiss | keep | revert | decided | halt — <reason>`.
   - Fix-now findings go to a **fresh** fixer: a new spawn of the task's implementer agent in fix mode, given the review file(s) (`reviews/<id>-r1.md`, and `reviews/<id>-cr1.md` when fixing unmerged counter-review findings), the finding ids, the packet, the worktree path, and any implementer notes from the return block (or `reviews/<id>-impl.md` if one was written). It runs on `sonnet` unless the fix edits an AI prompt or anything that goes into an AI prompt (prompting work always runs on `opus` at `high`, never `sonnet`) or a run-time hatch under "Escape hatches" applies; say which on the decision line. Never resume the implementer for fixes.
   - Before spawning the fixer, record the worktree's current tree, so the fix can be checked on its own: `cd <worktree> && git add -A && git write-tree > <run dir>/packets/<id>-pre-r<k+1>.tree && git reset -q`. When the fixer returns, record the fixed tree the same way into `<id>-post-r<k+1>.tree`.
   - When nothing needs fixing now, the task goes straight to the merge.
   - Deferred findings go into `DEFERRED.md`, one line each with a reason and the task that owns it, and into that task's packet. Name the owner on the line, since that is how the entry is found when the owner starts.
   - You may make trivial fixups yourself, typically 10 lines or fewer, in the worktree. List one made after the review in the task's review file as not separately reviewed. The milestone counter-review is what reads it, so a milestone that holds one runs its default milestone counter-review (`counter-reviewer` and `adjudicator`) rather than narrowing to `adjudicator` alone. Anything larger is a fix: it goes to a fixer and gets checked.
6. **Check the fix.** Check what the fixer changed, not the task again.
   - **Always: fix verify.** Spawn a fresh reviewer in fix-verify mode, routed by how the fixes can be checked (see "Model routing"): on `sonnet` at `medium` when every listed finding is purely mechanical; on `opus` at `high` for a rework, an `opus` or `fable` fix, or a critical or major finding whose fix has no independent test according to the fixer's `ORACLE`; and on `sonnet` at `high` otherwise, including test- or reference-backed majors and criticals. Pass `reviews/<id>-r1.md` (plus `reviews/<id>-cr<k>.md` if verifying fixes to unmerged counter-review findings), the finding ids sent to the fixer, both tree IDs (the contents of the two `.tree` files), the packet, and the fixer's `EXTRA` and `ORACLE` lines and its reported check result. It appends round `r<k+1>` to `reviews/<id>-r1.md`. For each finding it says whether the fix resolves it and on what basis:
     - `test`: a test exercises the finding's failure scenario, the fixer saw it fail before the fix and pass after, and its expected values do not come from the fixer's own computation;
     - `reference`: the verifier compared the result with the run's reference itself;
     - `reading`: neither; it could only read the code and judge it right.

     It reads the fixer's changes for anything they broke, and adds a row only for a regression those changes caused or a listed finding that is still open. It does not review the rest of the task again.
   - **When the fix is hard to check: a cross-model delta review as well.** An in-model verifier is reliable on "does the code now do what the finding asked". It is unreliable on "is this new reasoning right", because it shares the fixer's model family and tends to repeat its mistake. So the question is whether the fix can be checked against something the fixer did not produce:

     | The fix | Check |
     |---|---|
     | corrects a value, a condition, a missing case, a call or a name, and has a test that fails without it | verify |
     | adds logic whose expected results come from the reference or another independent source | verify |
     | adds or replaces derived logic (a formula, a numerical method, an algorithm, ordering or concurrency, a parser, a security check) that the verifier could confirm only by `reading`, or whose test values are the fixer's own | verify and delta review |
     | fixes a correctness finding in derived logic that only the cross-model reviewer raised, and the in-model reviewer missed or disputed | verify and delta review |
     | is a rework: it replaces the approach, or changes an interface other tasks build on | verify and delta review |

     Lean toward the delta review for the tasks the plan gives a `fable` reviewer, whenever a fix touches their core logic. Write the row that applied on the round's decision line. When the kind of finding already settles it, run the delta review beside the verifier; otherwise decide from the verifier's result. See "Delta review of a fix" below for how to run one. `counter-review.sh` writes `reviews/<id>-cr<k>.md` directly; decide its points directly under that file (or spawn a fresh merge-mode reviewer only when points overlap heavily with `fix-verify`).
   - **Typically one delta review per task.** Its findings are fixed and verified. Run another only when that fix is again derived logic the verifier cannot confirm.
   - A finding the verifier reports as not resolved, or a regression, goes to another fresh fixer and another fix verify, with fresh tree IDs. A verify can only reopen what it was asked to check, so these rounds end.
   - Default limit: three fix rounds. After that, defer or dismiss what is left that is not critical, or rescope the task. A critical still unresolved is a halt for the human.
7. **Merge.**
   - In the worktree, run `git add -A` and make a scratch commit.
   - In this session's checkout, run `git merge --squash <worktree branch>` (the branch is `git -C <worktree> branch --show-current`).
   - Resolve conflicts that have a mechanical owner (regenerate generated files, take the union of append-only registries). Halt on any conflict that needs judgment. A resolution that changes source by hand is listed in the task's review file like a fixup made after the review.
   - Never use a bare `git stash`: the stash stack is shared with every other worktree and session.
8. **Commit.**
   - One commit per task, subject `<name> <id>: <imperative summary>`. The squash merge has staged the task's changes; add the task's own review files by path (`git add <run dir>/reviews/<id>-*`) and the `PROGRESS.md` tick with any `DEFERRED.md` updates that go with it, and commit the index. `git add -A` in this checkout would sweep in other in-flight tasks' review files.
   - Tick the task log in `PROGRESS.md` with one compact line per task (`- <id> — <short sha> — <full|light> — <model> — <c/M/m; s> <n fix>`, typically ~100 bytes; note any run-time hatch or delta review briefly, and do not retell findings or review narratives). Close each deferred finding this task carried: cleanly fixed items are confirmed in the reviewer's return `NOTES` (not `carried` table rows) and simply removed from `DEFERRED.md` (git holds the commit SHA), while any `carried` table row represents an unfixed or partly fixed finding that stays in `DEFERRED.md` routed to a new owner. The tick can ride along with the next commit.
   - Release the worktree in the ledger once the integration commit exists. Remove it with `git worktree remove <worktree>` when clean, or leave it recorded for shared cleanup.
9. **Merge check.** When the tasks that were in flight together are merged, run the task check once over their test files in this checkout. The full build and suite wait for the handoff or the milestone gate. See "Where tests run".

## Worktrees and temporary directories

The human comes back to this repository long after the run. A worktree, branch or temp directory the run left behind is something they find later and cannot tell is safe to delete, and on a long run these pile up by the dozen. So clean up as each piece of work ends, not at the end of the run:

- **Task worktrees.** Use host-managed isolation and record the actual checkout as soon as the host provides it. Apply the [shared worktree contract](shared/WORKTREES.md) when releasing an integrated or discarded checkout. A fixer may work in a dedicated task worktree already assigned to that task.
- **Handoff and completion.** Reconcile the ledger with `git worktree list` and carry forward unresolved ownership or changes.
- **Scratch review worktrees.** The delta and milestone reviews use the run's ignored `worktrees/review.XXXXXX/wt` directory. Remove the worktree with Git and its empty scratch parent when the review returns.
- **Everything else outside the repository.** A directory you or a sub-agent makes for an experiment, a log or a downloaded reference is deleted by whoever made it, before that agent returns. `scripts/wait.sh` clears its own handles: each `run` deletes the ones last touched over a day ago.

## Cross-model counter-review

`scripts/counter-review.sh` in this skill directory runs ArchFlow's standalone counter-review (`archflow-local review`) on the directory you give it. Under the routing in the repository's `.archflow/config.yaml` (or ArchFlow's shipped defaults), it dispatches:

- a `counter-reviewer` from the opposite model family, covering correctness/reliability, code architecture/structure, verification evidence, and test correctness/hygiene in one pass (reporting non-blocking `[structure]` and `[test-hygiene]` observations in `feedback` even when `outcome` is `no_issues_found`, so always read `feedback` across task, plan, delta, and gate calls);
- an `adjudicator` (constitution reviewer) when active constitution rules exist.

The script's optional fifth argument names a subset of roles (`counter-reviewer`, `adjudicator`, comma-separated). Omitted, all applicable roles (`counter-reviewer` and, when active rules exist, `adjudicator`) run. A run uses each role where it has something to say:

- **A task's first review runs `counter-reviewer`.** It covers both code (correctness/reliability and architecture/structure) and tests (verification evidence and test correctness/hygiene) in one dispatch. Its findings are fixed and verified like any others, and the milestone counter-review sees the integrated result.
- **The constitution reviewer runs on the plan and on each milestone's integrated result**, in the plan review and the whole-milestone counter-review, which omit `roles` so `counter-reviewer` and `adjudicator` both run. The plan review judges the rules for the whole run, and a task that follows its approved row gives the reviewer nothing new to judge. A trigger that matches therefore reaches you at the gate, for work already merged on the run branch and before any STOP, push or pull request; triage it there as "Human-review reasons" describes.
- **Approval rules do not wait for the gate.** A path under `approval_rules` in `.archflow/config.yaml` is matched on every call whatever roles it names, so a task that touches one still reports it in its own review.
- **Add `adjudicator` to a task's review** when the human asked at STOP 0 to hear about a rule's trigger as each task lands, or when the implementer's `EXTRA` shows a task departing from its approved row in a way a rule is about (access control, secrets, a public contract, database behavior). Record a standing choice in `PLAN.md`.
- A delta review runs `counter-reviewer` alone.
- A role whose dispatch failed has not reported. Retry that role alone.

For a `full` task's first review, write its inputs into `<run dir>/packets/<id>-cr<k>/`, which is gitignored and outside the worktree, without reading the material into your own context:

```bash
out=<run dir>/packets/<id>-cr<k>; mkdir -p "$out"
grep -hE '^\| <id> \|' <run dir>/milestones/*.md > "$out/ask.txt"   # the task row, acceptance tests included
cat <run dir>/packets/<id>.md <run dir>/BRIEF.md > "$out/plan.txt"
printf '%s\n' "<check command>: <result the implementer or fixer reported>, in <how long it took>" > "$out/verification.txt"
bash <skill dir>/scripts/counter-review.sh <worktree> "$out" claude implementation counter-reviewer <run dir>/reviews/<id>-cr<k>.md
```

Run the last command in the background; reviews often take several minutes. It prints one status line, writes the decision-only markdown report directly to `<run dir>/reviews/<id>-cr<k>.md`, and writes only a slim metadata-only `result.json` (linking `review_md` to that file) and `exit` into `$out`. `--producer` is the client running the run (`claude` in Claude Code). The subject is every changed and untracked file in the worktree outside `.archflow/runs/`: the run's own ledger and notes are context for the reviewers, not work under review. The review requires the worktree HEAD to still be the base, which holds because implementers and fixers never commit.

The worktree holds the plan as it was at the base commit, so tell the reviewers what you have decided since. `ask.txt` is read from the current milestone file, which carries any row you corrected. When you decided to keep unplanned work, or directed work beyond the row in a fix round, add one line saying so to `ask.txt` (`Orchestrator decision: <what is now part of this task, and why>`). Reviewers then judge the work against the decision instead of reporting the difference again.

A nonzero exit is not a pass. An `INPUT_INVALID` error names the input to correct. `SUBJECT_CHANGED` from a review that ran beside a reviewer means something wrote into the worktree meanwhile, usually a test the reviewer ran there: rerun the counter-review on its own. A failed reviewer route may be retried once, naming only that role; if it still fails:

- the task is blocked until the review runs;
- the human may waive it for that task;
- the waiver is recorded in `DECISIONS.md`.

When the installed `archflow-local` has no `review` command, ArchFlow needs reinstalling; tell the human rather than installing it yourself.

### Delta review of a fix

A delta review puts only the fix in front of the cross-model reviewer. The review's subject is whatever differs from `HEAD` in the directory it runs on, so build a scratch worktree whose `HEAD` is the task as it stood before the fixer and whose only change is what the fixer did:

```bash
pre=$(cat <run dir>/packets/<id>-pre-r<k>.tree); post=$(cat <run dir>/packets/<id>-post-r<k>.tree)
c=$(git commit-tree "$pre" -p <base sha> -m "<id> before fix r<k>")
mkdir -p <run dir>/worktrees
tmp=$(mktemp -d "<run dir>/worktrees/review.XXXXXX"); wt=$tmp/wt; git worktree add -q --detach "$wt" "$c"
git diff --binary "$pre" "$post" | git -C "$wt" apply --index
out=<run dir>/packets/<id>-cr<k>; mkdir -p "$out"
{ grep -hE '^\| <id> \|' <run dir>/milestones/*.md
  printf '%s\n' "This is a review of a fix, not of the whole task. The baseline already holds the task's reviewed work; the subject is only what the fixer changed." \
    "Findings being fixed: <each id with its claim>." \
    "Judge whether each fix is correct and complete, and whether it breaks anything." \
    "Already decided, not to be reopened: <deferred and dismissed rows, and your decisions on unplanned work>."; } > "$out/ask.txt"
cat <run dir>/packets/<id>.md <run dir>/BRIEF.md > "$out/plan.txt"
printf '%s\n' "<check command>: <result the fixer reported>, in <how long it took>" > "$out/verification.txt"
bash <skill dir>/scripts/counter-review.sh "$wt" "$out" claude implementation counter-reviewer <run dir>/reviews/<id>-cr<k>.md
```

Remove the scratch worktree and its directory afterwards with `git worktree remove --force "$wt" && rmdir "$tmp"`. The scratch commit is on no branch and needs no cleanup. Because the review reads its own worktree, it can run while the verifier works in the task's worktree.

### Human-review reasons

A `human_review_reasons` entry is a reviewer's claim that a human is needed. It is evidence for you to weigh, not a verdict that stops the run: the reviewer cannot see what the human delegated to you. Triage each one against the skill's "Who decides" and write the outcome under the round's table.

- **Halt** when the reason names a decision on the human's list: the work changes what they get, reverses something they decided, or carries a risk the plan does not cover.
- **Halt** when the reason reports a kind of change the repository's rules single out for a human, such as database behavior or a path under an approval rule, and the change is real. The repository owner asked to see that kind of change, whether or not the plan mentions it. Check the evidence first: a reason that points at a change the diff does not contain is dismissed like any wrong finding.
- **Decide it yourself** when its only substance is that something was done or decided without a recorded human approval, and the thing is yours to decide: unplanned work you kept, a task row or criterion you corrected, a decision of your own, a local commit the plan's approval already covers. Record it as `<row id>: decided — <what you decided, and why it is not the human's>`.
- When a reason shows the plan no longer matches the code, that part is usually right. Correct the plan; it does not need the human unless the correction is theirs to make.

Never drop a reason silently. Each one you decide yourself is listed under "Decisions to report" in `PROGRESS.md`, so the human sees it in the next message that ends a turn and can overturn it.

If the same reason returns on task after task, the repository's rules do not fit an orchestrated run. Say so at the next STOP or handoff, with the rule and how often it fired, and recommend the human review the rule; do not edit the rules yourself.

The plan stage uses the same script with `plan` as the stage, run on the repository root, with `ask.txt` holding the human's ask and `plan.txt` the plan plus each generated agent's `Domain guidance` section. The plan's first review omits `roles` so the default roles (`counter-reviewer` and, when active rules exist, `adjudicator`) run. A later pass over a revised plan names the roles the revision concerns, usually `counter-reviewer` alone.

A review of the repository root covers every changed and untracked file in this checkout, so run one only when nothing is writing into it: before spawning tasks, or between batches. Agent worktrees nested in the checkout are skipped.

Task worktrees read `.archflow/config.yaml` and the constitution from the committed tree. Commit any change to them before spawning tasks, or task reviews use different routes and policy than the plan review did.

For a whole-milestone counter-review, keep the run's own ledger and review files out of the subject:

```bash
start=<milestone start sha>; mkdir -p <run dir>/worktrees
tmp=$(mktemp -d "<run dir>/worktrees/review.XXXXXX"); wt=$tmp/wt
git worktree add -q --detach "$wt" "$start"
git diff --binary "$start" HEAD -- . ':!.archflow/runs' | git -C "$wt" apply --index
```

Then run the script on `$wt` with `implementation` as the stage and `<run dir>/reviews/gate-M<n>-cr.md` as the markdown output path (`bash <skill dir>/scripts/counter-review.sh "$wt" "$out" claude implementation "" <run dir>/reviews/gate-M<n>-cr.md`, or `adjudicator` when narrowed). `ask.txt` holds the milestone's goal and its task rows, `plan.txt` the plan's architecture and invariants, the milestone file's "Design" section and `BRIEF.md`, and `verification.txt` the full build and suite result, how long the suite took, and its slowest test files when the runner reports them. Remove the worktree and its directory afterwards with `git worktree remove --force "$wt" && rmdir "$tmp"`. A milestone over the review's 25 MiB snapshot limit is reviewed per lane instead.

## Milestones and gates

A milestone is one complete set of work designed together, whose result can be judged whole; "What a milestone is" in `PLANNING.md` says where a plan draws the boundaries. A milestone ends with full validation (see "Where tests run") and then the gate lenses `PLAN.md` declares, which judge a result already known to build and pass instead of running the suite again. Each gate lens is a fresh reviewer run in parallel and **owns its own review document**: pass `<run dir>/reviews/gate-M<n>-<lens>.md` as its absolute output path so it writes its verdict and findings table directly to disk and returns only its ≤15-line status block (never full prose or tables in chat):

- **fidelity (`reviews/gate-M<n>-fidelity.md`):** the result against the reference and the requirements. It writes a requirement-by-requirement evidence table (each requirement the milestone was to meet, with the tasks and the test or observed behavior proving it, or gaps) plus its findings table directly into `reviews/gate-M<n>-fidelity.md`;
- **architecture (`reviews/gate-M<n>-architecture.md`):** drift from the plan's architecture, shortcuts that force rework, and the shape of the milestone's code taken together: responsibilities that spread across tasks, units that grew past one job as several tasks added to them, the same state or rule now owned in two places, patterns that diverged between lanes. The task reviews see one diff each; this lens is where the sum is judged, and what it finds becomes cleanup tasks. Give it a bounded reading list: the plan's code shape, the milestone's diff stat, the files that changed most, and the milestone's `structure` / structural `note` rows in `reviews/`, not the whole codebase;
- **dogfood (`reviews/gate-M<n>-dogfood.md`):** use the result the way its consumer will, and report the friction directly in its review file;
- **runtime (`reviews/gate-M<n>-runtime.md`):** run it end to end and write the evidence and any failures directly in its review file.

The plan chooses each gate's lenses, with one exception: the last milestone always runs fidelity, over every requirement in the plan, and runtime. A run does not report done for something nobody ran end to end and checked against what was asked. When the result cannot be run in this environment, the final report says what was not run and why.

Run the whole-milestone counter-review as well, omitting `roles` (so `counter-reviewer` and `adjudicator` run). It is the cross-model coverage for `light` tasks, for fixes that were only verified, and for how the tasks and their tests fit together, and it is the constitution review of the milestone's work, which the task reviews did not run. For a small milestone whose tasks were all `full`, whose fixes were small, and that holds no change only you have read (a fixup made after a task's review, a conflict resolved by hand), narrow it to `adjudicator` alone instead of skipping it, and say so in the gate row; skip it entirely only when every task of the milestone already ran the constitution reviewer.

Verdict: PASS, PASS-WITH-DEFERRALS, or FAIL. Any confirmed critical is a FAIL. A FAIL produces fix tasks, each with a review depth by the usual criteria. The one-review rule holds here too: a failed lens re-runs only to check that its own findings are fixed, and the milestone counter-review is not run again. The fix tasks a gate produces are covered by the next milestone's counter-review; after the last milestone, run `adjudicator` once over them before the final STOP. Decide a gate's lesser findings the way the per-task loop does: one with knock-on effects for the next milestone becomes a fix task now. What its confirmed criticals and majors teach goes into the reviewers' lenses (see "Changing the agents mid-run").

Record a gate row in `PROGRESS.md` (and a brief milestone routing summary in `HISTORY.md` if useful). A gate is not a STOP unless the plan declares one there, so do not stop to report it: the human is not watching mid-run. Include the gate's result in the next message that ends a turn, whether a STOP report, a halt, or the session handoff.

### Automatic milestone compaction

Once a milestone completes—passing its gate, any gate fix tasks, the deferral pass below, and its milestone report if declared—run Mode 1 of [the compaction contract](shared/COMPACT.md) in the same commit instead of carrying finished scaffolding forward (pruning finished milestone files, packets, reviews, stale pre-M1 research, embodied ADRs, finished task-log lines, and retired agent guidance; git history retains the permanent record). For on-demand mid-run compaction between milestones, the human can run `/archflow-compact`; for a mid-run "Ship & Continue" reset after shipping completed milestones, follow Mode 2 of [the compaction contract](shared/COMPACT.md).

## Deferral pass

Deferring is a decision to revisit, not to forget. At each milestone end, after the gate, read `DEFERRED.md` whole and go over every entry. This pass is what catches an entry its owner never picked up, so it is the one time the whole list is read:

- **Fix:** it matters now. The milestone's work may have raised its cost, or its owner never picked it up. Make it a fix task, or add it to an upcoming task's goal.
- **Carry:** it still does not matter yet and a later task owns it. Confirm the owner exists in the plan.
- **Close:** it no longer applies, or it is not worth fixing. Remove it from `DEFERRED.md`; for a `won't fix`, append one `- closed` line with the reason to `HISTORY.md` so the final STOP report can surface it.

When the list is long, or you are not sure an entry still applies, send it to a fresh reviewer in deferral mode with `<run dir>/reviews/deferral-M<n>.md` as its absolute output path. It checks each entry against the current code, writes its compact recommendation table (`| id | recommendation | owner | evidence |`) directly into `reviews/deferral-M<n>.md`, and returns only its ≤15-line summary block. You read the table and decide.

At the last milestone nothing can carry. Every open entry is fixed or closed before the final STOP. The final STOP report lists each won't-fix with its reason, so the human can overturn any of them; `grep -n "won't fix" <run dir>/HISTORY.md` finds them.

When the next milestone is "detailed at start":

- have a fresh planner, on the route "Planner routing" gives the milestone, write its file, `milestones/M<n>.md`, from what the run has learned: the milestone's design and its task rows, each with its review depth (see "Planning agents" in `PLANNING.md`); you do not write them yourself;
- review it once, with the plan-stage counter-review, `counter-reviewer` alone, writing `<run dir>/reviews/plan-M<n>-cr1.md`, before spawning any of its tasks. Its `plan.txt` is `PLAN.md` and the new file, not the earlier milestones' files. Another model family reading the rows adds more than a second pass from the same family would, and spends none of the strongest model's allowance;
- the rows need no human gate unless the milestone changes the requirements or a decision the human made;
- send supported findings that change its design or rows to a fresh `opus` planner as a revision, and make a wording fix yourself;
- record the result in `PROGRESS.md`.

## Findings format

See [findings format in the shared review contract](shared/REVIEW.md#findings-format).

## Task sizing and the plan table

Sub-agent cache-read cost scales quadratically with turn count. Size each task to finish comfortably in one bounded spawn and stay reviewable in one pass: typically ≤ ~400 changed lines and well under ~80 turns. Proactively split larger rows into `a`/`b` rows in the milestone's file before spawning, and commit the split on its own.

The task rows live in `milestones/M<n>.md`, one file per milestone, with the design those tasks need. Executing a milestone takes that file and the plan's sections marked `(shared)`; only the planner reads the whole plan. A plan kept in one file grows with every milestone detailed, and everything that executes the run reads around all of it: one run's plan went from 83 KB to 404 KB, 226 KB of it task rows and more than half of those already merged.

Task table columns:

```
| id | goal | files | acceptance tests | depends on | size | agent | review | lane |
```

- **Agent** names the generated implementer agent that takes the task (see "Run agents" in `PLANNING.md`), followed by `opus/high` and the reason when the task is prompting work (unless its domain agent already defaults to `opus` / `high`) or has an implementer hatch (see "Model routing" and "Escape hatches").
- **Review** is the task's depth, `full` or `light` (see "Review depth"), followed by `fable` review and the reason when the task has that hatch.
- **Acceptance tests** name the test file and list concrete assertions. For a task whose errors would otherwise hide, they carry the oracle: the invariant, and the check that proves it.
- **Dependencies**: `Tn` is a hard edge; `Tn (soft)` is a preference.
- **Lanes** group tasks that touch disjoint files, so they can run in parallel.
- **Carry-overs**: deferred findings a task must pick up are appended to its goal, citing their review id.

**Rows you write.** The planner writes the plan's rows. You write a row only for work the run has already shown to be needed: a finding, a failed check, a deferred finding, a cleanup a `structure` row asked for, or a split of an existing row. Carry that evidence into the row, so it has its oracle: the acceptance tests are the failure scenario or the failing test, and the agent and review depth follow the usual criteria. Work that adds behavior or an interface the plan does not hold is a plan revision, and goes to a fresh planner.

## Context hygiene

Every turn re-reads your whole context, so a session costs more per task the longer it runs:

- Hand off by the size of your context, by default once it passes about 500k tokens. `bash <skill dir>/scripts/context.sh` prints the figure; append it to each task's commit command, so the check costs no turn of its own. Past the mark, spawn nothing new: let what is in flight finish, merge it, and hand off. The mark is not lower because every handoff needs the human to start the next session.
- When the script cannot tell, it says so; hand off after a batch then, typically 8–10 merged tasks.
- Prefer `grep -n` and bounded windows for large files, or delegate them.
- Query JSON with `jq`.
- Pipe long output through `tail`.
- Let completion notifications wake you instead of polling.

At a handoff, run full validation, sweep the worktrees and temporary directories this session's finished work left behind ("Worktrees and temporary directories"), rewrite `Resume here`, and commit.

Keep `PROGRESS.md` strictly live state (typically ≤ 5–10 KB). At every handoff, rewrite `Resume here` to active state only—do not accumulate per-session lesson paragraphs (graduate durable conventions to `CLAUDE.md`/docs or concise domain agent bullets):

- anything in flight;
- active environment the next session needs to run things, such as a local stack that is up or a path that changes per session;
- carry-over items the next tasks need that `DEFERRED.md` does not already hold;
- a short "Next" list.

Do not append verbose per-session reports or finished task-log archives to `HISTORY.md`: git commits are the fallback record, and `HISTORY.md` holds only closed `won't fix` deferred findings and brief milestone routing summaries if useful. If stale prose has crept into `PROGRESS.md`, prune it cleanly before committing.

Summarize what the session did directly in the closing message to the human—tasks merged, full validation result and suite duration, decisions made with how to undo each, and the exact command that starts the next session on the orchestrator's model and effort—rather than pointing at files.

## Decisions to report

Record each material call you make on the human's behalf once in `DECISIONS.md` (marked `orchestrator`, with why and how to undo), and add only a terse one-line pointer under "Decisions to report" in `PROGRESS.md` (`- ADR-NNN: <what was decided> — undo: <how>`). That covers unplanned work you kept or reverted beyond a small necessary fix, a task row, criterion or architecture detail you corrected, tasks you added or dropped, and each human-review reason you decided yourself. Routine triage decisions stay in their review file only. The next message that ends a turn reports all listed entries, whether it is a handoff, a STOP report or a halt, and the entries are then cleared from `PROGRESS.md` once reported. A fresh session reports whatever is still listed.

## Halts

Halt only for a decision the skill's trust boundaries give to the human; everything else is decided and reported. A halt between STOPs follows the skill's "Talking to the human". Finish or park what is in flight first: let running agents return and record their results, so the question you ask reflects the whole state and the human's answer is not overtaken by a late result. Other tasks that do not depend on the answer keep going until they are merged; halt when only the blocked work is left, or straight away when the question affects everything. Write the question under "Waiting on the human" in `PROGRESS.md`, set `AWAITING USER (halt)`, commit, and ask once, with everything open in one message.
