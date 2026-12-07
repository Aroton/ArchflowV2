# TESTING

**Explored:** 2026-12-07 · **Commit:** `22d74c7` · **Covers:** `vitest.config.ts`, `package.json`, `tsconfig.json`, `test/`, `scripts/`

How the tests are organized, what each layer is for, and which command to run. The everyday gate is deliberately fast: it asks whether an edit broke the typed code, the focused behavior, or a public shape. It does not reproduce a release, and no test calls a model: `archflow-local` launches none, and the sub-agents the skills spawn through Archforge are exercised only by running a skill.

## Vitest projects

`vitest.config.ts` declares three non-overlapping projects, all in the Node environment. Worker counts are bounded to `availableParallelism() - 2` so the machine stays responsive during a run.

| Project | Directory | What belongs there | In `npm run check`? |
|---|---|---|---|
| `fast` | `test/unit/`, `test/contracts/` | In-process module behavior, and public shape and documentation checks | Yes |
| `extended` | `test/extended/` | Exhaustive schema compilation over the whole published schema set | No (`check:deep`) |
| `integration` | `test/integration/` | Real temporary git repositories, child processes, the CLI over stdout, a built temporary bundle, the install script, the run skill's scripts | No (`check:deep`) |

`tsc --noEmit` also compiles every `test/**/*.ts` file, so a test cannot silently stop compiling.

## npm scripts

| Script | Runs |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `vitest run --project fast` |
| `npm run test:unit` / `test:contracts` | `fast`, narrowed to `test/unit` or `test/contracts` |
| `npm run test:extended` | the `extended` project |
| `npm run test:integration` | the `integration` project |
| `npm run check` | `typecheck`, then `test`, then `check:notices` |
| `npm run check:deep` | `check`, then concurrently `check:schemas`, `test:notices-policy`, `test:extended`, `check:release`; then `test:integration` |
| `npm run generate:schemas` / `check:schemas` | regenerate, or byte-compare, the JSON Schemas under `src/contracts/schemas/v1/` |
| `npm run check:notices` / `test:notices-policy` | `THIRD_PARTY_NOTICES.md` against `package-lock.json`; the checker's own policy tests |
| `npm run release:stage` / `check` / `reproduce` / `write` / `smoke` / `mutations` | build, validate, rebuild-and-compare, promote, smoke-run and hostile-mutate a release payload (`scripts/`) |
| `npm run check:release` | `release:check`, `release:smoke`, `release:mutations` and `release:reproduce` concurrently, against `dist/` |

Narrow a run by passing a path after `--`: `npm test -- test/unit/plain-json.test.ts`, `npm run test:integration -- test/integration/local-cli-command-surface.test.ts`. That is the preferred debugging loop; a failure in one integration file does not need the rest.

`npm run check:deep` is for changes that cross many boundaries: schemas, process behavior, or release construction. There is deliberately no changed-file detector that guesses when to run it. `check:release` rebuilds and compares the tracked `dist/`, so it reports a difference whenever source changed and `dist/` was not rebuilt.

## What each layer covers

**Unit (`test/unit/`)** pins module behavior with a representative success and failure per boundary: plain-JSON and canonical-JSON rules (`plain-json`, `canonical`), config and constitution parsing (`workflow-config`, `constitution*`), the shipped rubrics' shape (`shipped-rubrics`), approval-rule globs (`approval-rules`), the `config` report (`local-config`: template and legacy fallback, merging a repository's `run:` over the shipped one, the reviewer-family rule, active constitution paths, approval triggers), the run skill's `prepare-spawn.mjs` (`prepare-spawn`: role to spawn, the reviewer-family rule for the actual writer, the 16-file cap, packets, compaction thresholds), init assets, template and diagnostics (`init-*`), git path and worktree identity (`repository-*`), project errors and evidence primitives (`errors`, `evidence`, `path-claims`, `yaml`), and the maintainer tooling (`measure-run`, `subscription-routing` over the model calculator, `release-output-root`).

