# ArchFlow

A lightweight, human-centered development workflow for Claude Code, Codex, and Google Antigravity. ArchFlow gives an AI coding agent an independent second opinion from a different model family, checked against rules your repository owns, and uses it to run large jobs without a human approving every step.

## What It Does

ArchFlow has three parts:

- **`archflow-local review`**: the counter-review. The agent that wrote a plan or finished a change sends it here; reviewers of another model family read it against the repository and its constitution and report what they found. The agent triages the reports; a human is brought in when a constitution rule's trigger or one of the `approval_rules` in `.archflow/config.yaml` matches (by default: SQL/database changes and material changes to an approved plan), and the caller must honor every returned human-review reason.
- **`archflow-local init`**: scaffolds what the review reads: `.archflow/config.yaml` (reviewer routing) and `.archflow/constitution/` (repository policy rules).
- **`/archflow-run`**: the workflow. You plan a large job once and approve it; the orchestrating session then hands each task to a sub-agent in its own worktree, reviews every task (in-model review plus the cross-model counter-review), and keeps its state in markdown and git.

Six skills put these in front of you:

| Skill | What it does |
|-------|--------------|
| `/archflow-init` | Runs `archflow-local init` and explains the result |
| `/archflow-constitution` | Explains and configures the repository's constitution rules |
| `/archflow-explore` | Maps a codebase into a maintained `docs/` set |
| `/archflow-counter-review [model]` | Runs a standalone counter-review of the current working tree or a plan, optionally targeting a specific model (e.g. `sol-6.2`, `astra-6.2`, `opus`, `fable`, `hydrogen`, `neon`) |
| `/archflow-run <name> [ask]` | Plans a large job, then orchestrates it across fresh sessions |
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
are not listed yet. Reviewer CLIs (Claude, Codex, Antigravity) must be installed and authenticated for the clients your routes use.

In Codex, invoke skills with `$` instead of `/`: `$archflow-init`, `$archflow-constitution`, `$archflow-explore`, `$archflow-counter-review`, `$archflow-compact`. `/archflow-run` is installed for every client but currently needs Claude Code as its orchestrator.

## Usage

### 1. Initialize

From the repository you want ArchFlow to review:

```
/archflow-init
```

This runs `archflow-local init`, which scaffolds `.archflow/config.yaml`, `.archflow/constitution/` (shipped rules in `default/`, yours in `custom/`), and `.archflow/.gitignore`. It writes nothing outside the repository and never edits the project root `.gitignore`. If a scaffold file differs from the shipped template, init refuses and names the file; keep your version, or re-run `archflow-local init --force` to replace every diverged scaffold file (this also resets `config.yaml`, while `constitution/custom/` is always preserved). Review reads the working tree, so the next review uses whatever is there; commit the files to share the policy.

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

With no argument it uses `.archflow/config.yaml` (or shipped defaults); naming a model or shorthand overrides the route for that call only without modifying your config. You can also call the CLI directly:

```bash
archflow-local review --producer claude --input review.json
```

The payload carries the ask, the stage (`plan` before work starts, `implementation` for the finished change) and the paths the work touches; the result lists each reviewer's report. See [docs/cli/COMMANDS.md](docs/cli/COMMANDS.md) for the payload, result, and error codes.

### 5. Orchestrated runs

Use `/archflow-run <name> <ask>` in Claude Code for a large job you want to approve once and then let run:

```mermaid
flowchart LR
  X[Cheap explorers] --> A[Planner writes plan + run agents]
  A --> B[Cross-model plan review]
  B --> C{You approve}
  C --> D[Batches of tasks: implement in worktree → one review + cross-model review → fix → verify the fix → merge → commit]
  D -->|handoff| D
  D --> E{Declared STOPs}
```

