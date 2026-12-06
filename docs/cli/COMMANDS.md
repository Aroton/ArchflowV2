# cli/COMMANDS

**Explored:** 2026-12-05 · **Commit:** `ab5ff1d` · **Covers:** `src/local/`, `src/init/`, `src/contracts/simple-review.ts`, `src/contracts/dispatch-failure.ts`, `src/review/simple-review.ts`, `src/review/simple-context.ts`, `assets/config.template.yaml`, `skills/archflow-run-forge/scripts/prepare-spawn.mjs`

`archflow-local` is ArchFlow's standalone CLI. It has three commands: `review`, which asks other AI models to review a plan or a change; `init`, which prepares a repository for `review`; and `config`, a read-only report of the configuration an orchestrated run needs. See [SKILLS](../workflow/SKILLS.md).

This page is also the contract for callers of `review`: the payload to send, the result to expect, and how to treat it. How the review itself works is in [COUNTER-REVIEW](../review/COUNTER-REVIEW.md); how reviewer processes are launched is in [DISPATCH](../mcp/DISPATCH.md).

## Invocation shape

```
archflow-local review --producer <claude|codex|antigravity> [--input <json-file>]
archflow-local init [--force]
archflow-local config [--subject <phase-design|phase-impl> [--worktree <path>] [--changed-path <path>]...]
archflow-local --help
```

- **One bundle.** The command is `dist/archflow-local.mjs`, a single file with the shipped `assets/` directory beside it. The installer puts both under `~/.archflow/bundle/` and a launcher named `archflow-local` on the `PATH`. The bundle reads its defaults (config template, constitution rules, rubrics, review recipes) from that sibling `assets/`.
- **Payload commands** (`review`) read JSON from `--input <file>`, or from stdin when `--input` is omitted. If stdin is a terminal and no file was given, the command fails at once instead of waiting.
- **Input-free commands** (`init`, `config`) never read stdin and reject `--input`. A parent process commonly keeps stdin open, so a command that waited for end-of-file would hang even though it already had everything it needed. The command table in `src/local/commands.ts` marks which commands take a payload, and both the argument check and `--help` are generated from it, so help cannot drift from behavior.
- **Output** is one canonical JSON document on stdout. **A failure exits nonzero**: a result with `"ok": false` exits 1 and writes the error code to stderr. A bad argument or an unreadable payload does too, as one `{"ok": false, "error": …}` document with code `CONTRACT_INVALID` and issue `local-command-invalid` that names the problem.
- `--force` belongs to `init` only, `--producer` to `review` only, and `--subject`, `--worktree` and `--changed-path` to `config` only; the other commands reject them.

```mermaid
flowchart LR
    A["archflow-local<br/>main.ts"] -->|review| B["payload from --input or stdin"]
    A -->|init| C["no payload, no stdin"]
    A -->|config| G["no payload, no stdin<br/>config.ts, read-only"]
    B --> D["review: src/review/<br/>simple-review.ts"]
    C --> E["init: src/init/"]
    D --> F["canonical JSON on stdout<br/>nonzero exit when ok is false"]
    E --> F
    G --> F
```

## review: one counter-review of the current work

`review` asks reviewers from a different model family than the asking client to read a plan or a change, and returns their reports. It runs in the caller's working directory, so a Git worktree reviews its own files; that is how an orchestrating session gets cross-model review of a sub-agent's worktree. It keeps no state between calls: nothing is written into the repository except a diagnostics log under `.archflow/runtime/` when a reviewer fails unexpectedly, nothing resumes, and a second call is a fresh review.

`--producer` names the client session that is asking. It is required because the configured reviewer routes depend on it (the shipped template sends a Claude session to GPT reviewers and a Codex session to Claude reviewers, for example).

### The payload

