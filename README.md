# ArchFlow

A lightweight, human-centered development workflow for Claude Code, Codex, and Google Antigravity. ArchFlow gives an AI coding agent an independent second opinion from a different model family, checked against rules your repository owns, and uses it to run large jobs without a human approving every step.

## What It Does

ArchFlow has three parts:

- **`/archflow-counter-review`**: the counter-review. The agent that wrote a plan or finished a change spawns fresh reviewers through Archforge: one from another model family, one from its own family on request, and a constitution adjudicator when your repository has active rules. They read the work against the repository, a rubric and its constitution, and report what they found. The agent triages the reports; a human is brought in when a constitution rule's trigger or one of the `approval_rules` in `.archflow/config.yaml` matches (by default: SQL/database changes and material changes to an approved plan), and the agent must honor every human-review reason.
- **`archflow-local`**: a small CLI with two commands. `init` scaffolds `.archflow/config.yaml` (the route each spawned sub-agent runs on, approval rules, and what counts as live) and `.archflow/constitution/` (repository policy rules); `config` reports the effective routes, the live ref, constitution files, rubrics and approval-rule verdicts the skills read before they spawn anything.
- **`/archflow-run-forge`**: the workflow. You plan a large job once and approve it; from Claude Code, Codex or Antigravity, inside a chat the Archforge daemon started, the orchestrating session then hands each task to a sub-agent in its own worktree, has every task reviewed by a fresh reviewer from another model family (and a `full` task by one from the writer's family too), and keeps its state in markdown and git. It reads its routes and approval rules through `archflow-local config`.

Six skills put these in front of you:

| Skill | What it does |
|-------|--------------|
| `/archflow-init` | Runs `archflow-local init` and explains the result |
| `/archflow-constitution` | Explains and configures the repository's constitution rules |
| `/archflow-explore` | Maps a codebase into a maintained `docs/` set |
| `/archflow-counter-review [model]` | Runs a standalone counter-review of the current working tree or a plan with fresh reviewer sub-agents, optionally targeting a specific model (e.g. `sol-6.2`, `astra-6.3`, `opus`, `fable`, `hydrogen`, `neon`) |
| `/archflow-run-forge <name> [ask]` | Plans a large job, then orchestrates it on Archforge sub-agents from any of the three clients |
| `/archflow-compact [name] [--ship]` | Compacts a run's finished milestones, stale artifacts, and generated agents in place—or prepares a Ship & Continue reset—from any client |

## Install

```bash
git clone <this-repo>
cd ArchflowV2
./install.sh
```

This verifies the tracked offline payload, installs the bundle under
`${ARCHFLOW_HOME:-$HOME/.archflow}/bundle/`, creates the `archflow-local` launcher under
`${ARCHFLOW_BIN:-$HOME/.local/bin}/`, and installs the six skills:

- Claude Code skills in `~/.claude/skills/`
- Codex skills in `~/.agents/skills/`
- Antigravity skills in `~/.gemini/config/skills/`

The launcher directory must already be on `PATH`; otherwise the installer prints the exact
`export PATH=...` line and stops. Install just one client's skills with
`./install.sh --claude`, `./install.sh --codex`, or `./install.sh --antigravity`. Restart Codex after installing if the skills
are not listed yet. The CLIs your routes use (Claude, Codex, Antigravity) must be installed and authenticated; Archforge launches them.

In Codex, invoke skills with `$` instead of `/`: `$archflow-init`, `$archflow-constitution`, `$archflow-explore`, `$archflow-counter-review`, `$archflow-run-forge`, `$archflow-compact`. `/archflow-run-forge` and `/archflow-counter-review` work from every client, but only in a chat the Archforge daemon started.

## Usage

### 1. Initialize

From the repository you want ArchFlow to work in:

```
/archflow-init
```

This runs `archflow-local init`, which scaffolds `.archflow/config.yaml`, `.archflow/constitution/` (shipped rules in `default/`, yours in `custom/`), and `.archflow/.gitignore`. It writes nothing outside the repository and never edits the project root `.gitignore`. If a scaffold file differs from the shipped template, init refuses and names the file; keep your version, or re-run `archflow-local init --force` to replace every diverged scaffold file (this also resets `config.yaml`, while `constitution/custom/` is always preserved). `archflow-local config` reads the working tree, so the next spawn uses whatever is there; commit the files to share the policy.

### 2. Configure constitution rules (optional)

```
/archflow-constitution
```

Explains the constitution, inspects the current numbered rule files, and helps add, revise, or deprecate repository policy. Every active rule gets automated compliance review; a rule's optional `review_trigger` additionally requires a human decision when its condition matches. A requested policy change includes its scoped commit; explanation and inspection are read-only.

### 3. Explore (optional)

```
/archflow-explore
/archflow-explore authentication    # focus on a specific area
```

Produces or refreshes the maintained documentation set in `docs/`, each page stamped with its date, commit and covered paths so a refresh re-explores only what changed.

### 4. Review directly

Run a standalone counter-review of the current working tree (or a plan) without an orchestrated run:

```
/archflow-counter-review
/archflow-counter-review sol-6.2
/archflow-counter-review neon
```

It runs in a chat the Archforge daemon started. With no argument it spawns Reviewer 1 on the `reviewer-1` route from `run.roles` in `.archflow/config.yaml` (or the shipped default), resolved to another model family than your session's, plus the constitution adjudicator when you have active rules; add `full` for a second reviewer from your own family. Naming a model or shorthand replaces Reviewer 1's route for that call only, without modifying your config. The result is a plain-language summary of each reviewer's findings and any reason a human should look before the work is accepted. See [docs/workflow/SKILLS.md](docs/workflow/SKILLS.md#archflow-counter-review).

### 5. Orchestrated runs

Use `/archflow-run-forge <name> <ask>` (`$archflow-run-forge` in Codex) for a large job you want to approve once and then let run. It works from Claude Code, Codex or Antigravity, in a chat started by the Archforge daemon: Archforge provides the tools it spawns sub-agents with (on any of the three CLIs) and compacts its own context with. Anywhere else it says so and stops.

```mermaid
flowchart LR
  X["Clarify with you + planning research: explorers, reuse, dependencies, solution and experience research"] --> A[Planner writes plan + run agents]
  A --> B[Cross-family plan review]
  B --> C{You approve}
  C --> D[Batches of tasks: implement in worktree → review sized to risk → fix → verify the fix → approval check → merge → commit]
  D -->|compact context, reload from run files| D
  D --> E{Declared STOPs}
```

- **Each part runs on the route it needs.** Every role (planning and execution orchestrators, planners, research panels, implementer, reviewers, verifiers, gate lenses) has a route in `run.roles` in `.archflow/config.yaml`: a CLI (`claude`, `codex` or `antigravity`), a model, an effort, and optional stronger escalation steps. A role you do not set keeps the shipped default: the planning orchestrator and the planners on Antigravity `gemini-4-neon`, the plan review, the implementer (at `medium`, escalating to `high`, then `xhigh`) and Reviewer 2 on Codex `gpt-6.3-astra`, the execution orchestrator and Reviewer 1 on Claude `claude-opus-5-5`, and the two planning research panels with one seat on each CLI, because different model families give different answers. So plan in an Archforge chat on Antigravity and, once you approve the plan, run it in one on Claude Code; or set `run.roles.plan-orchestrator` and `run.roles.orchestrator` to the CLIs and models you use (the same route for both keeps one chat throughout). `archflow-local config` reports the effective routes, and the skill's `prepare-spawn.mjs` turns a role into an Archforge spawn. The orchestrator's context is re-read on every turn, so its route sets much of the cost, and a session started on another CLI or model stops and asks before it does anything. Planning research runs on the host CLI's own cheap sub-agents, apart from the solution-research and alternative-design panels; a planner on the strongest route (`first-plan`) always writes the plan. Prompting work (editing an AI prompt or anything that goes into one) never runs below the implementer route. The plan names the few tasks that get an escalated writer or reviewer, and you approve that list with it.
- **The orchestrator never writes the code itself.** It hands each task to a sub-agent working in its own worktree. The plan generates those agents per kind of work, so a physics task, a UI task and a database task each go to an implementer and a reviewer that carry that work's own guidance. Reviewers run fresh and read the worktree: Reviewer 1, from another model family than the writer's, on every task, and on a `full` task Reviewer 2, from the writer's family, in parallel. Each writes its own review document directly instead of bouncing prose through the orchestrator. Findings worth fixing now go back to the implementer on round 1 for local fixes (or to a fresh fixer), then the work is squash-merged and committed.
- **Each change is reviewed once; after that only the fix is checked.** A fresh reviewer always finds something, so sending a whole task back for review after every fix loops without converging. Instead a fresh verifier checks the fix alone. A fix that cannot be checked against anything independent, such as new math or a reworked approach, also gets a cross-model delta review of just the fix, from a spawned reviewer of another family. Tasks whose mistakes are cheap and visible, such as documentation, are marked `light` in the plan you approve and get Reviewer 1 alone; a spawned whole-milestone review covers them, and a constitution adjudicator judges the milestone against your rules. Sub-agents run only targeted tests on the files they touched; the orchestrator runs the merged tasks' tests once, and the full suite at each context compaction and milestone gate.
- **Everything is tracked in markdown.** Progress, decisions and reviews live in `.archflow/runs/<name>/`. When its context grows past the configured threshold, the orchestrator rewrites its resume notes, commits, compacts its own context and reloads from the run's files, so the run carries on without a restart. A new session picks the run up with the same command. The progress file holds only what the next session needs; git commits are the permanent record, while `HISTORY.md` stays minimal (won't-fix deferrals and optional brief milestone summaries).
- **You are involved only when it matters.** That means plan approval, the STOPs you declare, and halts for decisions that are yours: a change to what you get, reversing a decision you made, a risky change the plan does not cover, test infrastructure your repository does not have and the plan does not list, a kind of change your repository's rules ask a human to see (every task's final diff is checked against `approval_rules` before it merges), an unresolved critical finding, or an irreversible action. The orchestrator decides everything else, such as keeping a bug fix a sub-agent made along the way, and reports each of those decisions with how to undo it.

