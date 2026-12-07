# Run compaction and mid-run reset

A long run accumulates scaffolding—finished milestone files, old task packets, closed review rounds, verbose resume notes, embodied ADRs, and stale agent guidance—that every later session and sub-agent pays to carry. Git history already holds every merged `<name> <id>:` commit and every prior review file. This contract defines the single host-agnostic procedure for compacting a run in place (Mode 1), and for resetting a run after shipping completed milestones mid-run (Mode 2). It works identically from Claude Code, Codex/GPT, and Antigravity/Gemini, inside or outside an Archforge session. It compacts the run's files; the orchestrator's own context compaction (`compact_session`) is the run skill's and separate.

## Preflight and safety boundaries

Run these checks before changing or deleting anything:

1. **Reconcile state with Git.** Inspect `git status`, `git worktree list`, `.archflow/runs/<name>/PROGRESS.md`, and `.archflow/runs/<name>/worktrees.tsv` (see [WORKTREES.md](WORKTREES.md)).
2. **Check what is in flight or uncommitted.**
   - **Mode 1 (in-place compaction)** stops only when:
     - uncommitted non-run source changes exist in the main checkout (such as an in-progress merge or manual edit);
     - a live orchestrator or sub-agent is actively writing to this checkout right now. The orchestrator compacting at a milestone checks that its own `list_agents` shows no running children; `list_agents` sees only the calling session's children, so from any other session, which cannot see the orchestrator's agents, ask the human to confirm the orchestrator is stopped before changing any file, whatever `PROGRESS.md` shows (a gate's reviewers can be writing with no task marker); or
     - uncommitted or untracked changes exist in a run or agent file that compaction would **delete or discard** before Git records it (for example an uncommitted finished-milestone review or an uncommitted `.claude/agents/` edit; automatic milestone-completion compaction folded into the orchestrator's completion commit folds its own freshly written completion edits directly).
   - **Idle in-flight tasks in separate worktrees do not block Mode 1** (the common case when an orchestrator session hits a usage limit or pauses mid-task). Leave every in-flight task untouched—preserve its `In flight` line in `PROGRESS.md` (even if `PROGRESS.md` has an uncommitted update recording it), leave its `pending` entry in `worktrees.tsv` and its linked worktree untouched, and leave its `packets/<id>*` and `reviews/<id>*` untouched—and compact all settled milestones, merged logs, stale merged packets, and ownership-verified agents around it. Report the preserved in-flight tasks and worktrees in the closing summary.
   - **Mode 2 (`--ship` reset)** stops if any task is `In flight`, any `worktrees.tsv` entry is `pending`, or any uncommitted edit exists, because Mode 2 removes the whole run. Never clobber uncommitted user or task work.
3. **Preserve human trust boundaries and live control state.** Compaction never changes or clears:
   - `STATUS` in `PROGRESS.md`;
   - `Waiting on the human` (any open STOP or halt question);
   - `Approvals` (the human's recorded answers);
   - unreported entries under `Decisions to report`;
   - approved requirements, routing, and review coverage in `PLAN.md`;
   - any `human`-marked ADR in `DECISIONS.md` governing remaining work;
   - open deferred findings in `DEFERRED.md` owned by remaining milestones.
4. **Stay local and reversible.** Never push, deploy, install into machine-global locations, delete user data, or run `scripts/cleanup.sh` without explicit human authorization.

## Mode 1 — In-place compaction

Used automatically by the `/archflow-run-forge` orchestrator when a milestone completes (in the milestone completion commit) and on demand mid-run via `/archflow-compact` (or `$archflow-compact`).

A run is a **Forge run** when its `PLAN.md` routes its sub-agents through `.archflow/config.yaml` `run.roles` (it is orchestrated by `/archflow-run-forge`, `$archflow-run-forge` in Codex). A run the retired Claude-Code-only `/archflow-run` still orchestrates is compacted the same way, except that its `Resume:` line and its agents' frontmatter and command wrappers stay as that runner needs them. Compaction never converts such a run into a Forge run, and `/archflow-run-forge` does not take it over; installing this version removes the retired runner and its scripts, so finish such a run, or remove it with its own `cleanup.sh`, before upgrading.

### Finished milestones

For every milestone already marked complete on `PROGRESS.md`'s Milestone board (having passed its gate, any gate fix tasks, its deferral pass, and its milestone report if declared):

- **Remove finished scaffolding:** read the task IDs belonging to `M<n>` from `milestones/M<n>.md` before deleting it, then delete `milestones/M<n>.md`, finished gate lens reviews `reviews/gate-M<n>-*.md` (keeping `reviews/gate-M<n>-fidelity.md` alongside `reviews/STOP-<n>-report.md` while that STOP is still awaiting the human), deferral reviews `reviews/deferral-M<n>.md`, milestone plan reviews `reviews/plan-M<n>-cr*.md`, and `packets/<id>*` and `reviews/<id>-*` (`<id>-r1.md`, `<id>-r2.md`, `<id>-cr<k>.md`) for every task ID in `M<n>` (covering both `M<n>-T1` and non-prefixed `T1` IDs; once M1 is complete, also delete `reviews/plan-cr*.md`; keep `reviews/M<n>-report.md` if present, and keep `reviews/STOP-<n>-report.md` while that STOP is still awaiting the human). Git history retains every merged commit and prior review file.
- **Remove stale pre-run research:** once M1 is complete, delete stale pre-run `research/*.md` exploration notes (subsequent planners read the shipped codebase directly). Keep `research/planning.md` only while the run is still in `PLANNING`.
- **Prune `DECISIONS.md`:** remove or condense finished-milestone ADRs already embodied in shipped code. Retain active/forward-looking ADRs, every `human`-marked ADR governing remaining milestones, and any `orchestrator` ADR not yet covered by a STOP report until that report is written.
- **Clear finished task-log lines:** remove finished-milestone rows from `PROGRESS.md` `## Task log` without copying them into `HISTORY.md` (git `<name> <id>:` commits are the permanent record).

### Active-milestone live-state cleanup

Run these checks on every compaction—they carry the biggest win on long active milestones:

- **Compact `PROGRESS.md` `## Task log`:** keep strictly one compact line per merged task of the active milestone, following [templates/PROGRESS.md](templates/PROGRESS.md):
  `- <id> — <short sha> — <full | light> — <model> — <c/M/m; s> <n fix>` (typically ~100 bytes; no review prose or finding recaps). Aim for `PROGRESS.md` ≤ ~5–10 KB total.
- **Rewrite `PROGRESS.md` `## Resume here`:** keep active state only—`In flight`, `Environment`, `Carry-overs`, and `Next`. Strip stale finished-milestone notes and accumulated per-session lesson paragraphs. Surface any durable, task-independent repository conventions removed from `Resume here` as proposed additions for `CLAUDE.md` or `AGENTS.md` rather than silently losing them.
- **Remove stale active-milestone packets:** delete gitignored `packets/` artifacts belonging to already-merged active-milestone tasks (`packets/<id>.md`, `packets/<id>-*.tree`), leaving packets and reviews for unmerged or in-flight tasks intact.
- **Compact `HISTORY.md`:** keep it minimal per [templates/HISTORY.md](templates/HISTORY.md)—retain closed `won't fix` deferred lines (needed for the final STOP report) and optional brief milestone routing summaries; drop verbose per-session recaps and archived task-log dumps.
- **Upgrade and trim generated run agents in `.claude/agents/` (when present):**
  - **Ownership guard:** edit only regular (non-symlink) files matching `<name>-implementer.md`, `<name>-reviewer.md`, or `<name>-*-{implementer,reviewer}.md` whose frontmatter `name` matches the filename stem and whose description contains `"Spawned only by the <name> orchestrator"` (the same ownership rule `scripts/cleanup.sh` uses). Leave symlinks, prefix-overlapping other runs, and human-owned agents untouched.
  - Prune retired-milestone guidance and obsolete session workarounds so each agent's `Domain guidance` stays concise (typically ≤ ~2–4 KB).
  - In a Forge run, if older agents predate the current templates ([templates/agents/implementer.md](templates/agents/implementer.md) and [templates/agents/reviewer.md](templates/agents/reviewer.md)), bring them up to date. Refresh a reviewer that lacks a mode the template defines, or its `RULES:` return line, from the template, keeping the persona's own `Domain guidance` section; bring an implementer's mode, worktree, command-running (dropping obsolete `wait.sh` wrappers), and return guidance up to date: it works in the `cwd` worktree and never writes under `.archflow/runs/`.
  - Preserve each agent's install and task-check commands, its frontmatter `name`, and its `"Spawned only by the <name> orchestrator"` ownership line so persona lookup, checks, and `scripts/cleanup.sh` continue to work. Archforge reads persona files live at each `spawn_agent`, so an edit applies to the next spawn without a restart (for an implementer or fixer, once committed before its task worktree is created).
- **Reconcile released worktrees:** check `worktrees.tsv` and `git worktree list` per [WORKTREES.md](WORKTREES.md). Remove only clean `released` task worktrees under `.archflow/runs/<name>/worktrees/`, and drop entries whose Git registration and directory are both already gone. Leave `pending` (in-flight), orphaned, or dirty worktrees untouched and report them in the summary—never discard uncommitted user or task work.

### Local commit

Stage only the compacted run files and any updated `.claude/agents/<name>-*.md` files, preserving unrelated working-tree and index changes. Commit locally on the run branch with `<name> compact: <short summary>` (when invoked automatically at milestone completion, fold the compaction into the milestone completion commit). Never push.

## Mode 2 — Mid-run "Ship & Continue" reset

Run Mode 2 **only on explicit human request**—typically after completed milestones have been merged or shipped to the default branch and the human wants to continue remaining milestones without prior-milestone baggage.

1. **Extract a compact continuation seed brief** (typically ~10–15 KB, written where the human asks or presented cleanly so the fresh continuation run can start from it) containing only:
   - remaining requirements and milestones from `PLAN.md`;
   - invariants, commands, and approved routing/review coverage;
   - open `DEFERRED.md` entries owned by remaining milestones;
   - active, forward-looking ADRs (including every `human` ADR still governing remaining work);
   - durable workflow or environment constraints needed by the remaining milestones.
2. **Confirm deletion explicitly.** Show what will be removed (running `bash <skill-dir>/shared/scripts/cleanup.sh <repo> <name> --dry-run` is a safe preview) and wait for explicit human authorization before deleting the old run.
3. **Reconcile and clean up.** Settle or commit any uncommitted ledger edits so every deleted tracked file is preserved in Git history, reconcile worktrees per [WORKTREES.md](WORKTREES.md), and run:
   ```bash
   bash <skill-dir>/shared/scripts/cleanup.sh <repo> <name>
   ```
   Report what was removed, how to restore tracked files (`git revert <commit>`), and any blockers or leftover worktrees. Remaining milestones can then start as a fresh run against the shipped codebase using the continuation seed brief.