| Field | Required | Meaning |
| --- | --- | --- |
| `schema_version` | yes | The string `"1"`. |
| `stage` | yes | `"plan"` reviews a proposed approach before work starts; `"implementation"` reviews the finished change. |
| `ask` | yes | What the person actually asked for, in their terms. Reviewers judge the work against it. |
| `plan` | yes | The plan, or for an implementation review the plan that was followed. Nonblank text. |
| `base_commit` | yes | The full 40-character `HEAD` commit recorded before the work began. `HEAD` must still equal it when the review runs. |
| `paths` | yes | Repository-relative files the work adds, changes or deletes, including planned additions and deletions. Unique entries, files only (no directories), nothing under `.git` or `.archflow/tasks` (a path there is rejected as `INPUT_INVALID`). This declares the scope of the review; files that are changed but not listed still appear as context. Approval rules (see `human_review_reasons`) see only the declared `paths`, so declare every output that needs those checks. |
| `verification` | for `implementation` | What was run and what it showed, including checks that were unavailable or not applicable. Optional for a plan, where reviewers assess the proposed verification strategy instead. |
| `review_routes` | no | Per-call reviewer routes: `counter-reviewer` and/or `adjudicator`, each `{model, effort, provider?}`. A route given here beats configuration for that role on this call only. |
| `roles` | no | Which reviewers to dispatch: a non-empty, unique subset of `counter-reviewer` and `adjudicator`. Omit it to run all applicable roles (`counter-reviewer` — owning the full stage rubric, including `test-strategy` for plans, `verification-evidence`, `test-correctness`, and `test-hygiene` for implementations, and `structure` on both — plus `adjudicator` when active constitution rules exist). Name a subset to run `counter-reviewer` alone (e.g. a per-task or delta review) or retry a failed role. |
| `expected_policy_digest` | no | The `policy_digest` returned by an earlier review. If the repository's config or constitution has changed since, the review stops with `POLICY_CHANGED` before spending any reviewer time. |

Unknown fields are rejected. A rejected payload fails with `INPUT_INVALID` and a message that names every offending field, because callers build this payload by hand.

What gets reviewed is the working tree as it is: every file that differs from `HEAD`, every untracked file that is not ignored, and every declared path, up to 25 MiB. The reviewers also get the same repository at `base_commit` as a baseline to compare against. A symlink is reviewed as a link (its target text), but a path that passes through a symlinked directory is refused.

### The result

```json
{
  "schema_version": "1",
  "ok": true,
  "value": {
    "stage": "implementation",
    "subject_digest": "…", "policy_digest": "…", "config_digest": "…", "constitution_digest": "…",
    "reports": [ … ],
    "constitution": { "status": "complete", "judgments": [ … ] },
    "human_review_reasons": [ … ],
    "failures": [ … ]
  }
}
```

- **`reports`** has one entry per reviewer that finished. Counter-reviewer entries carry `role`, `reviewer_id`, the `route` that ran (adapter, family, model, effort, optional provider), an `outcome` that is exactly `issues_found` (at least one blocking criterion failed) or `no_issues_found` (no blocking criterion failed; `feedback` may still carry non-blocking `[structure]` or `[test-hygiene]` observations), and `feedback`, the reviewer's concise text. A constitution entry carries `report`, a plain summary of its judgments. Claude and Codex reviewers also carry `usage` (tokens, turns, and for Claude duration and estimated cost) when the CLI reported it; a missing number means unknown, not zero.
- **`constitution`** is `not-applicable` when the repository has no active rules, `complete` when the constitution reviewer judged every active rule, `not-requested` when the call's `roles` left the constitution reviewer out, and `failed` when it could not. Each judgment names `rule_id` and `rule_version` and gives `compliance` (`pass`, `fail` or `uncertain`), a `rationale`, whether the rule's human-review `trigger` was `not-matched`, `matched` or `uncertain`, and the `trigger_evidence`.
- **`human_review_reasons`** is a list of plain sentences, each a reason a human should look before the work is accepted. It is empty when none applies. Two things add to it: a project `approval_rules` match in `.archflow/config.yaml` (a whole stage, or declared `paths` matching a glob such as `**/*.sql`; a changed file that is not declared never triggers a content rule, so a caller declares every output that needs the check), and a constitution rule whose `review_trigger` came back `matched` or `uncertain`.
- **`failures`** lists reviewers that did not produce a usable report: `role`, `reviewer_id`, `route`, a `code` and a safe `message`.
- The four digests identify the bytes the review covered (`subject_digest`) and the policy it ran under (`config_digest` for `.archflow/config.yaml`, `constitution_digest` for the rules, `policy_digest` for both together). They are for detecting drift, not for a human to read.

