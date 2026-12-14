---
name: archflow-counter-review
description: Run a standalone cross-model counter-review of the current working tree or a plan by spawning fresh reviewer sub-agents through Archforge, optionally targeting a specific model or shorthand such as sol-6.2, astra-6.3, opus, fable, sonnet, hydrogen, or neon. Works without an orchestrated run configured.
---

# Counter-Review

Have fresh reviewers from another model family review the current working tree, or a proposed plan, and report what they find. The reviewers are Archforge sub-agents spawned with `spawn_agent`; this works in any git repository or worktree with no `/archflow-run-forge` run configured, and leaves `.archflow/config.yaml` untouched.

This skill runs in a chat the Archforge daemon started, which provides the `archforge_subagents` tools (`spawn_agent` and `stop_agent`; the host may show them under an MCP prefix). When `spawn_agent` is not available, say that the counter-review needs an Archforge chat, that nothing was reviewed, and stop.

## Arguments

The user may pass any combination of:

- **No arguments:** one reviewer from another model family than this session's, plus the constitution adjudicator when the repository has active constitution rules.
- **A target model or shorthand** (e.g. `sol-6.2`, `opus`, `neon`, or a full model ID such as `gpt-6.2-sol`, `claude-opus-5-5`, `gemini-4-neon`): that model reviews instead of the configured reviewer, for this call only.
- **`full`** (or "both families"): add a second reviewer from this session's own family.
- **An optional effort** (`low`, `medium`, `high`, `xhigh`, `max`), **stage** (`plan` or `implementation`), **`constitution`** to force or `no constitution` to skip the adjudicator, or **focus notes** describing what to pay attention to.

### Model shorthand resolution

| Shorthand | `provider` | `model` |
| --- | --- | --- |
| `opus`, `opus-5.5`, `opus 5.5` | `claude` | `claude-opus-5-5` |
| `fable`, `fable-5.2`, `fable 5.2` | `claude` | `claude-fable-5-2` |
| `sonnet`, `sonnet-5.5`, `sonnet 5.5` | `claude` | `claude-sonnet-5-5` |
| `sol`, `sol-6.2`, `sol 6.2` | `codex` | `gpt-6.2-sol` |
| `astra`, `astra-6.3`, `astra 6.3` | `codex` | `gpt-6.3-astra` |
| `astra-6.2`, `astra 6.2` | `codex` | `gpt-6.2-astra` |
| `hydrogen`, `gemini` | `antigravity` | `gemini-4-hydrogen` |
| `neon` | `antigravity` | `gemini-4-neon` |

A full model ID goes to the CLI its prefix names: `claude-*` to `claude`, `gpt-*` to `codex`, `gemini-*` to `antigravity`. If the user passes an alias you cannot place, ask for the exact model ID rather than guessing. A named model replaces only the reviewer route; it keeps that reviewer's rubric and files. An effort the user names replaces the resolved effort the same way; without one, keep the resolved effort. When it is from this session's own family, say so in the report: the review is then not cross-family.

## Preparing the review

