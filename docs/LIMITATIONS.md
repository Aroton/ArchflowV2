# LIMITATIONS

**Explored:** 2026-12-07 · **Commit:** `22d74c7` · **Covers:** `src/init/`, `src/local/`, `src/policy/`, `src/contracts/config.ts`, `src/contracts/errors.ts`, `assets/config.template.yaml`, `install.sh`, `skills/archflow-run-forge/`, `skills/archflow-counter-review/`

ArchFlow is a local developer-workflow prototype, not a security sandbox. This page lists what it does *not* guarantee, so a human auditing the system does not have to find out by reading source. Each entry says what is not provided, what mitigates it, and why that trade was accepted.

## What a review does and does not claim

### Review judgment is generative

A review reports what other models found when they read the work. **Not provided:** proof that every real defect was found, that a reported concern is real, or that fixes made afterward are correct. A clean review from two reviewers is not a certification, and a family of models can share a blind spot.

**Existing mitigation:** each review names its reviewers' routes (CLI, model, effort), so a human sees who looked; reviewers come from another family than the writer by default; and the constitution adjudicator, which judges the repository's written rules, is a separate spawn.

**Why accepted:** review is a second opinion for the working agent and its human, who decide what to act on. Nothing in the CLI approves, blocks or advances work.

### Human-review reasons are advice the skill must honor

A matched `approval_rules` entry or a constitution `review_trigger` the adjudicator reports as matched is a reason a human should look. **Not provided:** enforcement. `archflow-local config` answers whether a subject or a set of changed paths must wait, but it cannot stop anyone: the `archflow-run-forge` skill halts before the merge, `/archflow-counter-review` reports the reason to the human, and the human at the STOP decides. A session that skips the question skips the human.

### A review describes the work as it was read

There is no stored review state: a review reads the working tree (or a plan) when its reviewers run, and edits made afterward are not covered. In a run, the approval check records the tree id it checked and the skill merges only that tree; in a standalone counter-review, the session is told not to modify files while reviewers run, and nothing mechanical checks it did not.

## Reviewers are Archforge sub-agents

### Sandboxing is Archforge's and the CLI's, not ArchFlow's

Every planner, implementer and reviewer is started by Archforge `spawn_agent` on `claude`, `codex` or `agy`, with the host CLI's own permissions, credentials and tools. **Not provided by ArchFlow:** any filesystem, network, credential or process containment around them. Where a sub-agent may edit is bounded by the working directory Archforge gives it; that a reviewer stays read-only is an instruction in its prompt and persona, enforced only as far as the CLI's own permission mode does. ArchFlow neither launches these processes nor inspects their environment.

**Why accepted:** the tool runs on a developer's own workstation with their own CLI logins, and the goal is an independent second opinion, not confinement of hostile code. Containment belongs to the host that launches the process.

### File lists are not immediate reading

A spawn's `files` (the rubric, the active constitution rules, a brief) are handed to the sub-agent's CLI, which may preload some and leave others for the model to open with its tools. ArchFlow does not claim a model read every byte. The adjudicator is asked to report which rules it checked, and in a run an adjudication that skipped a rule is re-run for the missing rules; the standalone counter-review only reports the gap.

## Routing

### Routes are configuration, not authorization

Every route comes from `run.roles` in `.archflow/config.yaml`, merged over the shipped template. `config` refuses a routing whose Reviewer 1 shares the implementer's CLI family or whose Reviewer 2 does not, and `prepare-spawn.mjs` refuses a reviewer that breaks that rule for the CLI that actually wrote the work. **Not provided:** any check that a route is strong enough. A repository may route any role to a low effort or a weak model, and a model the user names for `/archflow-counter-review` may come from the session's own family; the skill then says the review was not cross-family. Same-family and low-effort routes are legitimate operator choices (outages, cost, domain fit).

### Family means CLI

"Another model family" is decided by the route's `cli` (`claude`, `codex`, `antigravity`). A CLI that ran a model from another vendor would defeat the rule without any check noticing.

## Configuration and policy

### Config is live, trusted and not migrated

`config` reads `.archflow/config.yaml` and `.archflow/constitution/` from the working tree on every call (falling back to the bundle's template and rules when the repository has none). Anyone with write access can lower an effort, change a route or remove an approval rule, and ArchFlow neither authorizes the edit nor judges whether it weakens policy. In a run, a task that changes those files halts for the human, and the check always reads the parent checkout's policy, never the task's. Configs written by older templates are refused, not migrated: a retired key (the old top-level review routing `roles`, `producers` and `overrides`, or the task workflow's keys) fails with a message to re-run `archflow-local init --force`, which replaces the file with the current template and so drops any routes the repository had customized. Unknown or malformed fields fail as `CONFIG_INVALID` with a message pointing at the file to check, not as a guess.