`ok` is `true` only when every required reviewer reported and, if there are active rules, the constitution reviewer completed. Otherwise `ok` is `false` and `error` is set. A failed result can still carry `value` with the reports that did arrive, so a caller can read them, but they are not complete coverage.

### Error codes

| Code | When |
| --- | --- |
| `INPUT_INVALID` | The payload failed validation, a path passes through a symlinked directory, or a path names something that is not a file or symlink (a directory, for example). |
| `BASELINE_CHANGED` | `HEAD` no longer equals `base_commit`. |
| `POLICY_CHANGED` | `expected_policy_digest` does not match the current config and constitution. |
| `INPUT_TOO_LARGE` | The changed files exceed 25 MiB. |
| `CONFIG_INVALID` | `.archflow/config.yaml`, the constitution, a configured route, or the shipped rubric is invalid, or a role has no route. |
| `CONFIG_MODEL_UNSUPPORTED` | A configured or per-call route names a model whose family ArchFlow cannot tell. |
| `SUBJECT_CHANGED` | The files, the branch, or the policy changed while reviewers were running, so the reports do not describe the current work. |
| `REVIEW_INCOMPLETE` | One or more reviewers failed (see `failures`); the available reports do not give complete coverage. |
| `CANCELLED` | The process received an interrupt. Reviewer processes are stopped and their scratch files removed. |
| `REVIEW_FAILED` | Anything unexpected while preparing or validating the review. The result carries only a generic message. |
| `CLI_MISSING`, `AUTH_UNAVAILABLE`, `CLI_VERSION_UNSUPPORTED`, `RATE_LIMITED`, `TIMEOUT`, `UNSUPPORTED_MODEL`, `CONFIG_MODEL_UNSUPPORTED`, `PROCESS_FAILED`, `MODEL_OUTPUT_INVALID`, `REPOSITORY_VIEW_UNAVAILABLE` | A reviewer could not be run or returned unusable output. These usually appear as the `code` of an entry in `failures`, with a fixed safe message (see [DISPATCH](../mcp/DISPATCH.md#how-failures-are-classified)), and the call itself reports `REVIEW_INCOMPLETE`. A route rejected before any reviewer starts (`CONFIG_INVALID`, `CONFIG_MODEL_UNSUPPORTED`) is instead the call's own error code. |

A `failures` entry whose process failed in a way ArchFlow could not classify has the code `DISPATCH_FAILED`; its cause is recorded in `.archflow/runtime/diagnostics/internal-errors.log` and on stderr, not in the result.

### How to treat the result

A successful result means the review coverage was completed. It does not mean the work is accepted, correct, or approved by a human; reviewers give independent opinions and can be wrong in either direction.

- **Read every report** (including `feedback` on `no_issues_found`, which may carry non-blocking `[structure]` or `[test-hygiene]` advice). Fix the findings you agree are real and say why you set the others aside. Run the checks that bear on what you changed.
- **Honor `human_review_reasons`.** Take each one to the person in plain language before treating the work as accepted. A review that found nothing wrong can still require a human.
- **Do not loop on reviewers.** The call does not re-review your fixes; ask for another review only when the change was significant, and tell the person when fixes were not independently re-reviewed.
- **When `ok` is `false`,** read any partial reports, repair what `failures` names (a missing CLI, a login that expired, a rate limit), and call again. There is no job to resume and no cache of the reviewers that did finish; a repeat call runs all of them again unless it names only the failed ones in `roles`. Transient failures (rate limits, timeouts, dropped connections) are already retried twice inside the call.
- **Carry `policy_digest` forward.** Pass the plan review's value as `expected_policy_digest` on the implementation review, so a change to the config or the constitution in between is noticed.

`archflow-local review` has no shipped script caller: `/archflow-counter-review` is its standalone skill, and the orchestrated `/archflow-run-forge` does not call it. A run spawns every review (task reviewers, the delta review of a fix, the whole-milestone review and the constitution adjudication) as an Archforge sub-agent routed by `run.roles`, so the dispatch envelope, snapshots and structured reports described here belong to the standalone command.

### Reviewer routing and configuration

`review` reads `.archflow/config.yaml` from the working tree on every call, so an edit applies to the next review. If the file does not exist it falls back to the shipped template instead of failing. The constitution works the same way. A file that exists but is invalid is an error, never a silent fallback.

Routes name a model, an effort and optionally a cc-switch `provider`. For each role the first match wins: the call's `review_routes`, then `producers.<producer>`, then `overrides.phase-design` (plan reviews) or `overrides.phase-impl` (implementation reviews), then the top-level `roles`. A `counter-reviewers` list runs several counter-reviewers at once. The shipped template routes each producer to the other family. The standalone review ignores `run` (it belongs to `config`, below). Older configs may carry keys this version ignores (`implementation`, `repositories`, `max_attempts`, `roles.producer`, `roles.effort-reviewer`, `roles.test-reviewer`, and overrides for `explore`, `prd` and `design`, and approval subjects `prd` and `design`); they parse without error and have no effect.

## init: prepare a repository

`init` creates the files `review` reads, and nothing else. It never creates a commit and never edits the project's own `.gitignore`.

It writes, relative to the repository root:

- `.archflow/config.yaml`, copied from the template: reviewer routing and `approval_rules`.
- `.archflow/constitution/`: shipped rules under `default/`, an explanatory `README.md`, and `custom/` (holding only a README) for the repository's own rules.
- `.archflow/.gitignore`, which ignores `/runtime/`, the scratch directory reviews may write diagnostics into.

Rules for existing files:

- **Nothing diverged is overwritten.** If a scaffold file exists with different bytes, `init` refuses with `scaffold-diverged`, names the file on stderr, and writes nothing. Keep the repository's version and stop, or re-run with `--force`.
- **`--force`** replaces diverged scaffold files, including `config.yaml`, with the shipped bytes. It always preserves `custom/`.
- **Older flat constitutions** (rules directly in `.archflow/constitution/`) are migrated only under `--force`: files with shipped names are replaced by the current defaults, and any other numbered rule moves into `custom/`. The whole resulting rule set is validated first, and a conflict stops everything before any write. Plain `init` refuses a flat layout instead of guessing.
- Installing a newer bundle never changes a repository's policy by itself; refreshing defaults is an explicit `init --force`.

Before scaffolding, `init` removes the MCP registrations that earlier versions wrote, so a repository that used them does not keep pointing at a server that no longer exists. This is ownership-guarded: it touches only the `archflow` entry in `.mcp.json` whose command is exactly the old `archflow-mcp` launcher, and the marker-delimited block in `.codex/config.toml` that earlier inits appended. It deletes a file only when the ArchFlow entry was all that was in it. Anything it cannot prove is ArchFlow's (a different command, unparseable JSON, markers that do not pair up, a symlinked file or directory) is left alone and reported. It runs first so that a refused scaffold does not also leave the stale registrations behind.

The result reports `assets` (what was `created`, `unchanged`, `overwritten`, `preserved_custom`, and any constitution migration), the `legacy_registrations` removed or left alone, and `diagnostics`: the Node version, a preflight of the Claude and Codex CLIs (version, whether logged in, whether a managed policy file is present), and any generated ArchFlow file hidden by an ancestor Git ignore rule. The diagnostics exist so a person finds out at setup, not at the first review, that a reviewer CLI is missing or logged out. `init` is safe to repeat; re-running it is the recovery path after an interrupted run.

## config: what an orchestrated run reads

`config` is a read-only report for the orchestrating skill, which must not parse YAML or guess defaults itself. Its shipped caller is `skills/archflow-run-forge/scripts/prepare-spawn.mjs`, which turns the answer into Archforge spawns and approval checks. It writes nothing, never reads stdin, and rejects `--input`, `--force` and `--producer`. It runs in the repository containing the working directory (falling back to the directory itself only when Git confirms it is not a repository; any other Git discovery error, such as an unsafe-ownership refusal, fails closed), and returns one result whose `value` carries:

- **`run`**: the effective orchestrated-run routing, the 16 `roles` (each a `cli`, `model`, `effort` and optional `escalate` list) plus `compaction` thresholds. `run_source` says where it came from. `template-default`: the repository has no config, or has one without `run:`. `legacy-fallback`: the config carries the older `run:` shape (`designer`/`implementer`), which is ignored in favor of the shipped routing. `repo`: the repository's forge `run:` merged over the shipped one, so a repository overrides any subset of roles and inherits the rest. `compaction.models` entries merge by model id, while a repository `compaction.default` replaces the default. `config_source` says whether `.archflow/config.yaml` was read (`repo`) or absent (`template-default`). The repository's `approval_rules`, constitution and standalone routes are always preserved, never replaced by the template's.
- **Reviewer-family policy**: after merging, `config` checks that every step of `reviewer-1` (its route and each `escalate` entry) uses a different `cli` than `implementer`, and every step of `reviewer-2` uses the same `cli` as `implementer`. Each `implementer.escalate` step in another family is checked the way `prepare-spawn.mjs` resolves reviewers at that same escalation index: reviewer-1 and reviewer-2 each need their own step there (or the other role's step) in a fitting family, so a full task that would be refused after the work is refused up front (the usual fix is a `reviewer-1.escalate` step in the writer's family and a `reviewer-2.escalate` step in the base family). The base `plan-review` route must use a different `cli` than the `first-plan` and `milestone-detail` planners and their escalate steps (`prepare-spawn.mjs` stays the authority for the writer that actually ran). Changing only `implementer.cli` therefore fails (the shipped `reviewer-1` and `reviewer-2` no longer fit) until the reviewers are changed too. The failure is `CONFIG_INVALID` with an issue naming the offending role, `implementer.cli` and the required relationship. Standalone `review` does not apply this check.
- **`constitution`**: the active rules' absolute file paths (`files`, sorted, plus `active_rules` with id, version, path and `review_trigger`). A `custom/` rule replaces a `default/` rule with the same id, and deprecated rules are left out. `source` is `repo` when `.archflow/constitution/` exists, otherwise `template-default` (the bundle's copy). Invalid rules, or a flat and split layout mixed together, fail with `CONFIG_INVALID`.
- **`rubrics`**: absolute paths of the bundled implementation and plan rubrics.
- **`approval_triggers`**: `null` unless `--subject phase-design|phase-impl` is given. With a subject, `config` runs the same `approval_rules` evaluator `review` uses: a matching `subjects` entry waits for a human even when no path changed, and `content` globs are matched against the changed paths. Those are the paths `git` reports in `--worktree` (changed against `HEAD` plus untracked files, collected from the repository's top level even when the path names a subdirectory, with both the old and new path of a rename, leaving out `.archflow/runs/` for `phase-impl` and run `reviews/` for `phase-design`) together with every `--changed-path`. The result gives `wait`, `match`, a plain-language `summary` and the `evaluated_paths`. `match` names one rule kind, the subject when a subject rule applies, so the result also reports each kind on its own: `subject_match` says whether a `subjects` entry names this subject, and `content_matches` lists the evaluated paths the `content` globs cover even when the subject matched too. The standalone `review` reports only the single `match` in its human-review reason. `--worktree` and `--changed-path` need `--subject`.

An existing config or constitution that is invalid is an error (`CONFIG_INVALID`, with the reason on stderr and in `issues`), never a silent fallback to the shipped defaults.

## Where the pieces are built and shipped

`npm run release:stage` builds the bundle and its assets into a staging directory, `release:check` verifies it, and `release:write` writes the tracked `dist/` payload that the installer copies. `check:release` runs the check, a smoke run of the built bundle, the integrity mutation tests and a reproducibility build together. Installing is a separate, explicit step (`install.sh`) and is never part of the build.
