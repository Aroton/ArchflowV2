# OVERVIEW

**Explored:** 2026-12-07 · **Commit:** `22d74c7` · **Covers:** `src/local/`, `src/policy/`, `src/init/`, `src/contracts/`, `src/repository/`, `assets/`, `skills/`, `skill-resources/`, `install.sh`, `scripts/`

ArchFlow gives an AI coding agent a second opinion from a different model, and a repository-owned set of rules that opinion is checked against. The agent writes a plan or finishes some work; ArchFlow has fresh reviewers from another model family read it, and reports what they found. The agent (and the human it works for) still decides what to do with the findings. For large jobs it also orchestrates the whole thing: a plan the human approves, then tasks written and reviewed by sub-agents.

This page is the map. It describes the system as built, for humans auditing it. Caps-named pages under `docs/` are the maintained set, refreshed by `/archflow-explore`; `docs/validation/` and `docs/research/` are separate point-in-time evidence that is not kept current.

> **A review reports on what its reviewers read. It never authorizes, approves, or advances anything.** The human approves plans and STOPs; reviewers advise.

## The three surfaces

| Surface | What it is | What it is trusted with |
|---|---|---|
| **Skills** (`skills/`) | Playbooks for initialization, repository policy, exploration, standalone review, run compaction, and orchestrated implementation from Claude Code, Codex or Antigravity. | The agent follows their guidance and honors explicit human approvals. |
| **`archflow-local` CLI** (`src/local/`) | One bundled program with two commands: `init` and `config`. | Reading the repository and its config and printing one JSON answer. `init` writes only the scaffold files and removes old registrations it can prove it wrote; `config` writes nothing. Neither launches a model. |
| **Archforge** (a separate daemon) | The host whose chats run the orchestrated workflow and the standalone counter-review. Its `spawn_agent` tool starts a sub-agent on `claude`, `codex` or `agy` with a chosen model, effort, files and working directory. | Starting, isolating and collecting every sub-agent that plans, writes or reviews. It knows nothing of ArchFlow. |

The split is deliberate. Every sub-agent that plans, writes or reviews goes through Archforge `spawn_agent`, on a route from the repository's `run.roles`; cheap read-only exploration (the run's planning explorers, `/archflow-explore` workers) stays on the host CLI's own built-in sub-agents. The CLI holds only what is ArchFlow-specific and benefits from being code rather than prose: the scaffold, and the resolution of routes, constitution files, rubrics and approval rules.

Details of the commands are in [cli/COMMANDS.md](cli/COMMANDS.md); the skills are in [workflow/SKILLS.md](workflow/SKILLS.md).

```mermaid
flowchart LR
    Human(["Human"])
    Skill["Skill in an Archforge chat<br/>(run-forge, counter-review)"]
    Prep["prepare-spawn.mjs<br/>role → spawn"]
    Config["archflow-local config<br/>routes, constitution, rubrics,<br/>approval triggers"]
    Files[(".archflow/config.yaml<br/>.archflow/constitution/")]
    Forge["Archforge spawn_agent"]
    Agents["Sub-agents on claude / codex / agy<br/>planners, implementers, reviewers,<br/>constitution adjudicator"]

    Human <--> Skill
    Skill --> Prep --> Config --> Files
    Prep --> Skill
    Skill --> Forge --> Agents --> Skill
```

## `archflow-local init`

Input-free (it never reads stdin; `--force` is its only flag). From the repository root it:

1. removes the exact MCP registrations older versions wrote (an `archflow` server in `.mcp.json` whose command is `archflow-mcp`, and the marked block in `.codex/config.toml`), leaving anything it cannot prove it owns;
2. scaffolds `.archflow/config.yaml`, `.archflow/constitution/` (`default/` shipped rules, `custom/` repository rules) and `.archflow/.gitignore`;
3. reports diagnostics: the Node version, and any ancestor git-ignore rule that would hide the scaffold.

If a scaffold file already differs from the shipped one, init refuses with `scaffold-diverged`; `--force` overwrites shipped files but preserves `custom/`. Nothing requires init: with no `.archflow/config.yaml` or constitution, `config` answers from the shipped template and rules in the installed bundle.

## `archflow-local config`

