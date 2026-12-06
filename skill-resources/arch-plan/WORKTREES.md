# Run worktrees

Keep each task's implementation and fixes in an isolated Git worktree. The parent checkout holds the ledger and integrates reviewed work.

The orchestrator creates each task worktree itself, from the parent checkout, at `.archflow/runs/<name>/worktrees/<id>` on a scratch branch at the task's base commit (`git worktree add -b <name>-<id> <path> <base-sha>`), and passes its absolute path as `cwd` to the implementer's and every fixer's `spawn_agent`. It must be a linked worktree of the repository the orchestrator's session is rooted in: Archforge refuses a child `cwd` inside any other `.git`, including another repository's worktree nested in the workspace (ADR-014). Reviewers and verifiers run at the parent root and read the worktree by path; nothing but the implementer or fixer writes into it.

The run's `.gitignore` excludes `worktrees/` and `packets/`. A worktree can be nested inside the run checkout even when that checkout is itself a linked worktree.

## Record and release

Record each task worktree in `.archflow/runs/<name>/worktrees.tsv` as soon as you create it, as two fields separated by a literal tab. Use the absolute physical path (`pwd -P`) and `pending` while an implementer, a fixer, or integration owns it:

```text
/absolute/path/to/the/worktree	pending
```

Cross-check the path with `git worktree list`. Track active worktrees, their agent ids and writer CLIs under "In flight" in `PROGRESS.md` until they settle; a context compaction or a new session picks them up from there and the ledger.

When the result is integrated or the human explicitly approves discarding it, verify the worktree is no longer in use (no agent `list_agents` shows is still working in it), record the exact current Git commit in place of `pending`, and record the disposition in the task review or progress log. Keep any unintegrated commits, local edits, or unknown files for reconciliation. Remove generated files you can account for before releasing the worktree. A released worktree can then be removed (`git worktree remove <path>`) along with its integrated scratch branch, or left for cleanup. An already removed worktree can be dropped from the ledger after confirming both its Git registration and its directory are gone.

## Cleanup

After the human authorizes removal of the run, settle its outstanding worktrees and run `bash <skill-dir>/shared/scripts/cleanup.sh <parent-worktree> <name>`. Use `--dry-run` to inspect the proposed removals. The script removes recorded clean worktrees at their released commits and scratch worktrees under this run's physical directory before deleting the ledger. Older external scratch worktrees need their own ownership evidence. Pending worktrees, changed commits, local files, unknown nested worktrees, and ignored files outside the run's scratch directories stop cleanup and keep the ledger. Report what remains and why. Branch refs are handled separately by the orchestrator.