It needs an Archforge daemon session, the `archflow-local` launcher, Node 24, `bash`, and authenticated CLIs for the routes your configuration uses. The run directory and its generated agents (`.claude/agents/`) are working files that do not belong in a PR. When the run completes, the orchestrator offers to remove them and, on your yes, does it in one local commit you can revert.

## File Structure

```
.archflow/
  .gitignore                        # Contains only: /runtime/
  config.yaml                       # Sub-agent routes (run.roles), approval rules, live ref
  constitution/                     # Repository-owned policy rules
    default/                        # Shipped rules, refreshed only by init --force
    custom/                         # Preserved additions and ID-based replacements
  runs/
    my-run/                         # One directory per orchestrated run
      PLAN.md                       # Requirements, architecture, invariants, milestones, STOPs
      milestones/                   # Active milestone file (design and task table; compacted when completed)
      PROGRESS.md                   # Compact live state: status line, rewritten resume notes, active-milestone task log
      DEFERRED.md                   # Open deferred findings, each with its owning task
      HISTORY.md                    # Minimal record: won't-fix deferrals and brief milestone summaries
      DECISIONS.md                  # Decisions and waivers
      reviews/                      # Active-milestone decision-only review files (compacted when completed)
```

## Key Design Decisions

- **Human-in-the-loop**: The agent does the labor, including verification; you approve the plan and every declared STOP, and are asked about anything irreversible.
- **Independent review**: The session that wrote the work does not review it. By default reviewers come from the opposite model family, and every task in a run is reviewed by a fresh reviewer from another model family than its writer's before it merges.
- **Repository-owned policy**: The constitution lives in your repository and is judged by a constitution adjudicator on plans, milestones and counter-reviews; human decisions come from the rules' triggers and the configuration's `approval_rules` — the shipped defaults ask a human about SQL/database changes and material changes to an approved plan — and you can add, replace or retire them.
- **Plain markdown state**: A run's progress lives in files and git, so a lost session is resumed by running the skill again with the same name.

