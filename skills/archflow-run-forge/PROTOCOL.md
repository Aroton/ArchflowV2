# Run protocol

This is the working procedure for `/archflow-run-forge`. The skill's trust boundaries are the hard rules. Everything here is a calibrated default: adapt it to the work, and record material changes in the run's `DECISIONS.md`.

A run's state lives in its files and in git, not in any session's context. Any fresh session, or this session after its own context compaction, picks up where the last one stopped.

Planning has its own file, `PLANNING.md`: the planning agents, the run's generated agents ("Run agents"), and the test policy defaults ("What tests to write"). Read it when planning. An execution session needs only this file and the skill.

`<skill dir>` below is the absolute path of this skill's directory, `<run dir>` the absolute path of `.archflow/runs/<name>/`, and "this checkout" the repository the orchestrator's chat is rooted in. Run every `prepare-spawn.mjs` command, and every command of your own, from the repository root, and reach a task worktree with `git -C <worktree>` rather than changing into it: the helper reads `.archflow/config.yaml` and the constitution from the directory it runs in (or `--repo`), and a worktree's copy is part of the task under review.

## Run files

```
.archflow/runs/<name>/
  PLAN.md          the whole run: requirements, architecture, invariants, commands, routing, milestones, STOPs
  milestones/      active M<n>.md: what the milestone is executed from, its design and its task table (compacted on completion)
  PROGRESS.md      live state (typically ≤ 5–10 KB): status line, pending question, resume notes, milestone board, active-milestone task log, decisions to report, gate log
  DEFERRED.md      the open deferred findings, each with the task that owns it; read by owner, and whole at a deferral pass
  HISTORY.md       minimal record: closed won't-fix deferred findings and brief milestone routing summaries if useful; not read at resume
  DECISIONS.md     active ADR log: ## ADR-NNN <title> (decided by human | orchestrator, status, context, decision, consequences, how to undo)
  BRIEF.md         the reference-and-validation brief every reviewer, verifier, gate lens and adjudicator receives
  research/        planning.md (the planner's brief) and the planning agents' notes (removed after M1 completes)
  packets/         per-task packets and tree ids (gitignored, regenerated on demand)
  worktrees.tsv    run-owned task worktree paths and release status
  worktrees/       task worktrees (<id>) (gitignored)
  reviews/         <id>-r1.md, <id>-r2.md, <id>-cr<k>.md, <id>-constitution.md, plan-cr<k>.md, plan-cr<k>-constitution.md, plan-M<n>-cr<k>.md, gate-M<n>-<lens>.md, gate-M<n>-cr.md, gate-M<n>-constitution.md (each constitution file's `-r2` re-run for missed rules), deferral-M<n>.md, STOP-<n>-report.md
.claude/agents/<name>[-<domain>]-<role>.md   the run's persona files, which spawn_agent takes by name on every CLI; see "Run agents" in PLANNING.md
```

**Single-owner writes (no double output).** Every sub-agent or script that produces a `.archflow/runs/<name>/` artifact writes that file directly to disk and returns only a short status block (typically ≤15 lines); never paste full notes, findings tables, diffs, or reports into chat for the orchestrator to re-output:
- **Planning agents** (explorers, researchers, probers and designers) each write their own note under `research/` and return the path plus 2–3 bullets on open forks or constraints.
- **Planners** write `PLAN.md`, `milestones/M<n>.md`, `DECISIONS.md`, `BRIEF.md`, `.claude/agents/*` (and on the first plan the initial ledger files).
- **The plan reviewer** writes `reviews/plan-cr<k>.md`, or `reviews/plan-M<n>-cr<k>.md` for a milestone detailed mid-run; **the adjudicator** writes the constitution file its prompt names: `reviews/plan-cr<k>-constitution.md`, `reviews/<id>-constitution.md` or `reviews/gate-M<n>-constitution.md`.
- **Reviewers and verifiers** write their own review document: `reviews/<id>-r1.md` (Reviewer 1, merge, and every fix-verify round), `reviews/<id>-r2.md` (Reviewer 2), `reviews/<id>-cr<k>.md` (the delta review of a fix), the file a verify names, `reviews/gate-M<n>-<lens>.md` (one file per gate lens), `reviews/gate-M<n>-cr.md` (the whole-milestone review) and `reviews/deferral-M<n>.md`.
- **Implementers and fixers** write only in their task worktree, never under `.archflow/runs/`, and return their block.
- **The orchestrator** never copies sub-agent prose or findings into another markdown file and keeps no duplicate audit logs: it reads only the compact lines needed to decide (`grep '^|'`, verdict lines, the `DECISIONS.md` index) and writes only its own triage decision lines, live control state (`PROGRESS.md`, `DEFERRED.md`, `worktrees.tsv`), material `DECISIONS.md` ADRs, and lean STOP checkpoints.

`PROGRESS.md` starts with one status line:

```
**STATUS: PLANNING | AWAITING USER (STOP n) | AWAITING USER (halt) | RUNNING | COMPLETE**
```

Follow it with one sentence on where to resume.

**The goal is high-quality shipped software, not a complete prose audit log (git is the fallback record).** `PROGRESS.md` holds strictly live state (typically ≤ 5–10 KB), because every session reads it whole and carries it on every turn, and the planner reads it again for each later milestone. Keep its active-milestone `Task log` to one compact line per task (`- <id> — <short sha> — <full|light> — <route> — <c/M/m; s> <n fix>`, typically ~100 bytes; do not retell findings or review narratives), and rewrite `Resume here` at every compaction to active state only rather than accumulating per-session lesson paragraphs (graduate durable repository conventions to `CLAUDE.md`/docs or concise domain agent bullets). `HISTORY.md` is a minimal record for closed `won't fix` deferred findings (so the final STOP report can still surface them) and brief milestone routing summaries if useful; do not write per-session reports or dump finished task-log lines there, since git `<name> <id>:` commits are the record. Open deferred findings live in `DEFERRED.md` and are read by owner. Left to accumulate prose history, one run's `PROGRESS.md` reached 141 KB in seven sessions.

**Removing or resetting the run.** Use the [shared worktree contract](shared/WORKTREES.md) and its cleanup command after the human authorizes removal; for a mid-run "Ship & Continue" reset, follow Mode 2 of [the compaction contract](shared/COMPACT.md).

## Resume (start of every execution session)

1. Read `PROGRESS.md` and the current milestone's file, `milestones/M<n>.md`: it is what the milestone is executed from. From `PLAN.md` read only the shared part, the sections whose heading ends in `(shared)`: requirements, invariants, commands, routing, milestones, the task conventions and risks. Select them by the mark instead of opening the file:

   ```bash
   awk '/^## /{shared = / \(shared\)$/} shared' <run dir>/PLAN.md
   ```

   The unmarked sections, the architecture and the reference, are the planner's: the milestone's file carries what its tasks need from them, and the planner is the one reader of the whole plan. Open one of them only when a decision in front of you turns on it. Do not read `HISTORY.md` or, outside a deferral pass, the whole of `DEFERRED.md`, and do not read research or reference material yourself; sub-agents read it through packets.
   - Read `DECISIONS.md` as an index: `grep -n -A1 '^## ADR' <run dir>/DECISIONS.md` lists each decision's title with who made it. Open a decision in full when the work at hand touches its subject, and always before you decide something a decision marked `human` covers.
2. Before the first spawn, refresh any of the run's reviewer personas older than [the reviewer template](shared/templates/agents/reviewer.md) (one lacking a mode it defines, or its `RULES:` return line), as [the compaction contract](shared/COMPACT.md) says under "Upgrade and trim generated run agents", keeping each persona's `Domain guidance`, so the reviewer that step 3 sends interrupted work to already has the current modes.
3. Run `git status`, `git log --oneline -15` and `git worktree list`, compare the worktrees with `worktrees.tsv`, and call `list_agents`.
   - Each merged task has a commit whose subject starts with `<name> <id>:`. When the task log and git disagree, git wins: correct the log.
   - `list_agents` shows this chat's own sub-agents. After a context compaction they are still this chat's, and the reports of any still working arrive as they finish; a new chat sees none of an earlier chat's agents.
   - A task "Waiting on the human" lists as awaiting approval at merge is parked, not interrupted, whether its tree waits in its worktree or, resolved, staged in this checkout: it gets no other review, and on the human's answer goes on from "Approve and merge".
   - Any other `pending` worktree that no agent of this chat is working in, or uncommitted changes in this checkout, mean a previous session stopped mid-task. Send the work to a reviewer before spawning new work, then merge or discard it deliberately; a discarded worktree is released as the [worktree contract](shared/WORKTREES.md) says.
4. Compute the ready set: tasks in the current milestone whose dependencies are all merged and that are not already in flight.

## Model routing

`PLAN.md` holds the routing: which generated agent takes each task, and the route of each role. The two are chosen separately. The agent follows the kind of work, because that decides what guidance the task needs ("Run agents" in `PLANNING.md`). The route comes from `run.roles` in `.archflow/config.yaml`, with the shipped defaults for any role the repository does not set: a CLI (`claude`, `codex` or `antigravity`), a model, an effort, and optionally `escalate`, the ordered stronger steps. The plan's routing table (from `shared/templates/PLAN.md`) maps each kind of work to its role; this section says how the routes are used.