1. **Pick the stage.** Default to `implementation` when the working tree has uncommitted or untracked changes, and to `plan` when the user asks to review a plan, or the tree is clean and a plan exists in the conversation. For an implementation review with a clean tree, tell the human there is nothing uncommitted to review and ask whether they want a `plan` review instead.
2. **Gather the subject.** For `implementation`: every changed path against `HEAD`, with both sides of a rename, and every non-ignored untracked file (`git diff HEAD --name-only --no-renames` and `git ls-files --others --exclude-standard`), leaving out nested repository directories. For `plan`: the plan text, and the paths it intends to add, change or delete.
3. **Write the review brief** to a scratch directory **outside** the repository (`mktemp -d`); a file inside the working tree becomes part of what is reviewed. The brief holds: what the human asked for, with any focus notes; a short summary of the plan or approach followed; for `implementation`, the verification actually run with its results, or plainly what has not been run (never invent results); the subject paths; and what is live, since reviewers owe compatibility only to that. Take the `live` ref and `prototype_paths` from `archflow-local config` and check that the ref resolves (`git rev-parse --verify --quiet '<ref>^{commit}'`). When it does, list which subject paths exist on it (`git cat-file -e <ref>:<path>`; `git diff <ref> -- <path>` shows what is new since); when it does not, write that the live boundary is unknown and every surface that exists at `HEAD` counts as live, and say so in the report. Add anything the human has said is live outside git. For a plan review, the plan text goes in the brief too. Remove the directory when the review is done.
4. **Resolve each reviewer's route** from the repository root with ArchFlow's resolver, which lives in the `archflow-run-forge` skill installed beside this one: `node <skills dir>/archflow-run-forge/scripts/prepare-spawn.mjs resolve ...`, where `<skills dir>` is the parent of this skill's directory. Routes come from `run.roles` in `.archflow/config.yaml`, with ArchFlow's shipped defaults for any role the repository does not set. Pass `--writer-cli <claude|codex|antigravity>` as this session's CLI and `--extra-file <brief path>` (absolute) on each call:
   - **Reviewer 1**, always: `--role reviewer-1 --stage <stage>`. It resolves to another CLI family than this session's, with the stage's rubric in `files`. Add `--subject phase-impl` (or `phase-design` for a plan) and `--changed-path` for each subject path in the brief, so the answer carries the repository's approval-rule verdict on exactly the paths under review.
   - **Reviewer 2**, on `full`: `--role reviewer-2 --stage <stage>`, from this session's family. When no configured route fits (the shipped routes have no Antigravity reviewer, for example), the resolve refuses: say so, and offer a same-family model the human can name instead.
   - **Adjudicator**, when `archflow-local config` reports active constitution rules (`constitution.active_rules`) and the user did not skip it: `--role adjudicator`. Its `files` hold every active rule, and `active_rules` lists the ids and versions it must account for.

   When a resolve fails, its message says why. Correct a mistake in your own call; take a configuration or installation problem to the human with that reason. If `archflow-local` itself is missing, tell the human to reinstall ArchFlow with `./install.sh`, and never run it yourself.
5. **Do not modify repository files** while the reviewers run.

## Running the reviewers

Spawn every reviewer in parallel with `spawn_agent`: the resolved `provider`, `model`, `effort` and `files` (or the named model's `provider` and `model`), no `persona` and no `cwd`, so each works read-only in the chat's workspace. Give every prompt the absolute path of the checkout under review, and have the reviewer read the subject there (`git -C <checkout>`): when the review covers a linked worktree, the chat's workspace is a different checkout. Pass any `overflow_files` the resolve returned in the prompt. A reviewer sees none of this conversation, so its prompt says the whole job:

- what it reviews: the brief's path, the checkout's absolute path, the stage, and for `implementation` that the change is that checkout's working tree against its `HEAD` (`git -C <checkout> diff HEAD` plus the untracked files the brief lists);
- what it judges against: the human's ask from the brief and the rubric in its files. The adjudicator instead judges the subject against each active constitution rule, one by one, and lists every rule id and version it judged with its pass or fail;
- what it returns, and that it writes no files: a verdict line (`PASS`, or `FAIL` with the count of critical and major findings), then one findings table in the [review contract's format](../archflow-run-forge/shared/REVIEW.md#findings-format), with `counter` as the source for Reviewer 1, `self` or `structure` for Reviewer 2, and `constitution` or `human-review` for the adjudicator, and a short `NOTES` line for anything that needs no decision.

Each report arrives automatically as a message. Keep working on any independent review preparation. When only reviewer reports remain, end the turn and let Archforge wake the chat as they arrive. A reviewer that fails or cannot be spawned is a failed review, and its route is reported with why. Check the adjudicator's list against `active_rules`: a rule it did not judge leaves the constitution review incomplete, so report which rules are missing (and spawn a fresh adjudicator for them when the human wants that) rather than a pass, keeping the findings it did return. Never review the work yourself in its place.

## Reporting the result

Translate the result into a concise, conversational summary for the human. Keep raw JSON, digests, internal paths and protocol codes out of it unless asked for diagnostics.

- State which reviewers ran, on which CLI and model, and their verdicts.
- List every concrete finding clearly (location, issue, and why it matters), with your honest assessment of which ones are real bugs to fix and which you would push back on, and why. Surface `structure` and test-hygiene observations separately from blocking defects.
- **Honor every human-review reason:** each approval-rule match from Reviewer 1's resolve (`approval_triggers` with `wait: true`) and each `human-review` row from the adjudicator, presented plainly so the human can decide before accepting the work.
- If a reviewer failed, report the findings that did arrive and why the missing one failed.
- Invoking this skill authorizes running the review only: do not edit repository files or commit unless the human asks you to apply the fixes. Offer to fix the valid findings and let them choose.