### Live means what git can see

The `live` ref says what others already depend on, and the skills and reviewers check it with git, so it is only as good as what git shows. A remote-tracking ref such as `origin/main` is as of the last fetch or push from this clone, which is current in the usual case because code reaches the clone by a pull that updates the ref. Anything that went live without passing through the ref is invisible to the check: an install or deployment made from an unpushed checkout, or data written somewhere it cannot be regenerated. A repository whose code is pushed long before it is released can name a release branch or tag as the ref, or list the prototype areas under `prototype_paths`. The planning skill asks the human when the ref does not resolve or something live is out of git's sight, and a counter-review whose ref does not resolve treats every existing surface as live, but neither can ask about what nobody mentions. `config` validates only the ref's form, not that it exists, so that every spawn does not pay for a git call.

### Content approval triggers are path heuristics

A `content` rule matches the changed paths `config` is given (a worktree's changes against `HEAD` plus untracked files, and any `--changed-path`) with case-sensitive whole-path globs: `*` and `?` stay inside one segment and `**` spans whole segments. It does not read bytes, language semantics or embedded SQL. The shipped default flags `**/*.sql`; the database constitution rule asks the adjudicator to catch embedded queries, ORM operations and migrations, which a model can miss or misclassify. Path globs are understandable repository policy; semantic analysis would be a language-specific engine out of proportion for the prototype.

### Path check-to-use window

**Not protected:** `safeParents` (`src/policy/files.ts`) checks each parent directory with `lstat` before a config or constitution file is opened, so a component can change between check and use. Node does not expose a directory-relative open that makes resolve and open one operation. `O_NOFOLLOW` protects the final path component on platforms that provide it, not every intermediate one.

**Why accepted:** the checks reliably reject malformed and pre-existing escapes; the model assumes no other process of the same user rewrites the repository adversarially while `config` reads it.

## Installation and operation

### A missing installed-assets error reports `CONFIG_INVALID`

When the bundle has no `assets/` directory, `init` fails with error code `CONFIG_INVALID`, issue code `installed-assets-missing`, and the registry's next action for that code, `repair-config`; `config` reports it as `config-unreadable`. That is the wrong hint: the config is fine and the fix is to reinstall ArchFlow. The stderr line is right: it names every directory searched and says "Reinstall ArchFlow to restore them." A caller that acts only on the structured next action will be sent to repair a config that is not broken. Fixing this needs a separate error code or next action; until then, read stderr.

### Init does not check the model CLIs

`init` reports the Node version and ignore rules that hide its files, nothing about `claude`, `codex` or `agy`. A missing CLI or an expired login shows up when Archforge first spawns a route on it, and the skill reports that spawn as failed rather than substituting another reviewer.

### Legacy cleanup is exact

`init` removes only an `archflow` server in `.mcp.json` whose command is exactly `archflow-mcp`, and only the marked block in `.codex/config.toml`. A different command, unmatched markers, a symlink, or an unparsable `.mcp.json` that mentions `archflow-mcp` are left alone and listed in the result's `legacy_registrations.left_alone` (on stderr if init then fails); an unparsable `.mcp.json` that never mentions it is ignored silently. Registrations in user-level host configuration are not touched by `init` at all.

### The installer rewrites the Antigravity MCP config

When `install.sh` removes the old Antigravity `archflow` MCP entry from `~/.gemini/config/mcp_config.json`, it rewrites that file with normalized JSON formatting. Other servers and keys are kept, but integers above 2^53 lose precision. The old `init` did the same when it wrote the entry.

## The orchestrated workflow and the counter-review

`archflow-run-forge` is markdown and git, with no server holding its state, so its guarantees are the skill's: plan approval before code, declared STOPs, a cross-family review per task and the approval check before each merge are instructions an orchestrating session follows. The mechanical pieces are the reviewer-family checks in `config` and `prepare-spawn.mjs` and the approval verdict itself. Both skills need a chat the Archforge daemon started, Node 24 (and `bash` for the run's helper scripts), and authenticated CLIs for the routes the configuration uses. A session that deviates from a skill leaves no mechanical trace; in a run, the per-task commits and `.archflow/runs/<name>/` files are the audit trail, and a standalone counter-review leaves only its report in the conversation.
