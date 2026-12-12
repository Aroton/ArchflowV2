# cli/COMMANDS

**Explored:** 2026-12-07 · **Commit:** `22d74c7` · **Covers:** `src/local/`, `src/init/`, `src/policy/`, `src/contracts/errors.ts`, `assets/config.template.yaml`, `skills/archflow-run-forge/scripts/prepare-spawn.mjs`

`archflow-local` is ArchFlow's standalone CLI. It has two commands: `init`, which prepares a repository's `.archflow/` files, and `config`, a read-only report of the routes, policy files and approval checks a skill needs before it spawns a sub-agent. It launches no model: every planner, implementer and reviewer is an Archforge sub-agent the skills start themselves (see [SKILLS](../workflow/SKILLS.md)). The CLI keeps only what is ArchFlow-specific and safer as code than as prose: the scaffold, and resolving configuration and policy.

## Invocation shape

```
archflow-local init [--force]
archflow-local config [--subject <phase-design|phase-impl> [--worktree <path>] [--changed-path <path>]...]
archflow-local --help
```

- **One bundle.** The command is `dist/archflow-local.mjs`, a single file with the shipped `assets/` directory beside it. The installer puts both under `~/.archflow/bundle/` and a launcher named `archflow-local` on the `PATH`. The bundle reads its defaults (config template, constitution rules, rubrics) from that sibling `assets/`.
- **No command reads stdin.** A parent process commonly keeps stdin open, so a command that waited for end-of-file would hang even though it already had everything it needed. Both commands take only flags.
- **Output** is one canonical JSON document on stdout. **A failure exits nonzero**: a result with `"ok": false` exits 1 and writes `<command> failed: <CODE>` to stderr. A bad argument does too, as one `{"ok": false, "error": …}` document with code `CONTRACT_INVALID` and issue `local-command-invalid` that names the problem.
- `--force` belongs to `init` only, and `--subject`, `--worktree` and `--changed-path` to `config` only; the other command rejects them. An unknown flag is rejected.

```mermaid
flowchart LR
    A["archflow-local<br/>main.ts"] -->|init| E["src/init/<br/>scaffold + legacy cleanup"]
    A -->|config| G["src/local/config.ts<br/>read-only, uses src/policy/"]
    E --> F["canonical JSON on stdout<br/>nonzero exit when ok is false"]
    G --> F
```

### Error codes

The registry in `src/contracts/errors.ts` has four codes, each with a fixed next action:

| Code | When |
| --- | --- |
| `CONTRACT_INVALID` | A bad command line, or anything unexpected that escaped a command. The `issues` name the problem. |
| `CONFIG_INVALID` | `.archflow/config.yaml` or the constitution is invalid, the configured routing breaks the reviewer-family rule, a scaffold file diverged, or the installed assets are missing (see [LIMITATIONS](../LIMITATIONS.md)). |
| `REPOSITORY_NOT_FOUND` | `init` was not run inside a git worktree. |
| `IO_ERROR` | A file or git operation failed while `init` ran (`config` reports an unreadable config or constitution as `CONFIG_INVALID`). |

## init: prepare a repository

`init` creates the files `config` reads, and nothing else. It never creates a commit and never edits the project's own `.gitignore`.

It writes, relative to the repository root:

- `.archflow/config.yaml`, copied from the template: the `run.roles` routes every spawned sub-agent uses, the compaction thresholds, `approval_rules`, and `live` (what counts as live, `origin/main` by default).
- `.archflow/constitution/`: shipped rules under `default/`, an explanatory `README.md`, and `custom/` (holding only a README) for the repository's own rules.
- `.archflow/.gitignore`, which ignores `/runtime/`, a scratch directory ArchFlow keeps out of commits.

Rules for existing files:

- **Nothing diverged is overwritten.** If a scaffold file exists with different bytes, `init` refuses with `scaffold-diverged`, names the file on stderr, and writes nothing. Keep the repository's version and stop, or re-run with `--force`.
- **`--force`** replaces diverged scaffold files, including `config.yaml`, with the shipped bytes. It always preserves `custom/`.
- **Older flat constitutions** (rules directly in `.archflow/constitution/`) are migrated only under `--force`: files with shipped names are replaced by the current defaults, and any other numbered rule moves into `custom/`. The whole resulting rule set is validated first, and a conflict stops everything before any write. Plain `init` refuses a flat layout instead of guessing.
- Installing a newer bundle never changes a repository's policy by itself; refreshing defaults is an explicit `init --force`.

Before scaffolding, `init` removes the MCP registrations that earlier versions wrote, so a repository that used them does not keep pointing at a server that no longer exists. This is ownership-guarded: it touches only the `archflow` entry in `.mcp.json` whose command is exactly the old `archflow-mcp` launcher, and the marker-delimited block in `.codex/config.toml` that earlier inits appended. It deletes a file only when the ArchFlow entry was all that was in it. Anything it cannot prove is ArchFlow's (a different command, unparseable JSON, markers that do not pair up, a symlinked file or directory) is left alone and reported. It runs first so that a refused scaffold does not also leave the stale registrations behind.

The result reports `assets` (what was `created`, `unchanged`, `overwritten`, `preserved_custom`, and any constitution migration), the `legacy_registrations` removed or left alone, and `diagnostics`: the Node version, any generated ArchFlow file hidden by an ancestor Git ignore rule, and recovery guidance. Init does not probe the model CLIs: Archforge launches every sub-agent, so whether `claude`, `codex` or `agy` is installed and logged in shows up when a route is first spawned. `init` is safe to repeat; re-running it is the recovery path after an interrupted run.

## config: what a spawn reads