- **Each part runs on the model it needs.** The orchestrating session is meant to run on Opus at high effort: its context is re-read on every turn, so its model sets most of the cost. Cheap explorers (Haiku at xhigh effort by default) map the repository into notes, and a planner sub-agent on the strongest model (Fable today) always writes the plan from them. Sub-agents write ordinary code on Sonnet (prompting work—editing an AI prompt or anything that goes into one—never uses Sonnet and always runs on Opus 5.5 at high) and every task is reviewed on Opus; the plan names the few other tasks that get a stronger writer or a Fable review, and you approve that list with it. A session started on any other model than the orchestrator's stops and asks before it does anything.
- **The orchestrator never writes the code itself.** It hands each task to a sub-agent in its own worktree. The plan generates those agents per kind of work, so a physics task, a UI task and a database task each go to an implementer and a reviewer that carry that work's own guidance. The orchestrator runs the opposite-family counter-review (`archflow-local review`) on that worktree while a fresh reviewer checks the work against the task's acceptance criteria in parallel; each writes its own review document directly instead of bouncing prose through the orchestrator. A fresh fixer handles the findings worth fixing now, then the work is squash-merged and committed.
- **Each change is reviewed once; after that only the fix is checked.** A fresh reviewer always finds something, so sending a whole task back for review after every fix loops without converging. Instead a fresh reviewer verifies the fix alone. A fix that cannot be checked against anything independent, such as new math or a reworked approach, also gets a cross-model review of just the fix. The opposite-family counter-reviewer covers code, structure, and tests in one pass on each `full` task; the constitution reviewer runs on the plan and at each milestone gate. Tasks whose mistakes are cheap and visible, such as documentation, are marked `light` in the plan you approve and skip the per-task cross-model review; a whole-milestone counter-review covers them. No sub-agent waits on a review or is resumed later: an idle agent's prompt cache is gone after about five minutes. For the same reason sub-agents run only targeted tests on the files they touched; the orchestrator runs the full suite once per batch.
- **Everything is tracked in markdown.** Progress, decisions and reviews live in `.archflow/runs/<name>/`. Every few tasks the orchestrator writes a handoff, and you restart it in a fresh session with the same command. The progress file holds only what the next session needs; git commits are the permanent record, while `HISTORY.md` stays minimal (won't-fix deferrals and optional brief milestone summaries).
- **You are involved only when it matters.** That means plan approval, the STOPs you declare, and halts for decisions that are yours: a change to what you get, reversing a decision you made, a risky change the plan does not cover, a kind of change your repository's rules ask a human to see, an unresolved critical finding, or an irreversible action. The orchestrator decides everything else, such as keeping a bug fix a sub-agent made along the way, and reports each of those decisions with how to undo it.

It needs the `archflow-local` launcher and authenticated reviewer CLIs. The run directory and its generated agents (`.claude/agents/`) are working files that do not belong in a PR. When the run completes, the orchestrator offers to remove them and, on your yes, does it in one local commit you can revert.

## File Structure

```
.archflow/
  .gitignore                        # Contains only: /runtime/
  config.yaml                       # Reviewer routing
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
- **Independent review**: The session that wrote the work does not review it. By default reviewers come from the opposite model family, and every task in a run gets a cross-model counter-review before it merges.
- **Repository-owned policy**: The constitution lives in your repository and is judged on every review; human decisions come from the rules' triggers and the configuration's `approval_rules` — the shipped defaults ask a human about SQL/database changes and material changes to an approved plan — and you can add, replace or retire them.
- **Plain markdown state**: A run's progress lives in files and git, so a lost session is resumed by running the skill again with the same name.

## Detailed Documentation

- [docs/OVERVIEW.md](docs/OVERVIEW.md) — maintained documentation set: the whole-system map, the CLI, the review flow, child-reviewer dispatch, and the skills.
- [PURPOSE.md](PURPOSE.md) — what ArchFlow is trying to accomplish and how workflow changes are judged.
- [METRICS.md](METRICS.md) — automated baseline and run-over-run metrics (cost per task, model mix, planning/revision tokens, defects caught vs. escaped), generated by `npm run metrics`.
- [Model Routing & Subscription Calculator](https://aroton.github.io/ArchflowV2/calculator/) ([instant preview](https://htmlpreview.github.io/?https://github.com/Aroton/ArchflowV2/blob/main/docs/calculator/index.html) · [source](docs/calculator/index.html) · [intelligence rankings and tasks per subscription](docs/research/model-economics.md)) — interactive planner for choosing subscriptions and assigning ArchFlow roles with tie-breaker model preferences, refreshed live from Artificial Analysis and `mypriors.com/subsidies` via `npm run model-economics:sync`.

## Cleaning up older installs and repositories

Earlier versions of ArchFlow shipped an MCP server (`archflow-mcp`) and a gated task workflow with more skills. They are gone; what remains is above. Nothing breaks if you leave the old pieces in place, and most are cleaned up for you.

**An old install.** Re-running `./install.sh` removes what it provably wrote earlier:

- the `archflow-mcp` launcher in `${ARCHFLOW_BIN:-$HOME/.local/bin}/`, when it is exactly the two-line launcher an earlier install wrote;
- the retired skills `archflow-phase`, `archflow-prd`, `archflow-design`, `archflow-phase-design`, `archflow-phase-impl`, `archflow-status`, `archflow-upgrade`, `archflow-simple` and `archflow-plan-t3`, from each skill directory it installs into, only when the directory's `SKILL.md` names that skill;
- the `archflow` entry in `~/.gemini/config/mcp_config.json`, only when its command is `archflow-mcp` and the Antigravity skills are being installed (the default).

Anything that does not match is kept and reported. If you registered an `archflow` MCP server in a host's own settings, remove that entry by hand.

**An old repository.** Run `archflow-local init` (or `/archflow-init`) once. It removes the `archflow` server that older inits registered in `.mcp.json` (when its command is `archflow-mcp`) and the marked ArchFlow block in `.codex/config.toml`, then scaffolds. Since the shipped templates have changed, it will usually then refuse at a diverged scaffold file: your existing `.archflow/config.yaml` keeps working for review as it is (keys it no longer uses are ignored), so keeping it is safe; `archflow-local init --force` refreshes the config and the shipped default rules, preserving `constitution/custom/`. Leftover `.archflow/tasks/`, `workflow.yaml` and `hazards.yaml` are no longer read by anything; delete them by hand when you no longer need the history. Older inits also added the line `.archflow/** -text merge=binary` to the repository's root `.gitattributes`. Nothing needs it now, and it makes git refuse to merge `/archflow-run` notes line by line, so remove that line by hand; init leaves `.gitattributes` alone.