Three roles frame the run's cost. The orchestrator's context is re-read on every turn of a long session, so its route sets a large part of what a run costs, and the skill checks it at the start of every session. The planning conversation before STOP 0 is checked against a route of its own, `plan-orchestrator`, because drawing out what the human wants is different work from running this procedure. The first plan is written on the `first-plan` route, the strongest the repository has, because an error in the plan is repeated in every task built on it; the planner is also how the strongest model's understanding reaches every cheaper agent, through the architecture, the invariants, the interfaces and the checks it writes into the rows. Exploration runs on the host CLI's own cheap sub-agents, because locating code needs no strong model; the `solution-research` and `alternative-design` panels run one seat per model family, because different families give independent answers.

The rest follows one idea: the writer is the cheapest route that writes the run's work well, and review is where a stronger or a different model buys the most. Every task is reviewed by Reviewer 1, from another model family than the writer's, and a `full` task by Reviewer 2 from the writer's family as well. Prompting work (editing an AI prompt, or anything that goes into an AI prompt) never runs below the `implementer` route.

- **Resolve every spawn.** `prepare-spawn.mjs resolve` reads this checkout's configuration on each call, so pass its `provider`, `model` and `effort` on every `spawn_agent` call. A persona carries no model or effort, and a spawn without them falls back to whatever the project last used on that CLI.
- **The reviewer families follow the writer.** `--writer-cli` names the CLI that actually wrote the work under review: the `provider` the implementer was spawned with, including after an escalation that moved it to another family. The resolve gives `reviewer-1` a route on another CLI and `reviewer-2` one on the writer's, swapping the configured pair when an escalation reversed it (it then reports `derived_from`), and refuses when no configured route fits. A refusal is a blocker to report to the human, never a reason to review on the wrong family. `plan-review` takes the planner's CLI the same way, and `adjudicator` one `--writer-cli` per CLI that wrote the work it judges: it takes the first step of its chain from a family none of them used (reporting the `escalation` when it moved), and refuses when none is.
- **Which reviewer step.** A writer that stayed in `implementer`'s CLI family gets each reviewer at its own step: its base step, or `--escalation <n>` for that reviewer alone when the row carries its hatch, so a `reviewer-2` hatch leaves Reviewer 1 at its base. When an implementer or fixer escalation step `m` moved the writer to another CLI family, pass `--escalation <m>` to `reviewer-1` and `reviewer-2` alike, and to the delta review of that fixer's work: that is the step `archflow-local config` checks for that escalation before the run starts, so a full task it accepted is never refused at review time.
- **Fixes and their checks are routed by the finding, not the task.** Most findings on a hard task are still small. On fix round 1, resume the task's implementer with `message_agent` when "When to resume an agent" holds; otherwise a fixer is a fresh spawn on the base `implementer` route unless a run-time hatch under "Escape hatches" applies. A fix verify is a closed question with a stated basis, so it is routed by how the fix can be checked, not by how bad the finding was: run it on `verifier-fast` when every finding is purely mechanical, when every fix is backed by a test or the reference whatever its severity, and when a fix that rests on `reading` is `minor`; run it on `verifier-deep` for a rework, a fix that adds derived logic, a fix written on an escalated route, or a critical or major finding whose fix has no independent test (the fixer's `ORACLE` says `own computation` or `no test`, or it did not see the test fail first). Keep the round's fixes together. One such finding moves the round to `verifier-deep`. When a fix's reasoning needs a second opinion, that is the cross-model delta review, not a stronger verifier.
- **The other review roles.** `reviewer-1` also runs the cross-model delta review of a fix and the whole-milestone review; `verifier-deep` tries to disprove a doubted finding; `merge-reviewer` folds overlapping reviews together; `deferral` checks the open deferred findings; `gate-fidelity`, `gate-architecture`, `gate-dogfood` and `gate-runtime` are the gate lenses; `adjudicator` judges the constitution.
- **The strongest route is usually the scarcest.** On a subscription it has its own, smaller allowance, and a run can exhaust it while the others have barely been used. A spawn that fails on a usage limit, a rate limit or a tooling error has shown nothing about the task: it is not `blocked`, and its task does not move up a step. Run it again on the same route when the limit allows. When an escalated review step fails on its allowance, fall back to that role's base route and record it under "Decisions to report"; when a role's base route cannot run, what needs it is blocked until it can, or until the human names another route. Planner work on `first-plan` waits for the allowance, or for the human to name another model. When a limit will not clear soon, let what is in flight finish, compact or end the session as "Context compaction" says, and tell the human which allowance ran out and when the run can continue.
- **Report what the routing bought.** The task log records which route wrote each task and how many fix rounds it took, and a brief milestone routing summary in `HISTORY.md` (if useful) totals them at milestone end before the task log is cleared. That is how the human, and the planner of the next milestone, learn whether the writer route is holding up or the hatches need to move.

Model names age. The routes live in the configuration, so a newer model changes `run.roles`, not this procedure.

### Planner routing

A planner job is routed by whether it decides the run's architecture. The first plan does, with no code yet to read, and that is where the strongest model buys the most. Later planning mostly works out rows inside the architecture it set, from merged code, and the plan review of each milestone's file and the gate lenses still judge what it writes.

- **First plan:** `first-plan`.
- **Feedback on a plan or milestone file just written** (from the human or a review): `message_agent` the original Archforge planner while it is still in this chat, unless the feedback rejects the approach itself ("When to resume an agent").
- **A fresh planner for a human revision** (when the feedback rejects the approach, or the original planner is no longer in this chat): `first-plan` when it changes the requirements, the architecture or the invariants; `milestone-detail` otherwise.
- **A fresh planner for a review revision** (when the review rejects the approach, or the original planner is no longer in this chat): `milestone-detail`, always. The reviewer found the defect and you decided it, so the planner carries out a decision rather than making one. A plan-stage revision still reaches the human at STOP 0.
- **Milestone detail:** `milestone-detail`, moving to a fresh planner on its escalation (`--escalation 1`) when:
  - the plan's milestone table marks the milestone for the escalation, with a reason. The first planner does this for a milestone whose architecture it knowingly leaves open, and the human approves it at STOP 0;
  - the last gate's fidelity or architecture lens confirmed a critical or major, so the design the milestone builds on has been shown wrong;
  - the planner returns `escalate`: the milestone needs a change to what a requirement, an architecture decision or an invariant in `PLAN.md` commits the run to, or an agent added or re-scoped. It writes nothing then, and names what has to be decided; put that in the escalated planner's prompt.

  When a planner on the base route returns `done`, read its diff of `PLAN.md` and `.claude/agents/`. A change there beyond correcting a detail, as you could yourself, is one that should have escalated: give the milestone to a fresh escalated planner, with the first planner's file as a draft. Record which route detailed each milestone, and why, under "Decisions to report".

Each planner is resolved as "Planner" in `PLANNING.md` describes and spawned with no `cwd`. Keep its CLI: the plan review that follows passes it as `--writer-cli`.

### Escape hatches

Prompting work is not a hatch: it runs on the `implementer` route like every task, and never on a cheaper one.

A task leaves the base routes only through a hatch: an escalation step of its role (`resolve --escalation <n>`). There are two kinds of reason, and they send a stronger model to different places:

- **The task is hard to write.** The base writer would get it wrong or badly shaped, and review would catch it. The cost is rework: fix rounds, or a shape later tasks have already copied. The hatch is an **escalated implementer**.
- **The task is hard to check.** An error would pass its tests and both reviewers, because the tests come from the same reasoning as the code. The cost is a silent failure: lost data, a double charge, a broken access boundary. The hatch is an **escalated reviewer** (an escalation step of `reviewer-2`, or of `reviewer-1` when its route has one), with an escalated implementer. The stronger model goes to the review because reviewing on it costs about half of implementing on it.

**At plan time** the planner assigns hatches, since it sees the whole design before any code exists. It reaches for them in this order:

1. **Write the check into the row.** State the invariant and the oracle that proves it: the reference values, the crash point after every commit compared with the uninterrupted run, the property that must hold for every input. A task with such an oracle is checkable whoever writes it, and often needs no stronger route at all.
2. **Clarify the feature.** Settle open design questions and give the writer the relevant interfaces and constraints.
3. **Name an escalated implementer** (`implementer` escalation 1) when the remaining design risk warrants it, such as an interface many later tasks will copy or a difficult integration.
4. **Name an escalated reviewer** when the task is of the kind that fails silently: concurrency and idempotency, a security or access boundary, money, deleting or migrating data, a novel algorithm.

Each hatch carries its reason in a clause on the task row, and the plan gives their total. The human sees the list at STOP 0 and approves it with the plan, so what the run spends above the base routes is known before it starts. Hatches the planner adds when it details a later milestone are listed, with reasons and the new total, under "Decisions to report". Hatches are typically a handful per milestone for the implementer and a few per run for reviewers; many more than that means step 1 or 2 was skipped. An implementer step past the first is not a planner's hatch: it happens only when the human names the task.

