# COMPLEXITY

**Explored:** 2026-12-07 · **Commit:** `0e9f809` · **Covers:** `src/local/`, `src/policy/`, `src/init/`, `src/contracts/`, `src/repository/`, `assets/`, `scripts/`, `test/helpers/`, `skills/archflow-run-forge/scripts/`

A per-subsystem audit of the code as it now stands: about 2,600 lines of TypeScript in 24 files, plus the release scripts and the run skill's two helper scripts. The standalone review command, its reviewer-process launcher and its review contracts are gone; review is now a spawned Archforge sub-agent, and the CLI keeps only `init` and `config`. Each item says what the complexity buys, so a simplification can be judged against the engineering priorities in `CLAUDE.md`. Line counts are rounded.

## How to read this

- **Load-bearing**: the complexity implements something a reviewer or human relies on. Simplify the implementation, never the guarantee.
- **Duplication**: the same shape exists twice; consolidating it is nearly free.
- **Questionable weight**: cost may exceed prototype-stage value. Candidates for "a documented limitation instead of a subsystem".
- **Residue**: machinery sized for a system that no longer exists (a long-lived server, a reviewer launcher). The cheapest wins.

## Where the weight is

| Area | Lines | Verdict |
|---|---|---|
| `src/contracts/` (all) | 940 | Mixed; schema generation and the error registry are the heavy part |
| `src/init/` | 580 | Load-bearing scaffold; legacy cleanup is temporary by design |
| `src/repository/` | 490 | Questionable: serves only `init` |
| `src/local/` | 400 | Load-bearing: `config` is what every spawn reads |
| `src/policy/` | 180 | Load-bearing |
| `skills/archflow-run-forge/scripts/` | 1,170 | `prepare-spawn.mjs` load-bearing; `wait.sh` sized to measured host contention |
| `scripts/release-support.mjs` and friends | 3,000 | Questionable weight |

## Ranked simplification targets

### 1. Two ways to run git, and a root-bound runner for one lookup

`src/repository/git.ts` and `identity.ts` (about 490 lines: a typed runner, classified failures, a branded `RootBoundGitRunner` that can only be minted by worktree discovery) are used by `init` alone, to find the worktree root and to ask whether scaffold paths are ignored. `config` has its own small `git` wrapper around `execFile` in `src/local/config.ts`. The brand exists to prevent a real past bug (`git ls-files` run from a subdirectory silently returning nothing), which is load-bearing for a runner with many callers and oversized for two. Options: shrink `repository/` to a `rev-parse --show-toplevel` helper, or move `config` onto the shared runner. *Duplication plus questionable weight.*

### 2. Schema generation for documents nobody outside reads

`src/contracts/internal/schema-generation*.ts`, `scripts/generate-schemas.mjs`, the `check:schemas` script and `test/extended/schema-registry-compilation.test.ts` regenerate and byte-check the schemas under `src/contracts/schemas/v1/` (config, constitution rule, path claim, project error; `release-manifest.schema.json` is hand-written). The review payload and result were the schemas outside callers depended on, and they are gone. What remains documents shapes the CLI itself reads or prints. The pipeline (single-pass emission, local pointer rewriting, per-document registered instances in `errors.ts`) is a lot of machinery for that. *Questionable weight; a human decision whether the config schema alone is worth publishing.*

### 3. Error registry sized for many owners

`src/contracts/errors.ts` defines four codes with owners, retryability, strict parameter schemas and a `next_action`. With the reviewer launcher gone the registry is small, but its machinery (per-code parameter parsers, a complete-registry type, schema tables for generation) is still sized for nineteen. The `CONFIG_INVALID` next action says "repair config" even when the real fix is reinstalling (see [LIMITATIONS.md](LIMITATIONS.md)): the registry cannot express two different fixes for one code. The union-flattening scorer in `describeValidationIssues` still keys on discriminator names (`kind`, `outcome`, `decision`, `skill`) from deleted request shapes. *Residue and small defects.*

### 4. Naming debt: workflow words in surviving code

Approval rules name the two stages `phase-design` and `phase-impl`, and `WorkflowSubject` accepts `prd` and `design` that can never match (`src/contracts/config.ts`). The plan rubric is `simple-plan.yaml` with `rubric_id: simple-plan-v1`. The config keys stay because repositories' existing `config.yaml` files and the run skill's scripts use them, but each one makes a reader ask what a "phase" or a "simple" plan is. *Questionable weight at the cost of a compatibility decision; rename only with a config migration story.*

### 5. Retired keys accepted forever

`configV1Schema` accepts and ignores the old top-level review routing (`roles`, `producers`, `overrides`) plus `implementation`, `repositories` and `max_attempts`, and `run` still accepts the older `designer`/`implementer` shape, which `config` reports as `legacy-fallback`. This keeps old repositories working with no migration step. It costs little code, but the list only grows. *Residue; prune once repositories have been refreshed with `init --force`.*

### 6. Release and notice tooling

`scripts/release-support.mjs` (1,100 lines) plus smoke, mutation, reproduce and notice scripts, and the `check:release` composition, exist to prove that the tracked `dist/archflow-local.mjs` is byte-reproducible, hostile-payload resistant, and offline-runnable. The bundle is now two input-free commands, and the repository's own priorities say to avoid release infrastructure until needed. It is still wired into `check:deep`, and a tracked `dist/` is how the installer ships the bundle, so removing it is a product decision rather than a cleanup. *Questionable weight; flag for a human decision.*

### 7. Small frictions

- `.archflow/.gitignore` still ignores `/runtime/`, a directory the retired review wrote diagnostics into; nothing in the CLI writes there now.
- `prepare-spawn.mjs` lives in the run skill but also serves `/archflow-counter-review`, which finds it beside its own install directory. A third caller would argue for moving it to `skill-resources/`.

## What is genuinely load-bearing (don't soften)

- **The reviewer-family check in `config`** (`reviewerFamilyIssues` in `src/local/config.ts`) and its mirror in `prepare-spawn.mjs`: these are the only mechanical guarantees that a task's reviewers come from the families the plan promised, including after an escalation moves the writer.
- **Approval-rule evaluation** (`src/policy/approval-rules.ts`): the verdict that halts a task before it merges, reported both as one `match` and as separate subject and content matches so a human sees everything that applied.
- **Safe reads of policy files** (`safeParents`, `O_NOFOLLOW` opens, the 25 MiB cap in `src/policy/files.ts`): the constitution and config are what every check reads.
- **`assertPlainJson` before inspecting parsed values** (`src/contracts/plain-json.ts`). See [PATTERNS.md](PATTERNS.md).
- **Ownership checks in `init`'s legacy cleanup** (`src/init/legacy-registration-cleanup.ts`): it deletes only an entry it can prove an old init wrote, never follows symlinks, and replaces files through a temporary sibling.
- **`init` refuses before writing** (`src/init/assets.ts`): every destination is inspected before any is written, so a diverged scaffold never leaves a half-applied one.
- **Capturing `config` output through files** (`readConfig` in `prepare-spawn.mjs`): under Codex's sandbox a piped child's output is silently discarded.

## Suggested audit order

1. Residue (targets 3 and 5, and the `/runtime/` ignore): small, safe, mostly deletions.
2. The `repository/` shrink or merge (target 1).
3. A human decision on schema generation and release tooling (targets 2 and 6).
4. Naming (target 4) only with a plan for existing `config.yaml` files.