## Detailed Documentation

- [docs/OVERVIEW.md](docs/OVERVIEW.md) — maintained documentation set: the whole-system map, the CLI, and the skills, including how reviewers are spawned.
- [PURPOSE.md](PURPOSE.md) — what ArchFlow is trying to accomplish and how workflow changes are judged.
- [METRICS.md](METRICS.md) — automated baseline and run-over-run metrics (cost per task, model mix, planning/revision tokens, defects caught vs. escaped), generated by `npm run metrics`.
- [Model Routing & Subscription Calculator](https://aroton.github.io/ArchflowV2/calculator/) ([instant preview](https://htmlpreview.github.io/?https://github.com/Aroton/ArchflowV2/blob/main/docs/calculator/index.html) · [source](docs/calculator/index.html) · [intelligence rankings and tasks per subscription](docs/research/model-economics.md)) — interactive planner for choosing subscriptions and assigning ArchFlow roles with tie-breaker model preferences, refreshed live from Artificial Analysis and `mypriors.com/subsidies` via `npm run model-economics:sync`.

## Cleaning up older installs and repositories

Earlier versions of ArchFlow shipped an MCP server (`archflow-mcp`) and a gated task workflow with more skills. They are gone; what remains is above. Nothing breaks if you leave the old pieces in place, and most are cleaned up for you.

**An old install.** Re-running `./install.sh` removes what it provably wrote earlier:

- the `archflow-mcp` launcher in `${ARCHFLOW_BIN:-$HOME/.local/bin}/`, when it is exactly the two-line launcher an earlier install wrote;
- the retired skills `archflow-phase`, `archflow-prd`, `archflow-design`, `archflow-phase-design`, `archflow-phase-impl`, `archflow-status`, `archflow-upgrade`, `archflow-simple` and `archflow-plan-t3`, from each skill directory it installs into, only when the directory's `SKILL.md` names that skill;
- the retired `archflow-run` skill that `/archflow-run-forge` replaced, file by file: the directory is touched only when its `SKILL.md` is exactly what the last `archflow-run` release shipped, otherwise it is left whole and reported; then a file is removed only when its bytes are exactly what that release shipped, so a file you changed or added there is kept and reported, and a symbolic link is never followed;
- the `archflow` entry in `~/.gemini/config/mcp_config.json`, only when its command is `archflow-mcp` and the Antigravity skills are being installed (the default).

Anything that does not match is kept and reported. If you registered an `archflow` MCP server in a host's own settings, remove that entry by hand.

**A run the retired run skill is still orchestrating.** `/archflow-run-forge` does not take such a run over, and the install removes that skill together with its scripts. So before upgrading, finish the run, or remove it with the `shared/scripts/cleanup.sh` in that skill's folder.

**An old repository.** Run `archflow-local init` (or `/archflow-init`) once. It removes the `archflow` server that older inits registered in `.mcp.json` (when its command is `archflow-mcp`) and the marked ArchFlow block in `.codex/config.toml`, then scaffolds. Since the shipped templates have changed, it will usually then refuse at a diverged scaffold file: a `.archflow/config.yaml` that still carries retired keys (the old top-level `roles`, `producers` or `overrides` review routing, `implementation`, `repositories`, `max_attempts`, or a `designer`/`implementer` `run` map) is refused by `archflow-local config` until it is refreshed, so run `archflow-local init --force`, which replaces the config with the current template and refreshes the shipped default rules, preserving `constitution/custom/`. Re-add any custom routes under `run.roles` afterwards. Leftover `.archflow/tasks/`, `workflow.yaml` and `hazards.yaml` are no longer read by anything; delete them by hand when you no longer need the history. Older inits also added the line `.archflow/** -text merge=binary` to the repository's root `.gitattributes`. Nothing needs it now, and it makes git refuse to merge a run's notes line by line, so remove that line by hand; init leaves `.gitattributes` alone.