**At run time** a hatch opens on what the first attempt shows, not on a prediction:

- the first review finds a critical: that round's fixer runs on `implementer` escalation 1, or on the base route when the role has a single `escalate` step, since the first critical never takes the last. A round has one fixer, on the step its hardest finding needs; a run-time hatch that escalates a round spawns a fresh fixer on that route rather than resuming the base implementer;
- a fix fails its verify, or an implementer or fixer returns `blocked`: the next fresh agent runs one step up from the one that failed, and no higher than the step before the chain's last;
- a critical is still open after two fix rounds on that step: one fixer on the chain's last step takes the next round. Its fix gets the cross-model delta review as well as the verify, and a critical it leaves open is a halt for the human.

A role with no `escalate` steps has only its base route: each of these hatches runs a fresh agent on it, and a critical still open after the fix-round limit is a halt for the human.

Nothing else reaches the last implementer step at run time. A task that still fails without a critical is rescoped, deferred or taken to the human, who may name a stronger route for it. Record a run-time hatch on the round's decision line. When the escalation moves the writer to another CLI, the writer's family moves with it for every later review of the task.

## Changing the agents mid-run

"Run agents" in `PLANNING.md` describes the run's agents and what makes a kind of work its own domain. A task you add goes to the implementer of the domain its work belongs to, or to the general one.

The run learns what its agents should have been told. When the same finding returns across a domain's tasks, the lesson belongs in that domain's agents: add the line yourself, in the implementer and the reviewer, and record it as the skill's "Who decides" describes. A gate teaches the same way. A critical or major confirmed there is something a task review let through, so add what a task reviewer would have had to look for to that reviewer's lenses, unless the problem could only be seen in several tasks taken together, which is what the gate is for. Keep each agent's added `Domain guidance` section lean (typically ≤ ~2–4 KB): when updating agents mid-run, compacting a milestone, or detailing a later milestone, prune obsolete lessons and retired-milestone guidance so they are not paid for on every future spawn. Adding, removing or re-scoping an agent is a plan revision and goes to a fresh planner, as does a milestone that opens a new domain. Archforge reads the persona file at each `spawn_agent`, from the spawn's directory: a reviewer, verifier, gate lens or planner reads this checkout's `.claude/agents/` and sees a change at its next spawn, but an implementer or fixer reads its worktree's checked-out copy (`resolve --role implementer` refuses an agent the worktree does not hold). So commit an agent change before creating the next task worktrees, and give a fixer whose worktree predates it — or a resumed implementer — the new lesson in its prompt or message.

## Sub-agent contract

**Packet.** Before spawning a task's implementer, build its packet with `node <skill dir>/scripts/prepare-spawn.mjs packet --run <name> --milestone M<n> --task <id>`. It writes `packets/<id>.md` from the milestone file: the task row, its direct dependency rows, the `### M<n>.<k>` design subsections the row cites, and the `DEFERRED.md` entries carried to it, so you spend no output tokens copying milestone prose by hand. Build it again after you correct the row or route a deferred finding to the task. Keep it lean, typically ~10–15 KB. Standing milestone or domain conventions belong once in `BRIEF.md` and the domain agent, not in every packet. Append to the packet yourself only verbatim external reference material the agent cannot fetch. Agents read the packet instead of the design documents.

**Spawn.** Resolve the spawn, then call `spawn_agent` with what the resolve returned:

```bash
node <skill dir>/scripts/prepare-spawn.mjs resolve --role <role> --run <name> [--domain <domain>] [--task <id>] [...]
```

Pass `provider`, `model`, `effort` and `files`; `persona` when it is not null; `cwd` only when it is not null; a short `title` (at most 80 characters, such as `<id> implement` or `<id> R1`); and the `prompt`. `--domain` is the domain in the row's agent name, and the resolve falls back to the general agent when the domain has none of its own. `--task` puts the packet in `files`, and every reviewing role also gets `BRIEF.md` and its rubric or constitution files. `files` holds at most 16 paths; name any `overflow_files` in the prompt as files to read first. The prompt and the list of files share Archforge's 32 KiB limit, so pass paths, not contents.

**Where each sub-agent runs.** Archforge lets a sub-agent edit inside its working directory, so the directory is the boundary:

- **Implementers and fixers** run with `cwd` set to the task worktree (`resolve --role implementer --worktree <worktree>`, the one role the resolve gives a `cwd`). They write only there, never under `.archflow/runs/`, and return their block.
- **Every other sub-agent** (the reviewers, the verifiers, the merge reviewer, the planners, the plan reviewer, the deferral reviewer, the gate lenses and the adjudicator) runs with no `cwd`, at the repository root. It reads the task worktree by path, as its persona says, writes its own file under `<run dir>` directly, and returns its block. Its prompt gives the worktree path when there is one, and its output file as an absolute path.

**Prompt.** Pass the agent's mode, the packet's absolute path (worktrees do not contain the gitignored packet directory), `<run dir>`, the base commit, any task-specific pointers, and the exact output paths. The persona already carries the standing guidance, the context-budget rules and the return format, so a prompt is typically 20–40 lines.

**Return format.** Every agent ends with a short block, typically 15 lines or fewer (Archforge keeps 4 KiB of a report). Implementers return what the reviewer or fixer needs in this block; omit `reviews/<id>-impl.md` by default, writing a separate file only when a large artifact genuinely does not fit:

```
STATUS: done | blocked | needs-decision
FILES: <written/changed paths>
VERDICT: <one line; reviewers: PASS | FIXES-NEEDED (n critical, n major, n minor)>
NOTES: <≤3 bullets>
EXTRA: <implementers and fixers: work done beyond the task row or the listed findings, each with why it was needed; or none>
ALREADY-THERE: <optional, implementers: pre-existing structural debt spotted in touched files, with path and cost; omit if none>
QUESTIONS: <only if blocked/needs-decision>
```

`EXTRA` is how a sub-agent hands you work it judged necessary but was not asked for: a defect fixed in code the task depends on, a caller or test its change broke, a criterion it found to be wrong. The agent does the work and reports it; you decide whether it stays, in "Decide and fix". When an implementer reports `ALREADY-THERE`, pass that line into the reviewers' prompts alongside `EXTRA`, so a reviewer logs actionable pre-existing structural debt once as a `note` row (which the architecture gate lens reads); do not copy it into `PROGRESS.md`.

`needs-decision` means the agent stopped because going on would drop or weaken a requirement, contradict a decision marked `human`, or do something risky the packet does not cover. Decide it yourself whenever the skill's "Who decides" makes it yours, which it usually is when the question is only that the packet or `DECISIONS.md` did not cover the case. Halt for the human only when the decision is on their list, as the skill's "Talking to the human" describes. Either way, for a planner or a moderate, unescalated implementer still in this chat, `message_agent` can deliver the answer; otherwise the answer goes to a fresh agent with the decision in its prompt.

**Waiting for reports.** `spawn_agent` returns the agent's id at once. A child's completion report is durable and wakes the parent automatically when the child's turn ends. While it is still working, a child can call `message_parent` to wake the current parent with an interim message. A wake retry may repeat an unconfirmed interim message with the same message ID. An ended parent incarnation can lose its unconfirmed interim messages. Keep working on independent ready work meanwhile: spawn the next ready task, decide a finished review. When nothing independent is left before a sub-agent reports or sends an interim message, end the turn: Archforge wakes you with the next one. Do not poll; `list_agents` is for diagnosing a sub-agent's state, not for waiting. Such a turn is not a message to the human (the skill's "Talking to the human"). Keep "In flight" in `PROGRESS.md` current with each task's worktree, agent id and writer CLI (and note when a fix round resumed the same implementer), so a compaction or a new session can pick it up.

A chat has at most 10 live sub-agents. One that has finished stays idle until Archforge stops it after ten minutes; a spawn past the limit stops the longest-idle one, and is refused when none is idle. Size a batch so its implementers and reviewers fit (typically a handful of tasks at once); a refused spawn waits for a report and runs again.

**A report with no return block.** An implementer or fixer, the children with a `cwd`, is not carried live across an in-place update of the Archforge daemon: restart recovery brings it back with its turn interrupted, and its report may be empty or cut off. This says nothing about the task. Inspect the worktree (`git -C <worktree> status --short` and `git -C <worktree> diff HEAD --stat`), then `message_agent` the same agent to continue its job from what the worktree holds. That continues the job it was spawned for rather than starting a new round. When it cannot be reached, or comes back interrupted again, `stop_agent` it and spawn a fresh agent in the same mode, on the same route and worktree, whose prompt says the worktree holds an interrupted predecessor's work to continue from rather than reset (in fix mode the round's pre-fix tree id still marks where the round began). Any other sub-agent whose report is missing or cut off is run again fresh, after removing a partial file it left.

