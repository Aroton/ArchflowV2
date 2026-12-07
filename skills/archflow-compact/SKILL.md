---
name: archflow-compact
description: Compact an ArchFlow run's ledger, packets, reviews, and generated agents in place—or prepare a mid-run Ship & Continue reset—from any client or model without touching live control state or human trust boundaries.
---

# Compact Run

Compact an existing `.archflow/runs/<name>/` run, as `/archflow-run-forge` (`$archflow-run-forge` in Codex) creates it, so long runs stay lean and cheap for every subsequent session and sub-agent. This skill is host-agnostic and runs cleanly from Codex/GPT (`$archflow-compact`), Claude Code (`/archflow-compact`), or Antigravity (`/archflow-compact`): it needs no Archforge session, no orchestrator model check, and no sub-agent spawns, and works on whatever model and client you invoked it from. It compacts the run's files, not any session's context.

Follow [shared/COMPACT.md](shared/COMPACT.md) as the single source of truth for the compaction rules, alongside [shared/WORKTREES.md](shared/WORKTREES.md), [shared/REVIEW.md](shared/REVIEW.md), `shared/templates/`, and `shared/scripts/cleanup.sh`.

## Arguments and run selection

Arguments: `[run-name] [--ship]`

- If `<run-name>` is given, target `.archflow/runs/<run-name>/`.
- If `<run-name>` is omitted and `.archflow/runs/` contains a single run, select it automatically.
- If several runs exist, list each run with its `STATUS` line and approximate directory size, and ask the human which one to compact. If none exist, say so and stop.
- Without `--ship`, run **Mode 1 (in-place compaction)**. With `--ship`, run **Mode 2 (mid-run Ship & Continue reset)**.

## Authorization and trust boundaries

- **Mode 1 (in-place compaction):** Invoking this skill authorizes scoped in-place compaction of the selected run and its local commit on the run branch without another approval. Stage only the compacted run files and any updated ownership-verified run agents in `.claude/agents/`; preserve all unrelated index and working-tree changes.
- **Mode 2 (`--ship`):** Preparing the continuation seed brief and running `shared/scripts/cleanup.sh --dry-run` is safe, but running `shared/scripts/cleanup.sh` to delete the old run always requires explicit human confirmation first.
- **Hard boundaries:** Never change `STATUS`; never clear `Waiting on the human`, `Approvals`, or unreported `Decisions to report`; never clobber uncommitted non-run source changes or in-flight task worktrees; never remove `human`-marked ADRs governing remaining work; and never push, deploy, install into machine-global locations, or delete user data.

## Procedure

1. **Measure before.** Record the current sizes of `PROGRESS.md`, `HISTORY.md`, `DECISIONS.md`, `reviews/`, `packets/`, `milestones/`, and any ownership-verified run agent files in `.claude/agents/`.
2. **Run preflight** per [shared/COMPACT.md](shared/COMPACT.md): reconcile `git status`, `git worktree list`, `PROGRESS.md`, and `worktrees.tsv`.
   - For **Mode 1**, stop only if uncommitted non-run source changes exist in the main checkout, a live process is actively writing to this checkout, or uncommitted/untracked changes exist in files compaction would delete or discard before Git records them. Do **not** block Mode 1 for an idle in-flight task sitting in a separate linked worktree (such as a session paused by a usage limit): preserve its `In flight` line, `pending` `worktrees.tsv` entry and worktree, and its `packets/<id>*` / `reviews/<id>*` files untouched, and compact settled state around it.
   - For **Mode 2 (`--ship`)**, stop if any task is `In flight`, any `worktrees.tsv` entry is `pending`, or any uncommitted edit exists.
3. **Execute the requested mode** per [shared/COMPACT.md](shared/COMPACT.md):
   - **Mode 1:** Prune finished-milestone scaffolding (including gate lens reviews, deferral reviews, and task artifacts such as `reviews/<id>-r1.md` and `reviews/<id>-r2.md` collected from `milestones/M<n>.md`), stale pre-M1 research, embodied ADRs, and finished task-log lines; compact active-milestone `PROGRESS.md` (strictly one compact line per merged task, active-only `Resume here`), `HISTORY.md` (preserving `won't fix` lines and optional brief milestone summaries), and stale merged-task `packets/`; upgrade and trim ownership-verified run agents in `.claude/agents/` against `shared/templates/agents/` while preserving their working install and task-check commands; reconcile released worktrees per [shared/WORKTREES.md](shared/WORKTREES.md); commit locally (`<name> compact: <short summary>`) when tracked files changed.
   - **Mode 2 (`--ship`):** Extract the compact continuation seed brief for remaining milestones, preview removal with `bash <skill-dir>/shared/scripts/cleanup.sh <repo> <name> --dry-run`, and wait for explicit human confirmation before running `shared/scripts/cleanup.sh` without `--dry-run`.
4. **Measure after and report.**

## Report

End with a plain-language, conversational summary that stands on its own:

- **Before / after sizes:** `PROGRESS.md`, `HISTORY.md`, `DECISIONS.md`, `reviews/`, `packets/`, `milestones/`, and `.claude/agents/<name>-*.md`.
- **What changed:** what was pruned or upgraded versus what was kept (including any preserved in-flight tasks, worktrees removed, reconciled, or left untouched).
- **Conventions to promote:** any durable, task-independent repository conventions removed from `Resume here` that you propose adding to `CLAUDE.md` or `AGENTS.md`.
- **Commit and recovery:** the local commit summary (noting nothing was pushed) and how to restore any removed tracked file from Git (`git checkout <parent-sha> -- <path>` or `git revert <commit>`).