Also input-free, and read-only. It answers what a skill needs to know to spawn a sub-agent, so no skill parses YAML or guesses defaults itself: the effective `run` routes (each role's CLI, model, effort and escalation steps, with the shipped defaults filling any role the repository does not set) and the context-compaction thresholds, the `live` ref that says which code others already depend on, the active constitution rule files, the bundled rubric paths, and, given `--subject`, whether the repository's `approval_rules` ask a human to see that stage or the paths a worktree changed. It refuses a routing where Reviewer 1 is not from another CLI family than the implementer or Reviewer 2 is not from the same one (`CONFIG_INVALID`). Its caller is the run skill's `prepare-spawn.mjs`, which both `/archflow-run-forge` and `/archflow-counter-review` use. See [cli/COMMANDS.md](cli/COMMANDS.md#config-what-a-spawn-reads).

## Review

There is one review mechanism: a fresh sub-agent, spawned through Archforge on a route from `run.roles`, that did not write the work. It reads the change (or plan), a brief and its rubric, and returns a findings table in the shared review contract's format. Three kinds take part:

| Reviewer | Route | Judges |
|---|---|---|
| Reviewer 1 | `reviewer-1`, from another CLI family than the writer's | the stage rubric (`assets/rubrics/`): correctness, interfaces, structure, verification evidence, tests |
| Reviewer 2 | `reviewer-2`, from the writer's family | the same ground, on `full` work |
| Constitution adjudicator | `adjudicator` | each active constitution rule: compliance, and whether its `review_trigger` matched |

In an orchestrated run these review every task, fixes that need a second family, each milestone, and the plan. `/archflow-counter-review` uses the same three roles for a standalone review of the working tree or a plan, outside any run. A matching `approval_rules` entry or a matched constitution `review_trigger` becomes a reason a human must look before the work is accepted; the skill, not the CLI, takes it to the human.

## Installation and shape on disk

`install.sh` copies one bundle, `dist/archflow-local.mjs`, with an `assets/` directory beside it, writes an `archflow-local` launcher, and copies the skills for Claude Code, Codex and Antigravity. It gives `archflow-run-forge` and `archflow-compact` each their own copy of the common resources from `skill-resources/arch-plan/`, and removes the files of the retired Claude Code-only orchestration skill an older install left, only when the old `SKILL.md` is byte-for-byte the last release's, and then only the files that are byte-for-byte what that release shipped; an older or customized install is left whole and reported. The CLI finds its assets as siblings of the bundle. From a source checkout it finds `assets/` two levels up. See [DEPENDENCIES.md](DEPENDENCIES.md) for the build.

In a repository, ArchFlow owns only `.archflow/config.yaml`, `.archflow/constitution/`, `.archflow/.gitignore` (which ignores `/runtime/`) and, for the orchestrated workflow, `.archflow/runs/<name>/`. There is no database and no workflow state file.

## The orchestrated workflow

`archflow-run-forge` orchestrates a large job from Claude Code, Codex or Antigravity, in a chat the Archforge daemon started. Archforge supplies what the skill needs on every client: `spawn_agent` to start a sub-agent on any of the three CLIs (with a working directory, which bounds where it may edit), and `get_context_usage` and `compact_session` so the orchestrator can compact its own context in place. Outside such a chat the skill stops before doing anything. Its `scripts/prepare-spawn.mjs` (Node built-ins only) calls `archflow-local config` and turns a role into a spawn, checks approval rules, builds task packets and decides when to compact.

A human approves the plan before implementation. Each task is implemented in a linked worktree of the checkout and reviewed by fresh sub-agents that did not write it: Reviewer 1, from another model family, on every task, and Reviewer 2, from the writer's family, on `full` tasks. Each review writes its own markdown document under `.archflow/runs/<name>/reviews/`; a task's final diff is checked against the approval rules before it merges, and each task lands as one local commit. A hard-to-check fix and each milestone as a whole get a cross-model review from spawned sub-agents too (a delta review and a whole-milestone review, with a constitution adjudicator at the gate). See [workflow/SKILLS.md](workflow/SKILLS.md).

## Page map

- [cli/COMMANDS.md](cli/COMMANDS.md): the two commands, flags and output.
- [workflow/SKILLS.md](workflow/SKILLS.md): the six skills, the counter-review and the orchestration workflow.
- [COMPLEXITY.md](COMPLEXITY.md): per-subsystem simplification audit.
- [PATTERNS.md](PATTERNS.md): code idioms and conventions, with file references.
- [DEPENDENCIES.md](DEPENDENCIES.md): runtime and toolchain surface, external programs, release.
- [TESTING.md](TESTING.md): vitest projects, npm scripts, where tests go.
- [LIMITATIONS.md](LIMITATIONS.md): what the system does not guarantee.

## Glossary

- **Role**: a named job in `run.roles` (`plan-orchestrator`, `orchestrator`, `first-plan`, `implementer`, `reviewer-1`, `reviewer-2`, `adjudicator`, the gate lenses and the rest). Each role has one route: a CLI, a model, an effort and optional escalation steps; the two planning panels (`solution-research`, `alternative-design`) instead list one route per model family, so their seats give independent answers.
- **Stage**: `plan` or `implementation`, which picks the rubric a reviewer reads. Approval rules name the same two stages as the subjects `phase-design` and `phase-impl`; those names survive in config keys for compatibility.
- **Constitution**: versioned rules in `.archflow/constitution/` (`default/` shipped, `custom/` the repository's own). The constitution adjudicator judges every active rule; a rule with a `review_trigger` can also name a reason for human review.
- **Approval rule**: a `config.yaml` entry (`subjects` or content path globs) that asks a human to see matching work before it is accepted.
- **Live / in flight**: code reachable from the `live` ref in `config.yaml` (`origin/main` by default), outside its `prototype_paths`, is live, as is anything the human confirms live outside git, and plans and reviews keep compatibility with the shape it has there. Everything else (a feature branch, unpushed commits, a run's own work) is in flight and is changed in place, with no cutover or migration.
- **Archforge**: the separate daemon whose chats host an orchestrated run and the standalone counter-review. Its sub-agent tools start each agent on any of the three CLIs. It is general-purpose and knows nothing of ArchFlow's skills or configuration.