**When to resume an agent, and when to spawn fresh.** Archforge runs every `spawn_agent` sub-agent as a full CLI session — Claude sub-agents get the same 1-hour prompt-cache TTL as the parent session, not five minutes — so resuming an agent with `message_agent` is cheap when its context is still relevant (native built-in explorers stay one-shot read-only lookups). Decide by role and round:

- **Planner feedback** (human or review feedback on a plan, the milestone-detail step, or any Archforge planning agent): `message_agent` the original planner with the feedback while it is still in this chat. It keeps its research and the reasons for rejected alternatives; a fresh planner repeats the exploration and reopens settled choices. Spawn a fresh planner only when the feedback rejects the approach itself (a fresh re-plan on the route "Planner routing" gives) or when the original planner is no longer in this chat.
- **Fix round 1:** resume the task's implementer with `message_agent` (pointing it at the review file(s), the finding ids, and the round's pre-fix tree id) when it is still in this chat and all three hold:
  (a) every finding is local (a missed edge case, a missing or weak test, naming, error handling inside the task's design), not a design or approach finding;
  (b) the implementer's run was moderate — use its context size if Archforge exposes it, otherwise its reported turn count (thresholds: about 100k tokens or about 60 turns);
  (c) it was not an escape-hatch (escalated) implementer (which would mean fixing at the more expensive route), and no run-time escape hatch escalates the round to a stronger route.
  Otherwise spawn a fresh fixer on `--role implementer`, as before.
- **Fix round 2 and later, or any design-level finding:** always a fresh fixer. The implementer has already missed the issue once.
- **Reviewers** (including fix-verify reviewers, delta reviewers, merge reviewers, gate lenses, deferral reviewers and adjudicators): always fresh. Their value is independence.
- **No sub-agent waits on a review.** Each reviewer writes its own document directly, and you spawn a merge reviewer only when overlapping findings or human-review rows warrant it. The orchestrator is the one session that waits.

Archforge stops an idle sub-agent after 10 minutes, but `message_agent` still resumes it. A resume more than an hour after the agent's last turn rewrites its whole context into cache once. For a planner waiting on a human that is still far cheaper than re-exploring; for an implementer it is one reason (b) caps context size.

## Where tests run

The same tests on the same bytes say the same thing however often they run, and every run takes the machine from the other tasks. So each run of the tests has one owner and one reason:

| Tier | Who runs it | What it runs | When, and where |
|---|---|---|---|
| Task check | the implementer or fixer | the task's own tests: the test files its row names and the ones it wrote or edited, plus typecheck-level checks such as `tsc --noEmit` or `cargo check`, and lint | while it works, in its worktree |
| Merge check | you | each applicable command once over its group's merged test files | after the tasks that were in flight together are merged, in this checkout |
| Full validation | you | the full build (a whole-workspace or release compile, a bundle), the full suite and every slow test group | at each context compaction and each milestone gate, in this checkout |

- **The task check is the task's own tests, not every test near its files.** A command that picks tests by what imports the changed files, such as `vitest related` or `jest --findRelatedTests`, runs most of a suite when a core file changes; the plan's command takes test files by name. The typecheck covers what the task's own tests cannot see: a caller elsewhere that no longer compiles.
- **Share setup within a check.** Iterate with focused cases. Before handing off the implementation or a fix round, run every affected domain's task check on the combined change. Group files that share a command in one invocation. Rebuild code or regenerate fixtures when their inputs change. Group the merge checks the same way.
- **Reviewers are read-only by default: they do not repeat the task check.** The implementer ran it on the bytes under review, and its return gives the command, the result and how long it took. Reviewers review by reading the diff and tests; a single minimal probe (in a scratch directory outside the worktree) runs only when reading cannot settle a concrete serious defect. The run that does not rely on an agent's report is your merge check.
- **The merge check tests what nobody has run.** Tasks in flight together each passed on the base they started from, not on each other. One run over their test files after they merge covers the combination. A failure is a fix task (see below).
- **Full validation is not a per-merge step.** Run it before each context compaction and at each milestone gate, before the gate lenses, and not between merges; skip it at a compaction when this checkout's code is unchanged since the last full validation (merges and your own fixup commits both change it), and at the compaction that starts execution after STOP 0, when no task has run yet. When it fails, attribute the failure by reading it: the failing test, then the task whose files it exercises. Bisect only when that leaves it open, and bisect with the failing tests alone, never the whole suite. The failure is then a fix task.
- **Run commands directly.** Agents run install, build, typecheck, lint and test commands directly. On a host whose shell tool can run a command in the background and notify on completion (such as Claude Code or Antigravity), start anything that may run longer than about two minutes in the background and wait for the notification instead of polling. On a host without completion notifications (such as Codex), run it in the foreground. If a command gets stuck, the agent kills it and notes it in NOTES. Full validation at compactions and milestone gates is just the full command, run the same way.
- An agent that thinks a build or broader verification is needed says so in NOTES; you decide whether it is worth a run before the next full validation.

**Failures after merge need a fix task.** The code is already on the run branch and its worktree is gone. Group related failures of one feature in a row with the failing tests as acceptance tests, the original implementer agent and a review depth by the usual criteria. Run it through the per-task loop to its own commit. A trivial fixup, as "Decide and fix" allows, you may still make in this checkout: commit it on its own and list it in that task's review file as not separately reviewed. Anything larger that you repaired here yourself would be code only its author has read, which is what the loop exists to prevent.

Cost is reviewed like correctness. An implementer reports how long its check took, you pass that to the reviewers, and a reviewer treats a test that is slower than what it proves requires, or that repeats another test's protection, as a finding whose suggested fix names the cheaper test or the one to remove. Record how long the full suite took at each compaction. When it has grown out of proportion to what a milestone added, say so in the gate row and make the slowest tests a task.

## Per-task loop

Give the implementer the complete feature in one worktree. Start one open-ended review round on the integrated result, including the interactions between its parts. Send the accepted fixes together, then check whether each finding is resolved and whether the fixes broke anything. The task's depth is the one its row names ([review depth](shared/REVIEW.md#review-depth)).

1. **Prepare.** Build the packet ("Sub-agent contract"). Create the task's worktree from this checkout at the run branch's current commit, which holds every agent change ("Changing the agents mid-run"), as the [worktree contract](shared/WORKTREES.md) says: a linked worktree of this checkout's repository (Archforge refuses a child `cwd` inside any other repository), on a scratch branch named for the task:

   ```bash
   git worktree add -q -b <name>-<id> <run dir>/worktrees/<id> <base sha>
   printf '%s\tpending\n' "$(cd <run dir>/worktrees/<id> && pwd -P)" >> <run dir>/worktrees.tsv
   ```

2. **Implement.** Resolve `--role implementer --run <name> --domain <domain> --task <id> --worktree <worktree>`, with `--escalation <n>` when the row carries an implementer hatch, and spawn the implementer in implement mode with that `cwd`. Note the `provider` it was spawned with: that is the writer's CLI for every review of the task. Its setup confirms the worktree is at the base commit and installs dependencies. It writes code and tests, runs the applicable task checks until they pass, reports each command, result and duration, and never commits. Run tasks in parallel only when their file sets do not overlap: typically a handful at once.

3. **Review, once.** When the implementer returns, first put the worktree's `HEAD` back on the task's base commit, keeping its files (`git -C <worktree> reset -q --soft <base sha>`), before resolving or spawning anything for the task: reviewers read `git diff HEAD` and Reviewer 1's approval check compares with `HEAD`, so a commit the agent made against its instructions would hide that work from both. Then start the task's reviews together, each with no `cwd`, from the reviewer agent of the task's domain (which also takes this task's later merge, fix-verify and verify spawns). Give each the worktree path, the base commit, the packet, the task's review depth, which reviewer it is, the implementer's `EXTRA`, `ALREADY-THERE` (if any), reported check result and return-block notes (or `reviews/<id>-impl.md` only if one was written), and its output file as an absolute path. Each reviews the diff and its tests against the acceptance criteria by reading them, writes its findings table directly, and returns only its block without waiting for the other.
   - **Reviewer 1, every task:** resolve `--role reviewer-1 --run <name> --domain <domain> --task <id> --writer-cli <writer CLI> --subject phase-impl --worktree <worktree>`, with the `--escalation` "Which reviewer step" gives Reviewer 1. It writes `reviews/<id>-r1.md`.
   - **Reviewer 2, a `full` task:** resolve `--role reviewer-2 --run <name> --domain <domain> --task <id> --writer-cli <writer CLI>`, with the `--escalation` "Which reviewer step" gives Reviewer 2: Reviewer 1's only when the writer changed CLI family. It writes `reviews/<id>-r2.md`.
   - When Reviewer 1's resolve answers `approval_triggers` with `wait: true`, the work as it stands matches an approval rule. Pass what matched (`subject_match`, `content_matches`) to both reviewers, so it gets a `human-review` row checked against the diff. The halt itself comes at "Approve and merge", on the final tree, so the human is asked once, about what will actually merge.
   - Add the run's `adjudicator` (resolve `--role adjudicator --run <name> --task <id> --writer-cli <writer CLI>`, writing `reviews/<id>-constitution.md`) when the human asked at STOP 0 to hear about a rule's trigger as each task lands, or when the implementer's `EXTRA` shows the task departing from its approved row in a way a rule is about (access control, secrets, a public contract, database behavior). Record a standing choice in `PLAN.md`.