`config` is a read-only report for the skills that spawn sub-agents, which must not parse YAML or guess defaults themselves. Its shipped caller is `skills/archflow-run-forge/scripts/prepare-spawn.mjs`, which turns the answer into Archforge spawns and approval checks for `/archflow-run-forge` and `/archflow-counter-review`. It writes nothing and never reads stdin. It runs in the repository containing the working directory (falling back to the directory itself only when Git confirms it is not a repository; any other Git discovery error, such as an unsafe-ownership refusal, fails closed), and returns one result whose `value` carries:

- **`run`**: the effective routing, the 19 `roles` (each a `cli`, `model`, `effort` and optional `escalate` list, except the two panel roles `solution-research` and `alternative-design`, each a list of such routes with a different `cli` per seat) plus `compaction` thresholds. `run_source` says where it came from. `template-default`: the repository has no config, or has one without `run:`. `repo`: the repository's `run:` merged over the shipped one, so a repository overrides any subset of roles and inherits the rest. `compaction.models` entries merge by model id, while a repository `compaction.default` replaces the default. `config_source` says whether `.archflow/config.yaml` was read (`repo`) or absent (`template-default`). The repository's `approval_rules` and constitution are always its own, never replaced by the template's.
- **Reviewer-family policy**: after merging, `config` checks that every step of `reviewer-1` (its route and each `escalate` entry) uses a different `cli` than `implementer`, and every step of `reviewer-2` uses the same `cli` as `implementer`. Each `implementer.escalate` step in another family is checked the way `prepare-spawn.mjs` resolves reviewers at that same escalation index: reviewer-1 and reviewer-2 each need their own step there (or the other role's step) in a fitting family, so a full task that would be refused after the work is refused up front (the usual fix is a `reviewer-1.escalate` step in the writer's family and a `reviewer-2.escalate` step in the base family). The base `plan-review` route must use a different `cli` than the `first-plan` and `milestone-detail` planners and their escalate steps (`prepare-spawn.mjs` stays the authority for the writer that actually ran). Changing only `implementer.cli` therefore fails (the shipped `reviewer-1` and `reviewer-2` no longer fit) until the reviewers are changed too. The failure is `CONFIG_INVALID` with an issue naming the offending role, `implementer.cli` and the required relationship.
- **`live`**: what counts as live, so planners and reviewers keep compatibility only where someone already depends on the code. `ref` is a git ref (`origin/main` in the template): code reachable from it is live, in the shape it has there. `prototype_paths` are path globs that are on the ref but still prototype. Anything else (a feature branch, commits not yet pushed, a run's own work) is in flight and is changed in place, with no cutover or migration. The repository's `live` section replaces the template's whole; `source` says which one applies. `config` runs no git for this: the skills and reviewers check the ref themselves (see [SKILLS](../workflow/SKILLS.md)). A `ref` with whitespace or a leading `-`, which a git command could read as an option, fails with `CONFIG_INVALID`.
- **`constitution`**: the active rules' absolute file paths (`files`, sorted, plus `active_rules` with id, version, path and `review_trigger`). A `custom/` rule replaces a `default/` rule with the same id, and deprecated rules are left out. `source` is `repo` when `.archflow/constitution/` exists, otherwise `template-default` (the bundle's copy). Invalid rules, or a flat and split layout mixed together, fail with `CONFIG_INVALID`.
- **`rubrics`**: absolute paths of the bundled implementation and plan rubrics, which spawned reviewers read.
- **`approval_triggers`**: `null` unless `--subject phase-design|phase-impl` is given. With a subject, `config` evaluates `approval_rules` (`src/policy/approval-rules.ts`): a matching `subjects` entry waits for a human even when no path changed, and `content` globs are matched against the changed paths. Those are the paths `git` reports in `--worktree` (changed against `HEAD` plus untracked files, collected from the repository's top level even when the path names a subdirectory, with both the old and new path of a rename, leaving out `.archflow/runs/` for `phase-impl` and run `reviews/` for `phase-design`) together with every `--changed-path`. The result gives `wait`, `match`, a plain-language `summary` and the `evaluated_paths`. `match` names one rule kind, the subject when a subject rule applies, so the result also reports each kind on its own: `subject_match` says whether a `subjects` entry names this subject, and `content_matches` lists the evaluated paths the `content` globs cover even when the subject matched too. `--worktree` and `--changed-path` need `--subject`.

An existing config or constitution that is invalid is an error (`CONFIG_INVALID`, with the reason on stderr and in `issues`), never a silent fallback to the shipped defaults. A config written by an older template is refused the same way, naming what to do: the retired top-level review routing (`roles`, `producers`, `overrides`), the task workflow's `implementation`, `repositories` and `max_attempts`, and a `run:` map of `designer`/`implementer` routes each fail with a message to re-run `archflow-local init --force`, which replaces `.archflow/config.yaml` with the current template. Approval `subjects` are `phase-design` and `phase-impl` only.

### Choosing a context limit

The template sets `max_tokens` to 300,000 and `max_percent` to 60 for both `run.compaction.default` and each listed model. The run checks the token count first. It consults the percentage only when the token count or cap is missing. For a smaller window, set a lower token cap in that model's entry or specify only `max_percent`. A model entry replaces the whole default, so changing `default` alone affects only models without an entry. Existing repository settings keep their values.

## Where the pieces are built and shipped

`npm run release:stage` builds the bundle and its assets into a staging directory, `release:check` verifies it, and `release:write` writes the tracked `dist/` payload that the installer copies. `check:release` runs the check, a smoke run of the built bundle, the integrity mutation tests and a reproducibility build together. Installing is a separate, explicit step (`install.sh`) and is never part of the build.
