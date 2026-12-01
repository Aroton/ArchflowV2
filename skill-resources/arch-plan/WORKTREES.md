# Run worktrees

Keep each task's implementation and fixes in isolated Git worktrees. The parent checkout holds the ledger and integrates reviewed work. For delegated jobs ask the host for isolation and record the path it actually returns. Claude Code and T3 can choose their own paths.

ArchFlow-created review scratch worktrees go under `.archflow/runs/<name>/worktrees/review.XXXXXX/wt` in the parent checkout. The run's `.gitignore` excludes `worktrees/` and `packets/`. Use Git to remove the worktree when its owner has finished and remove any empty scratch parent. A worktree can be nested inside the run checkout even when that checkout is itself a linked worktree.

## Record and release

Record each delegated worktree in `.archflow/runs/<name>/worktrees.tsv` as two fields separated by a literal tab. Use the absolute physical path and `pending` while the delegate or integration owns it:

```text
/absolute/path/to/the/worktree	pending
```

Get the path from the delegate result or host worktree information and cross-check it with `git worktree list`. Track active handles in `PROGRESS.md` until they settle, including a launch whose path is still pending. A handoff includes the ledger and any unfinished handles.

When the result is integrated or the human explicitly approves discarding it, verify the worktree is no longer in use, record the exact current Git commit in place of `pending`, and record the disposition in the task review or progress log. Keep any unintegrated commits, local edits, or unknown files for reconciliation. Remove generated files you can account for before releasing the worktree. An already removed worktree can be dropped from the ledger after confirming both its Git registration and its directory are gone.

## Cleanup

After the human authorizes removal of the run, settle its outstanding handles and run `bash <skill-dir>/shared/scripts/cleanup.sh <parent-worktree> <name>`. Use `--dry-run` to inspect the proposed removals. The script removes recorded clean worktrees at their released commits and scratch worktrees under this run's physical directory before deleting the ledger. Older external scratch worktrees need their own ownership evidence. Pending worktrees, changed commits, local files, unknown nested worktrees, and ignored files outside the run's scratch directories stop cleanup and keep the ledger. Report what remains and why. Branch refs are handled separately by the host or orchestrator.