**Contracts (`test/contracts/`)** pins public shapes: each generated JSON Schema agrees with its zod definition (`foundational-schema-agreement`, `shared-primitives-schema-agreement`, `error-schema-agreement`), canonical hashing matches the release script's (`canonical-parity`), the release manifest contract (`release-contracts`), the skill contract (`skill-contract-canonical`: skills name only shipped local commands and no retired tool, keep exact frontmatter, the forge skill and shared templates spawn every review and adjudication through Archforge and ship no counter-review script, and `CLAUDE.md` and `AGENTS.md` stay byte-identical), `repository-boundary` (`src/contracts` never imports `src/repository`; `package.json` admits only `yaml` and `zod` at runtime on the Node 24 line and keeps expensive projects out of `check`), and `maintained-documentation` (every command is documented, every caps-named page has a stamp whose covered paths exist, and no maintained page describes a removed command or tool).

**Extended (`test/extended/`)** compiles every published schema with Ajv, once, with the compiled validators cached.

**Integration (`test/integration/`)** runs real processes:

- the CLI surface: `local-cli-command-surface` (exactly `init` and `config`, unknown commands and misplaced options refused, `config` reports without writing and fails closed on a reviewer-family violation) and `local-cli-stdin-discipline` (neither command waits for stdin);
- init: `init-orchestration` and `init-legacy-registration-cleanup` (scaffold, divergence refusal, `--force`, removal of old MCP registrations, symlinks left alone);
- the run skill's helper scripts: `prepare-spawn-script` (against the bundled `archflow-local` with stdin left open: a pre-merge check halts once a fixer adds a protected file to a worktree that started clean, a subject rule halts with no changed path, a plan review evaluates the plan checkout with no `cwd`, a reviewer route that breaks the family rule is refused, every spawn of a full task whose implementer escalates to Antigravity resolves under a config `archflow-local config` accepts, and packets and compaction answers come from the run's files and configuration), `archflow-run-cleanup-script` (the run directory and the run's agents go in one commit, another run's agents, a person's own file and a symbolic link are kept, uncommitted run files refuse the removal, a dry run changes nothing, the run's scratch worktrees are removed and other worktrees are left alone), and `archflow-run-forge-wait-script` (a wait returns after one slice with the line to run next and that line reports the command's status, a script rewritten while it waits still finishes cleanly, old finished handles are deleted, a running one and anything that is not a handle are kept);
- `install-script` (argument handling, install to all three clients, pruning only files an earlier install owned, retiring the old orchestration skill file by file while keeping customized files, user files and symbolic links, retiring an unmodified installed forge `counter-review.sh` while keeping and reporting an edited one, rejecting a mutated asset, the `PATH` hint) against a scratch `HOME`;
- the built bundle (`release-bundle-assets`, `release-offline`): a staged payload validates, runs `init` from an install-shaped copy and resolves the rubrics, constitution and config template from its own `assets/`, builds are byte-reproducible in independent roots, unsafe output roots are refused, and a bundle with no assets directory names the places it looked.

## Placement rules

- Deterministic module behavior with a representative success and failure: `unit`.
- Cheap public shape and wire invariants: `contracts`.
- Exhaustive matrices over the whole published schema set: `extended`.
- Anything that spawns `git`, runs a child process, drives the CLI, builds a temporary bundle or runs the installer: `integration`. A one-commit temporary repository is still integration; build it with `test/helpers/temp-repository.ts` rather than an inline scaffold.
- Name tests for the behavior they cover, never the workflow phase that introduced them.
- Install and init tests use a scratch `HOME` and never write to the real `~/.claude`, `~/.agents`, `~/.archflow` or `~/.local/bin`.

There is no coverage percentage gate. Confidence comes from the fast layer plus deeper evidence chosen for the boundary a change touches.
