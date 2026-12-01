---
name: archflow-plan-t3
description: Design and implement a substantial change in T3 Code. Use for a high-quality plan written by a designated designer, explicit human approval, implementation in delegated worktrees, and independent model reviews. Can start or resume plans shared with archflow-run.
---

# Architecture Plan for T3 Code

Use the `archflow-plan-t3` skill in T3 Code with a short kebab-case run name and an optional ask. The active T3 session orchestrates, at the model and effort the human chose. The repo routes the designer, implementer, and reviewers independently. Use this for a substantial job whose design and review justify the compute.

Use the installed T3 delegation tools. If this session cannot use them, point the human to T3 Code or the Claude Code skill `/archflow-run`. Git and markdown hold the durable state under `.archflow/runs/<name>/`. Use the templates in `shared/templates/`, including the run's `.gitignore`. Read the [worktree contract](shared/WORKTREES.md), the [handoff contract](shared/HANDOFF.md) when switching hosts, and the [T3 procedure](T3.md) for dispatch and execution.

## Start or resume

Open the recorded branch in the intended worktree and inspect Git and `PROGRESS.md` before launching work. On a fresh plan, use the current topic branch or create a local plan branch from the default branch in this worktree. Keep unrelated edits out. A single session advances a plan at a time. Git identifies merged tasks. Check the ledger before acting on any outstanding delegation.

Record `Last orchestrator: archflow-plan-t3` under `Resume here` from the first checkpoint, including STOP 0. Keep `In flight` current so Claude Code can distinguish a settled checkpoint from work still owned by T3.

- **No plan or PLANNING.** Clarify the deliverable and boundaries, then send the design brief to the configured designer. Spend the strongest design route on requirements, architecture, invariants, consequential tradeoffs, and verification. Use targeted exploration when it materially improves that design. Have independent reviewers assess the resulting plan and record the disposition of their findings. Present the exact plan at STOP 0 with its worker routes, review depth, verification, milestones, and decisions needed. Commit the planning files and wait for explicit approval.
- **AWAITING USER.** Present the pending decision from `PROGRESS.md` and its report. Advance only after the human explicitly addresses that plan version, STOP, or halt. At STOP 0 check that the plan being accepted is the one reviewed, record the approval, clear the pending decision, and commit the status change to `RUNNING` before launching implementation.
- **RUNNING.** Delegate the next ready task from the current milestone. Require fresh independent review at the approved depth and verify fixes against their findings. Integrate locally, record the revision and evidence, and run the planned checks. At each milestone, review the integrated result and account for the requirements. Respect declared STOPs.
- **COMPLETE.** Present the final outcome and evidence. Ask before removing the plan files and its worktrees, then use the shared cleanup script.

## Decisions and guarantees

- Keep implementation behind explicit STOP 0 approval. Keep requirements, approved decisions, review depth, and repository policy in force through revisions and host changes. A substantial change to requirements, architecture, or invariants goes back to the designer and through the applicable approval.
- Every task in a new T3 plan gets an independent cross-family task review. For full tasks, launch the approved second-opinion review alongside it against the same candidate and give both reports equal weight. A missing required review blocks integration unless the human explicitly waives additional coverage for that task. Record the waiver in `DECISIONS.md`.
- Confirmed approval triggers, decisions reserved to the human, and unresolved critical findings require a halt. Record the precise issue, choices and consequences in the ledger. Record other material decisions and their rationale and report them at the next handoff.
- Commits stay local. Pushes, deployments, machine-global installs, and deletion of user data require explicit authorization. Treat the human's next message as steering for the plan, and report each STOP in a self-contained message.