4. **Combine.** When the reviews have finished, read only the verdict line and findings table of each file (`grep '^|' <review>`). Each file keeps its own row ids; name Reviewer 2's rows `R2-<id>` on decision lines.
   - When the two overlap heavily, or `human-review` rows need checking against the diff, spawn a fresh reviewer in merge mode on `merge-reviewer` with `reviews/<id>-r1.md`, the worktree path, the packet and the files to fold in. It folds them into `reviews/<id>-r1.md`, updates the verdict, and returns only its block.
   - Otherwise keep the files apart, decide the rows in each, and pass every file with fix-now rows to the fixer and the fix verify.
   - A review that did not run, because its route failed, still blocks the task until it runs or the human waives it for that task.
   - A `human-review` row is yours to triage ("Human-review reasons"): it becomes a halt only when it names a decision that is the human's.

5. **Verify a doubted finding (optional).** When you doubt a finding you would act on, send it to a fresh reviewer on `verifier-deep` whose job is to disprove it, ideally with a minimal test. Pass the review file's absolute path; it appends `CONFIRMED` or `REJECTED` with evidence there and returns only its block. Batch doubted findings into one verifier. A row both model families raised independently is rarely wrong; a row from one source with no demonstrated failure is where a verify is worth its cost.

6. **Decide and fix.** Decide every finding in the task's review files. Do not decide by severity alone: severity tells you how bad it is; whether to fix it now depends on what leaving it costs.
   - **Unplanned work** (source `unplanned`, and the implementer's or fixer's `EXTRA`): keep, trim or revert it. This is your call, not the human's, unless keeping it would be a decision on the human's list.
     - Keep it when the task needed it, or when it is a correct fix that costs less to keep than to redo.
     - Trim or revert it when it widens the run without need, or move it to its own task when it deserves its own review.
     - When keeping it changes what the task row, a criterion or the architecture says, correct the plan (`PLAN.md`, or the row in its milestone file) and rebuild the packet, so later checks judge against the corrected row, and record the call as the skill's "Who decides" describes.
     - A reverted piece goes to the fixer with the other fix-now rows.
   - **A criterion or plan detail the code has shown to be wrong:** correct the plan instead of bending the code to it, on the same terms.
   - **Fix now** every confirmed critical, and any major where leaving it costs more later (or a minor riding along in a round that is already fixing a critical or major):
     - it has knock-on effects: dependent tasks build on the code, it shapes an interface or pattern others will copy, or it would make a later fix touch more files;
     - it is a real bug, not a style point: wrong output in an edge case, lost data, a security or resource leak;
     - the fix is cheap now while a fixer is already running, and expensive to rebuild later;
     - no later task touches that code, so deferring means nobody owns it.
   - **Minor-only reviews (0 critical, 0 major):** do not start a fix and fix-verify round by default. Fix now only when a minor is a real bug or has knock-on effects on later tasks. Handle trivial polish (typically ≤ 10 lines) as an orchestrator fixup noted in the review file, and defer or dismiss non-essential polish.
   - **A `structure` row** is decided the same way, and its knock-on effect is usually the whole question: fix it now when later tasks will build on that shape or copy it, because every one of them then pays for it and a later reorganization touches all of them. A small one goes to the fixer with the task's other findings. One that would reshape code other tasks are working in, or that was there before the task, becomes a task of its own, so the reorganization gets its own review and does not hide inside a behavior change. A run is meant to leave the code better organized than it found it, not only working.
   - **Defer** when it does not matter yet: it is cosmetic, a task that will rework that code anyway is the better place for it, or fixing it now would widen this task's scope. Record why in `DEFERRED.md` (see below).
   - **Dismiss** a finding that is wrong or not worth doing at all, with the reason in the review file.
   - Write each decision as a terse line under the round's table in the file the row came from: `<row id>: fix | defer → <owner> | dismiss | keep | revert | decided | halt — <reason>`.
   - Before sending fix-now findings, record the worktree's current tree so the fix can be checked on its own: `git -C <worktree> add -A && git -C <worktree> write-tree > <run dir>/packets/<id>-pre-r<k+1>.tree && git -C <worktree> reset -q`.
   - On round 1, when "When to resume an agent" holds (every finding is local, the implementer's run was moderate and unescalated, no run-time hatch escalates the round, and the implementer is still in this chat), resume the task's implementer with `message_agent` in fix mode: point it at the review file(s), the finding ids, the round's pre-fix tree id, and any agent guidance added since it started. Keep its agent id, worktree and writer CLI in `PROGRESS.md`'s "In flight" row, noting that the fix went to the same agent. Otherwise spawn a fresh fixer: a new spawn of the task's implementer agent in fix mode, resolved like the implementer (`--role implementer ... --worktree <worktree>`, the same `cwd`), on the base route unless a run-time hatch under "Escape hatches" applies (say which on the decision line); give it the review file(s), the finding ids, the round's pre-fix tree id, the packet, `<run dir>`, and any implementer notes from the return block. When the fixer (resumed or fresh) returns, soft-reset its worktree to the base (step 3), then record the fixed tree the same way into `<id>-post-r<k+1>.tree`.
   - When nothing needs fixing now, the task goes straight to "Approve and merge".
   - Deferred findings go into `DEFERRED.md`, one line each with a reason and the task that owns it (`→ <owner id>`), which is how `prepare-spawn.mjs packet` carries the entry into the owner's packet.
   - You may make trivial fixups yourself, typically 10 lines or fewer, in the worktree. List one made after the review in the task's review file as not separately reviewed. The whole-milestone review is what reads it, so a milestone that holds one runs that review rather than narrowing the gate to the constitution alone. Anything larger is a fix: it goes to a fixer and gets checked.

7. **Check the fix.** Check what the fixer changed, not the task again.
   - **Always: fix verify.** Spawn a fresh reviewer in fix-verify mode, on `verifier-fast` or `verifier-deep` as "Model routing" says. Pass `reviews/<id>-r1.md` (plus `reviews/<id>-r2.md` or `reviews/<id>-cr<k>.md` when verifying fixes to their unmerged rows), the finding ids sent to the fixer, both tree ids (the contents of the two `.tree` files), the worktree path, the packet, and the fixer's `EXTRA` and `ORACLE` lines and its reported check result. It appends round `r<k+1>` to `reviews/<id>-r1.md`. For each finding it says whether the fix resolves it and on what basis:
     - `test`: a test exercises the finding's failure scenario, the fixer saw it fail before the fix and pass after, and its expected values do not come from the fixer's own computation;
     - `reference`: the verifier compared the result with the run's reference itself;
     - `reading`: neither; it could only read the code and judge it right.

     It reads the fixer's changes for anything they broke, and adds a row only for a regression those changes caused or a listed finding that is still open. It does not review the rest of the task again.
   - **When the fix is hard to check: a cross-model delta review as well.** A verifier is reliable on "does the code now do what the finding asked". It is unreliable on "is this new reasoning right" when it shares the fixer's model family and tends to repeat its mistake. So the question is whether the fix can be checked against something the fixer did not produce:

     | The fix | Check |
     |---|---|
     | corrects a value, a condition, a missing case, a call or a name, and has a test that fails without it | verify |
     | adds logic whose expected results come from the reference or another independent source | verify |
     | adds or replaces derived logic (a formula, a numerical method, an algorithm, ordering or concurrency, a parser, a security check) that the verifier could confirm only by `reading`, or whose test values are the fixer's own | verify and delta review |
     | fixes a correctness finding in derived logic that only Reviewer 1 raised, and Reviewer 2 missed or disputed | verify and delta review |
     | reworks the implementation or changes an interface other tasks build on | verify and delta review |

     Lean toward the delta review for the tasks the plan gives an escalated reviewer, whenever a fix touches their core logic. Write the row that applied on the round's decision line. When the kind of finding already settles it, run the delta review beside the verifier; otherwise decide from the verifier's result. "Delta review of a fix" says how to run one; decide its points directly under `reviews/<id>-cr<k>.md` (or spawn a merge reviewer only when they overlap heavily with the fix verify).
   - **Typically one delta review per task.** Its findings are fixed and verified. Run another only when that fix is again derived logic the verifier cannot confirm.
   - Send unresolved findings and regressions together to the next fresh fixer and verify with fresh tree ids. When the same failure keeps returning in different cases, have the fixer check the underlying assumption against the feature's requirements before patching another case. You can authorize a local correction. Replacing the approved approach or reversing or narrowing a human decision requires human approval (see "Who decides" in `SKILL.md`).
   - Default limit: three fix rounds. After that, defer or dismiss what is left that is not critical, or rescope the task. A critical still unresolved is a halt for the human.

8. **Approve and merge.** The tree that passes the approval check is the tree that merges; the rule, the halt for a task that changes the review policy, and the one exemption are the skill's [trust boundaries](SKILL.md#human-trust-boundaries). The check reads the approval policy from the parent checkout (`--repo`), never from the task's own copy, which is part of the diff under check.
   - Put the worktree's `HEAD` on the task's base commit again, keeping its files: it is there since the last agent returned, and the reset guards the check against any commit since; stage the whole task and record its tree id; then list the policy files it changes and run the check, with nothing staged, unstaged or reset in between:

     ```bash
     git -C <worktree> reset -q --soft <base sha>
     git -C <worktree> add -A && git -C <worktree> write-tree        # record this tree id
     git -C <worktree> diff --cached --name-only <base sha> -- .archflow/config.yaml .archflow/constitution   # any path: halt
     node <skill dir>/scripts/prepare-spawn.mjs check-approval --subject phase-impl --worktree <worktree> --repo <repository root>
     ```

   - `"action": "proceed"` and no policy file: go on. `"action": "halt"`, or a policy file: unless the exemption applies, halt for the human, showing `subject_match`, `content_matches` and the policy files apart, and list the task under "Waiting on the human" as awaiting approval at merge, with the tree id. Other tasks keep moving meanwhile ("Halts"). On their approval, record it under "Approvals" with the tree id and go on from the same staged index; an answer that asks for a change goes to a fixer, and the changed tree is checked again.
   - Make the scratch commit from that same index (`git -C <worktree> commit -q -m "<name> <id>: scratch"`), and confirm `git -C <worktree> rev-parse 'HEAD^{tree}'` equals the recorded id. When it does not, the tree changed: run this step again from the soft reset, which takes `HEAD` off the scratch commit.
   - In this checkout, run `git merge --squash <name>-<id>`.
   - Resolve conflicts that have a mechanical owner (regenerate generated files, take the union of append-only registries). Halt on any conflict that needs judgment. A resolution that changes source by hand is listed in the task's review file like a fixup made after the review.
   - A resolution, or any other change made while integrating, means the commit will not hold the tree that was checked. Stage it and check what the commit adds to the run branch the same way, in this checkout: record its id, the staged result without the run's own files (`git ls-files -s -- ':!.archflow/runs' | git hash-object --stdin`), list the policy files (`git diff --cached --name-only HEAD -- .archflow/config.yaml .archflow/constitution`), and run `node <skill dir>/scripts/prepare-spawn.mjs check-approval --subject phase-impl --worktree <repository root> --repo <repository root>`. A `halt` or a policy file is decided as above, on that id. While it waits, nothing stays staged here: save the resolved result (`git diff --cached --binary > <run dir>/packets/<id>-integration.patch`), back the squash out (`git reset -q --merge` undoes it, removes the files it added and keeps your other uncommitted run files), and commit the halt. Other tasks keep merging meanwhile, and every check reads only committed policy. After the human approves, re-apply the saved result (`git apply --index <run dir>/packets/<id>-integration.patch`) and continue; when the answer asks for a change, delete the patch and send the change to a fixer in the task worktree. Right before the commit in step 9, compute the id again: when it is not the one checked or approved, the result changed, and it is checked again.
   - Never use a bare `git stash`: the stash stack is shared with every other worktree and session.

9. **Commit and release.**
   - One commit per task, subject `<name> <id>: <imperative summary>`. The squash merge has staged the task's changes; add the task's own review files by path (`git add <run dir>/reviews/<id>-*`) and the `PROGRESS.md` tick with any `DEFERRED.md` updates that go with it, and commit the index. `git add -A` in this checkout would sweep in other in-flight tasks' review files.
   - Tick the task log in `PROGRESS.md` with one compact line per task (`- <id> — <short sha> — <full|light> — <route> — <c/M/m; s> <n fix>`, typically ~100 bytes; note any run-time hatch or delta review briefly). Whenever you write any of a task's code yourself (a fixup, a conflict resolved by hand), add your own CLI to its route (`<route> + <your CLI> fixup`), even after the tick: the gate's adjudicator must come from a family none of the milestone's writers used. Close each deferred finding this task carried: cleanly fixed items are confirmed in the reviewer's return `NOTES` and simply removed from `DEFERRED.md` (git holds the commit), while a `carried` row is an unfixed or partly fixed finding that stays in `DEFERRED.md` routed to a new owner. The tick can ride along with the next commit.
   - Release the worktree once the integration commit exists, as the [worktree contract](shared/WORKTREES.md) says: no agent of this chat still working in it (`list_agents`), the scratch commit recorded in place of `pending`, then `git worktree remove <worktree>` and `git branch -D <name>-<id>`.
   - Call `get_context_usage` beside the commit, and check it as "Context compaction" says.

10. **Merge check.** When the tasks that were in flight together are merged, run each applicable task check once over its group's test files in this checkout. The full build and suite wait for the next compaction or the milestone gate ("Where tests run").

## Worktrees and temporary directories

The human comes back to this repository long after the run. A worktree, branch or temp directory the run left behind is something they find later and cannot tell is safe to delete, and on a long run these pile up by the dozen. So clean up as each piece of work ends, not at the end of the run:

- **Task worktrees** are created, recorded and released as the per-task loop and the [worktree contract](shared/WORKTREES.md) say. A discarded task's worktree is released the same way once the human or your own decision settles it, with its agent stopped first.
- **Compaction and completion.** Reconcile `worktrees.tsv` with `git worktree list` and carry unresolved ownership or changes forward in "Resume here".
- **Everything else outside the repository.** A directory you or a sub-agent makes for an experiment, a log or a downloaded reference is deleted by whoever made it, before that agent returns.

## Cross-model review of fixes and milestones

Reviewer 1 is the cross-model review of a task's first pass. Two more reviews put another model family in front of work that Reviewer 1 did not read, and the constitution adjudicator judges a milestone's integrated result. Each is a fresh spawn of the run's reviewer persona at the repository root, resolved like every spawn, that writes its own decision-only file and returns its block:

- **the delta review of a fix** ("Delta review of a fix"), on `reviewer-1` in `delta-review` mode, when the fix is hard to check ("Check the fix");
- **the whole-milestone review** at each gate ("Whole-milestone review"), on `reviewer-1` in `milestone-review` mode, beside the gate lenses;
- **the constitution adjudicator** at each gate, on `adjudicator`, over the same range.

The constitution is judged on the plan (the adjudicator the skill spawns beside the plan reviewer) and on each milestone's integrated result, not on every task: a task that follows its approved row gives it nothing new to judge. A trigger that matches therefore reaches you at the gate, for work already merged on the run branch and before any STOP, push or pull request; triage it there as "Human-review reasons" describes. Approval rules do not wait for the gate: every task's final diff is checked before it merges ("Approve and merge").

**An adjudication accounts for every rule.** Its resolve lists the repository's `active_rules` (id and version), and its return block's `RULES:` line lists each rule it judged with its verdict. Compare the two: a rule missing from `RULES:`, or at another version, means that rule was not judged, so the adjudication is incomplete and the gate cannot pass on it. Keep its file, even when it returned `blocked` naming the rules it could not judge: its rows for the rules it did judge stand. Spawn one fresh adjudicator for the missing rules alone, named in its prompt, writing the same file's stem with `-r2` (`reviews/gate-M<n>-constitution-r2.md`); the adjudication is complete when the two `RULES:` lines together cover `active_rules`, and a rule still missing is a failed review, as below. Triage the findings tables of both files and take the adjudication's verdict from their combined findings: a violation or human-review trigger in the first file stands whatever the `-r2` file returns.

A review that returns `blocked`, or no report, has not reviewed (except an adjudication's judged rules, above, whose `-r2` spawn is its one re-run): remove any partial file and run it again fresh, once. If it still fails, what it covers is blocked until it runs, unless the human waives it for that task or milestone, and the waiver is recorded in `DECISIONS.md`.

### Delta review of a fix

A delta review puts only the fix in front of a reviewer from another family than the fixer's. Resolve it like Reviewer 1, with the fixer's CLI as the writer, the escalation "Which reviewer step" gives that fixer, and the review files holding the findings being fixed:

```bash
node <skill dir>/scripts/prepare-spawn.mjs resolve --role reviewer-1 --run <name> --domain <domain> --task <id> --writer-cli <fixer CLI> --extra-file <run dir>/reviews/<id>-r1.md
```

Add `--extra-file <run dir>/reviews/<id>-r2.md` when the fix answers its unmerged rows. The prompt names mode `delta-review`, the worktree path, the round's tree ids (the contents of `packets/<id>-pre-r<k>.tree` and `packets/<id>-post-r<k>.tree`), the findings being fixed with their claims, the rows already decided that it must not reopen (deferred, dismissed, and your decisions on unplanned work), the fixer's `EXTRA` and `ORACLE` lines with its check command, result and how long it took, and the output file `<run dir>/reviews/<id>-cr<k>.md`. It reads the fix exactly as the fix verify does, `git -C <worktree> diff --stat <pre-tree> <post-tree>` and then `git -C <worktree> diff <pre-tree> <post-tree> -- <file>`, without touching the index, so the two run side by side on the same worktree.

### Whole-milestone review

Both gate reviews judge the milestone's merged work in this checkout, `<milestone start sha>..HEAD`. Keep the run's own ledger, review files and generated agents out of the subject: they are working files removed before a PR, not the product. Exclude each agent by the exact file the roster in `PLAN.md` lists, never by a name prefix, so a human's agent or another run's that shares the prefix stays in, and give both reviewers the same pathspec:

```bash
git diff --stat <milestone start sha> HEAD -- . ':!.archflow/runs' ':!.claude/agents/<agent>.md'   # one exclusion per roster agent
```

- **The cross-model reviewer.** Resolve `--role reviewer-1 --run <name> --writer-cli <producer CLI> --extra-file <run dir>/PLAN.md --extra-file <run dir>/milestones/M<n>.md`, where the producer is the CLI that wrote most of the milestone's code, usually the `implementer` route's. Its prompt names mode `milestone-review`, the start commit and the pathspec, the full validation result with how long the suite took and its slowest test files, the work no cross-model reviewer has read (`light` tasks, fixes that were only verified, fixups made after a review, conflicts resolved by hand), and the output file `<run dir>/reviews/gate-M<n>-cr.md`.
- **The constitution adjudicator.** Resolve `--role adjudicator --run <name> --extra-file <run dir>/PLAN.md --extra-file <run dir>/milestones/M<n>.md` with one `--writer-cli` for each CLI that wrote any of the milestone's code (its task log's routes, fixers and your own fixups and conflict resolutions included). Its prompt names the same start commit and pathspec, any approval rules, and the output file `<run dir>/reviews/gate-M<n>-constitution.md`.

### Human-review reasons

A `human-review` row (a constitution trigger the adjudicator reports, or an approval-rule match you passed on) is a reviewer's claim that a human is needed. It is evidence for you to weigh, not a verdict that stops the run: the reviewer cannot see what the human delegated to you. Triage each one against the skill's "Who decides" and write the outcome under the round's table.

- **Halt** when the reason names a decision on the human's list: the work changes what they get, reverses something they decided, or carries a risk the plan does not cover.
- **Halt** when the reason reports a kind of change the repository's rules single out for a human, such as database behavior, and the change is real. The repository owner asked to see that kind of change, whether or not the plan mentions it. Check the evidence first: a reason that points at a change the diff does not contain is dismissed like any wrong finding. An approval-rule match on a task halts at "Approve and merge", on the final tree.
- **Decide it yourself** when its only substance is that something was done or decided without a recorded human approval, and the thing is yours to decide: unplanned work you kept, a task row or criterion you corrected, a decision of your own, a local commit the plan's approval already covers. Record it as `<row id>: decided — <what you decided, and why it is not the human's>`.
- When a reason shows the plan no longer matches the code, that part is usually right. Correct the plan; it does not need the human unless the correction is theirs to make.

Never drop a reason silently. Each one you decide yourself is listed under "Decisions to report" in `PROGRESS.md`, so the human sees it in the next message that ends a turn and can overturn it.

If the same reason returns on task after task, the repository's rules do not fit an orchestrated run. Say so at the next STOP or in the next message that ends a turn, with the rule and how often it fired, and recommend the human review the rule; do not edit the rules yourself.

## Milestones and gates

A milestone is one complete set of work designed together, whose result can be judged whole; "What a milestone is" in `PLANNING.md` says where a plan draws the boundaries. A milestone ends with full validation (see "Where tests run") and then the gate lenses `PLAN.md` declares, which judge a result already known to build and pass instead of running the suite again. Each gate lens is a fresh reviewer, spawned in parallel with no `cwd` on its role (resolve `--role gate-<lens> --run <name>`, adding `--domain <domain>` when the lens judges one domain), and **owns its own review document**: pass `<run dir>/reviews/gate-M<n>-<lens>.md` as its absolute output path, so it writes its verdict and findings table directly and returns only its status block:

- **fidelity (`reviews/gate-M<n>-fidelity.md`):** the result against the reference and the requirements. It writes a requirement-by-requirement evidence table (each requirement the milestone was to meet, with the tasks and the test or observed behavior proving it, or gaps) plus its findings table;
- **architecture (`reviews/gate-M<n>-architecture.md`):** drift from the plan's architecture, shortcuts that force rework, and the shape of the milestone's code taken together: responsibilities that spread across tasks, units that grew past one job as several tasks added to them, the same state or rule now owned in two places, patterns that diverged between lanes. The task reviews see one diff each; this lens is where the sum is judged, and what it finds becomes cleanup tasks. Give it a bounded reading list: the plan's code shape, the milestone's diff stat, the files that changed most, and the milestone's `structure` and structural `note` rows in `reviews/`, not the whole codebase;
- **dogfood (`reviews/gate-M<n>-dogfood.md`):** use the result the way its consumer will, judge it against the plan's experience criteria when it has them, and report the friction;
- **runtime (`reviews/gate-M<n>-runtime.md`):** run it end to end and write the evidence and any failures.

The plan chooses each gate's lenses, with one exception: the last milestone always runs fidelity, over every requirement in the plan, and runtime. A run does not report done for something nobody ran end to end and checked against what was asked. When the result cannot be run in this environment, the final report says what was not run and why.

Spawn the whole-milestone review and the constitution adjudicator beside the lenses ("Whole-milestone review"). The review is the cross-model coverage for `light` tasks, for fixes that were only verified, and for how the tasks and their tests fit together; the adjudicator is the constitution review of the milestone's work, which the task reviews did not run. For a small milestone whose tasks were all `full`, whose fixes were small, and that holds no change only you have read (a fixup made after a task's review, a conflict resolved by hand), narrow the two to the adjudicator alone instead of skipping it, and say so in the gate row. Skip the adjudicator only when the repository has no active rules: a task's own adjudication judged its tree before fixes and integration, so it never stands in for the gate's.

Verdict: PASS, PASS-WITH-DEFERRALS, or FAIL. Any confirmed critical is a FAIL. A FAIL produces fix tasks, each with a review depth by the usual criteria. The one-review rule holds here too: a failed lens re-runs only to check that its own findings are fixed, and the whole-milestone review is not run again. The fix tasks a gate produces are covered by the next milestone's review; after the last milestone, spawn the adjudicator once over their range before the final STOP, as the narrowed gate runs it. Decide a gate's lesser findings the way the per-task loop does: one with knock-on effects for the next milestone becomes a fix task now. What its confirmed criticals and majors teach goes into the reviewers' lenses ("Changing the agents mid-run").

Record a gate row in `PROGRESS.md` (and a brief milestone routing summary in `HISTORY.md` if useful). A gate is not a STOP unless the plan declares one there, so do not stop to report it: the human is not watching mid-run. Include the gate's result in the next message that ends a turn, whether a STOP report, a halt, or the session's last message.

### Automatic milestone compaction

Once a milestone completes (passing its gate, any gate fix tasks, the deferral pass below, and its milestone report if declared), run Mode 1 of [the compaction contract](shared/COMPACT.md) in the same commit instead of carrying finished scaffolding forward; git history keeps the permanent record. That compacts the run's files. The commit is also a clean boundary for this session's own context check ("Context compaction"). For on-demand compaction of the run's files between milestones, the human can run `/archflow-compact`.

## Deferral pass

Deferring is a decision to revisit, not to forget. At each milestone end, after the gate, read `DEFERRED.md` whole and go over every entry. This pass is what catches an entry its owner never picked up, so it is the one time the whole list is read:

- **Fix:** it matters now. The milestone's work may have raised its cost, or its owner never picked it up. Make it a fix task, or add it to an upcoming task's goal.
- **Carry:** it still does not matter yet and a later task owns it. Confirm the owner exists in the plan.
- **Close:** it no longer applies, or it is not worth fixing. Remove it from `DEFERRED.md`; for a `won't fix`, append one `- closed` line with the reason to `HISTORY.md` so the final STOP report can surface it.

When the list is long, or you are not sure an entry still applies, send it to a fresh reviewer on `deferral` (resolve `--role deferral --run <name>`) with `<run dir>/reviews/deferral-M<n>.md` as its absolute output path. It checks each entry against the current code, writes its recommendation table (`| id | recommendation | owner | evidence |`) to that file, and returns only its summary block. You read the table and decide.

At the last milestone nothing can carry. Every open entry is fixed or closed before the final STOP. The final STOP report lists each won't-fix with its reason, so the human can overturn any of them; `grep -n "won't fix" <run dir>/HISTORY.md` finds them.

When the next milestone is "detailed at start":

- have a fresh planner, on the route "Planner routing" gives the milestone, write its file, `milestones/M<n>.md`, from what the run has learned: the milestone's design and its task rows, each with its review depth ("Planning agents" in `PLANNING.md`); you do not write them yourself;
- review it once before spawning any of its tasks, with a fresh plan reviewer, as the skill's plan review runs: resolve `--role plan-review --run <name> --writer-cli <milestone planner CLI> --subject phase-design --worktree <repository root>`, with `--extra-file` for `PLAN.md` and the new file (not the earlier milestones' files) and `--changed-path` for the paths its rows will change, writing `<run dir>/reviews/plan-M<n>-cr1.md`. Run it between batches, when nothing is writing into this checkout. Another model family reading the rows adds more than a second pass from the planner's family would;
- the rows need no human gate unless the milestone changes the requirements or a decision the human made, needs test infrastructure the plan's invariants do not list, or the resolve's `approval_triggers` show a `subject_match` (the repository asks a human to see every design review) or a content match on a path this checkout actually changed (the milestone's file, the plan, the agents): halt on that before its tasks spawn, since no task's check covers the run's own files. A content match only on paths you passed with `--changed-path` goes into the next message that ends a turn, since each such task halts before it merges anyway;
- send supported findings that change its design or rows back to the milestone's planner with `message_agent` (or to a fresh planner on `milestone-detail` when the review rejects the approach or that planner is no longer in this chat) as a revision, and make a wording fix yourself. A revision can change what the approval rules match, so check it again as the point above says, with the same `--changed-path` flags (`node <skill dir>/scripts/prepare-spawn.mjs check-approval --subject phase-design --worktree <repository root> --repo <repository root>`), before its tasks spawn;
- record the result in `PROGRESS.md`.

## Task boundaries and the plan table

**Draw boundaries by logical feature.** Keep the implementation steps for a feature in one row, including changes across layers, related variants and their checks. Line counts, turn estimates and build costs do not determine task boundaries. A shared build alone is no reason to combine unrelated features.

Split when there are independently useful outcomes, a prerequisite needs to be proved before dependent work can proceed, or the combined change cannot be implemented or reviewed reliably in one pass. Choose a boundary with a verifiable result on each side. Keep declared STOPs and separate human decisions intact.

For existing plans, treat old size estimates as informational. Keep each approved row intact unless a split is needed or a planner revises unstarted rows together. Preserve each part's acceptance criteria and external dependencies. A combined task takes the highest required review depth and the highest escalation for each role, including the implementer and each reviewer. Keep rows separate if one route cannot honor those requirements. Update references to changed task ids, including owners in `DEFERRED.md`, and commit the revised milestone before building packets.

The task rows live in `milestones/M<n>.md`, one file per milestone, with the design those tasks need. Executing a milestone takes that file and the plan's sections marked `(shared)`; only the planner reads the whole plan. A plan kept in one file grows with every milestone detailed, and everything that executes the run reads around all of it: one run's plan went from 83 KB to 404 KB, 226 KB of it task rows and more than half of those already merged.

Task table columns:

```
| id | goal | files | acceptance tests | depends on | agent | review | lane |
```

- **Agent** names the generated implementer agent that takes the task ("Run agents" in `PLANNING.md`), followed by `implementer` escalation `<n>` and the reason when the task has an implementer hatch ("Escape hatches").
- **Review** is the task's depth, `full` or `light` ([review depth](shared/REVIEW.md#review-depth)), followed by the reviewer role's escalation and the reason when the task has that hatch.
- **Acceptance tests** name the test files and list concrete assertions. For a task whose errors would otherwise hide, they carry the oracle: the invariant, and the check that proves it.
- **Dependencies**: `Tn` is a hard edge; `Tn (soft)` is a preference. `prepare-spawn.mjs packet` copies the direct dependency rows into the packet.
- **Lanes** group tasks that touch disjoint files, so they can run in parallel.
- **Carry-overs**: deferred findings a task must pick up are appended to its goal, citing their review id.

**Rows you write.** The planner writes the plan's rows. You write a row only for work the run has already shown to be needed: a finding, a failed check, a deferred finding, a cleanup a `structure` row asked for, or a split of an existing row. Apply the same feature boundaries to these rows, including fixes from a milestone gate. Use each failure scenario or failing test as an acceptance check and choose the agent and review depth by the usual criteria. Work that adds behavior or an interface the plan does not hold is a plan revision, and goes to a fresh planner.

## Context compaction

Every turn re-reads your whole context, so a session costs more per task the longer it runs. Rather than handing the run to a new session, the orchestrator compacts its own context in place with `compact_session` and carries on from the run's files. Only the orchestrator can: Archforge refuses `compact_session` from a sub-agent.

Keep the context lean meanwhile: prefer `grep -n` and bounded windows for large files, or delegate them; query JSON with `jq`; pipe long output through `tail`; let reports wake you instead of polling.

**When.** After each task's merge commit, call `get_context_usage` (beside the commit, so it costs no turn of its own) and pass what it reports to the check, with `null` for a value it does not know:

```bash
node <skill dir>/scripts/prepare-spawn.mjs check-compaction --used <used_tokens> --window <context_window> --percent <percent_used> --model <model>
```

The check uses the exact model's entry in `run.compaction` or `default` for an unlisted or missing model. A launch alias that names the orchestrator route's model takes that model's entry. When `used_tokens` and `max_tokens` are available, the token count alone decides, even if the window is unknown. The check uses `max_percent` only when the count or token cap is missing. Codex reports zero tokens just after a reload, so a zero reading always returns `continue`.

When the check answers `"action": "compact"`, stop starting new tasks immediately. Let the tasks in flight finish and merge, then compact at that clean boundary. When usage cannot be read at all, compact after a batch, typically 8–10 merged tasks. The skill's start of execution after STOP 0 is a compaction too, made by default to leave the planning conversation behind.

**How.**

1. With nothing in flight (`list_agents` shows no sub-agent working), run full validation unless "Where tests run" lets you skip it, and sweep the worktrees and temporary directories this session's finished work left behind ("Worktrees and temporary directories").
2. Rewrite `Resume here` in `PROGRESS.md` to active state only (below), and commit.
3. Call `compact_session` with the reload message below, filled in, and optionally `instructions` (only Claude Code uses them; another CLI ignores them and its answer says so in a `note`): for example, "Keep nothing of the run beyond what the reload message names; the run's files hold its state."
4. Read the answer as JSON and check only `status`. `scheduled` means the compaction runs once this turn ends: end the turn at once, with no further tool call and at most one plain line ("Compacting this session's context; the run continues by itself."). The reload message then arrives as the next message, and the run carries on.

The reload message, with every `<…>` filled in:

```
The /archflow-run-forge run <name> has just compacted this session's context. Do not rely on any summary of the earlier conversation: the run's files and git hold its state.
You are still its orchestrator, in the same Archforge chat. Its tools and the session's approved route are unchanged, so skip the skill's session checks.
1. Read <skill dir>/SKILL.md and <skill dir>/PROTOCOL.md.
2. Read <run dir>/PROGRESS.md and <run dir>/milestones/M<n>.md (<n> is the active milestone; when its file is not yet written, PROGRESS.md's next action says to detail it).
3. Read the shared part of the plan: awk '/^## /{shared = / \(shared\)$/} shared' <run dir>/PLAN.md
4. Read the decision index: grep -n -A1 '^## ADR' <run dir>/DECISIONS.md
5. In <repository root>, run git status, git log --oneline -15 and git worktree list, and call list_agents.
Then continue from step 3 of the protocol's "Resume" (reconcile the worktrees, then the ready set): <the next action, in one line>.
```

A reload message stands on its own and stays small: what the next action needs is in `PROGRESS.md`, not in the message.

**When it does not compact.** An answer other than `scheduled` means nothing was scheduled; one already scheduled or running refuses a second call, so do not call again. If the compaction is given up after it was scheduled (an interrupt, a failed turn, or a CLI waiting for the user), Archforge shows the human a notice and sends no reload message, and nothing in flight wakes the session: it sits idle until the human writes. When a message other than the reload message is the first to arrive after a `scheduled` answer, the compaction did not happen (`get_context_usage` still shows the old usage). Either way nothing is lost, because the run's state is committed: answer the human, go on from "Resume", and try once more at the next clean boundary; if it fails again, end the session for the human: in a message that stands on its own (the skill's "Talking to the human"), say what the session did (tasks merged, the full validation result and how long the suite took, the decisions you made with how to undo each), that the session could not compact, and the exact command that starts a new session on the orchestrator's route: `/archflow-run-forge <name>` (`$archflow-run-forge <name>` in Codex) in a chat the Archforge daemon starts.

**`Resume here`.** At every compaction, rewrite it to active state only, as `shared/templates/PROGRESS.md` lays it out: anything in flight, with its worktree, agent and writer CLI; the environment the next session needs to run things; carry-overs the next tasks need that `DEFERRED.md` does not already hold; and a short "Next" list. Prune any stale prose that has crept into `PROGRESS.md` before committing.

A compaction ends no session: what the human needs from it (a gate result, a decision you made) waits for the next message that does end one.

## Halts

Halt only for a decision the skill's trust boundaries give to the human; everything else is decided and reported, as the skill's "Who decides" says. Finish or park what is in flight first: let running agents return and record their results, so the question you ask reflects the whole state and the human's answer is not overtaken by a late result. Other tasks that do not depend on the answer keep going until they are merged; halt when only the blocked work is left, or straight away when the question affects everything. Then write the question, set the status, commit and ask once, with everything open in one message, as the skill's "Talking to the human" says.
