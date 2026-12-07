# DEPENDENCIES

**Explored:** 2026-12-07 · **Commit:** `22d74c7` · **Covers:** `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `src/init/`, `src/local/config.ts`, `src/policy/`, `scripts/`, `release/legal/`, `notices/`, `THIRD_PARTY_NOTICES.md`, `install.sh`, `skills/archflow-run-forge/scripts/`

What ArchFlow needs in order to run and to be built, what it calls, what it reads, and what it never touches. The shipped program has two direct dependencies; almost everything else here is the machine it runs on.

## Runtime and package baseline

- **Node `^24.15.0`** (`engines` in `package.json`; `install.sh` checks it). The package is private, ES-module only (`"type": "module"`), and ships as a single bundled file.
- **Two direct runtime dependencies**, pinned to exact versions and bundled into `dist/archflow-local.mjs` (the bundle imports only Node built-ins):

| Package | Used for |
|---|---|
| `yaml` 2.9.0 | Parsing `config.yaml` and constitution frontmatter, in strict single-document, no-alias, no-merge-key mode (`src/contracts/yaml.ts`). |
| `zod` 4.4.3 | Every schema: config, constitution rule, path claim, project errors. Also generates the published JSON Schemas (`toJSONSchema`). |

- **Development dependencies** (none ships): `typescript` 7.0.2 (`tsc --noEmit` only), `vitest` 4.1.10 with `vite` 7.3.6, `esbuild` 0.28.1 (the release bundler), `ajv` 8.20.0 with `ajv-formats` 3.0.1 (validating generated schemas and release manifests in tests and release checks), `@types/node` 24.13.3.
- **Nothing is installed for the user at runtime.** There is no network access at startup, no package fetch and no telemetry.

## Programs ArchFlow calls

| Program | Why |
|---|---|
| `git` | `rev-parse`, `diff`, `ls-files`, `check-ignore`: finding the repository root, the paths a worktree changed (for approval rules), and ignore rules that would hide the scaffold |
| `archflow-local` | Called by the run skill's `prepare-spawn.mjs`, which both `/archflow-run-forge` and `/archflow-counter-review` use |

`archflow-local` launches no model CLI. The sub-agents that plan, write and review run on `claude`, `codex` or `agy`, but Archforge starts them through its `spawn_agent` tool; ArchFlow neither installs nor version-checks those CLIs, and their flags, sandboxes and logins are Archforge's and the CLI's business (see [LIMITATIONS.md](LIMITATIONS.md)).

The `archflow-run-forge` helper scripts live in `skills/archflow-run-forge/scripts/`. `prepare-spawn.mjs` runs on Node 24 built-ins alone (no package is installed for it) and gets every route and rule from `archflow-local config`, which it runs with stdin closed. `wait.sh` and the shared cleanup script need `bash`; the forge skill needs no `jq`. The skill itself, like `/archflow-counter-review`, runs only in a chat the Archforge daemon started, whose six MCP tools (`spawn_agent`, `message_agent`, `list_agents`, `stop_agent`, `get_context_usage` and `compact_session`) start its sub-agents and compact its context, while sub-agent reports and interim messages wake the chat by themselves; ArchFlow does not install or launch Archforge. `wait.sh` uses a portable atomic `mkdir` mutex and PID holder files for its FIFO slot queue (so Linux and macOS share one locking protocol without requiring `flock`), `setsid` to detach (falling back to `nohup` and `pgrep -P`), and on Linux optionally uses `systemd-run`/`systemctl` (user cgroup v2 scopes under a runtime-only `archflow-jobs.slice`), `taskset`, `nice`, and `ionice` to balance CPU, RAM, and I/O across worktrees; it degrades cleanly when any of these is absent.

## Filesystem and git

- **Reads:** `.archflow/config.yaml`, `.archflow/constitution/`, what git reports about a worktree's changed paths, and the installed bundle's `assets/`. The bundle finds `assets/` beside `dist/`; a source checkout finds it two levels up.
- **Writes:** `init` writes only the scaffold under `.archflow/` and edits or removes the legacy MCP registrations in `.mcp.json` and `.codex/config.toml`. `config` writes nothing.
- **Never written by tests or by the CLI:** `~/.claude`, `~/.agents`, `~/.gemini`, `~/.archflow`, `~/.local/bin`. Only `install.sh`, run by a person, writes there.

## Environment variables

| Variable | Read by | Effect |
|---|---|---|
| `ARCHFLOW_HOME`, `ARCHFLOW_BIN` | `install.sh` | Install root (default `~/.archflow`) and launcher directory (default `~/.local/bin`). |
| `ARCHFLOW_LOCAL` | `prepare-spawn.mjs` | Overrides the `archflow-local` command, e.g. `node dist/archflow-local.mjs`. |
| `ARCHFLOW_WAIT_*` | `skills/archflow-run-forge/scripts/wait.sh` | Slot count, CPU and memory limits and the wait slice for the run's command runner. |

## Network and authentication boundary

ArchFlow opens no sockets and calls no API itself, and neither reads nor stores credentials. All model traffic belongs to the sub-agents Archforge starts, under the developer's own CLI logins, and their cost and rate limits are the developer's.

## Build, test, and release tooling

`package.json` scripts (the full list and what each is for is in [TESTING.md](TESTING.md)):

- `typecheck`, `test*`, `check`, `check:deep`: the development loop.
- `generate:schemas` / `check:schemas`: regenerate or byte-compare the JSON Schemas under `src/contracts/schemas/v1/` from the zod definitions (`scripts/generate-schemas.mjs`, which bundles the generator with esbuild).
- `release:stage|check|reproduce|write|smoke|mutations`, `check:release`: build and verify the tracked `dist/` payload with esbuild (`scripts/release-support.mjs`). The payload is `archflow-local.mjs`, `manifest.json`, `metafile.json` and `legal/`; the manifest records every input digest and the runtime asset files (`assets/config.template.yaml`, `assets/archflow.gitignore`, the two rubrics, and `assets/constitution/`).
- `check:notices` / `test:notices-policy`: check `THIRD_PARTY_NOTICES.md` against `package-lock.json`.

`release:write` promotes an explicitly staged payload into `dist/`; it never installs anything machine-wide. Rebuilding `dist/` is a release step of its own, not part of ordinary feature work.

### Legal material

`THIRD_PARTY_NOTICES.md` is generated from the lockfile and lists every locked package with its SPDX license, including optional platform packages. Retained notice text lives in `notices/` (TypeScript's NOTICE). `release/legal/upstream/installed-yaml-2.9.0/` and `installed-zod-4.4.3/` hold the license files for the two packages that are bundled into the shipped program, and they are copied into `dist/legal/`. Licensing is handled as ordinary package metadata and notices, in line with `CLAUDE.md`; there is no per-file license audit.

### Install

`install.sh` copies the verified bundle plus `assets/` into `<ARCHFLOW_HOME>/bundle/`, writes a two-line `archflow-local` launcher (`exec node …/dist/archflow-local.mjs "$@"`) into the launcher directory, and copies `skills/` into the Claude Code, Codex and Antigravity skill directories. It also removes artifacts older installs left behind (the `archflow-mcp` launcher and retired skills, owner-checked, the retired Claude Code-only orchestration skill file by file where each file is exactly what the last release shipped and only when its `SKILL.md` is that release's too, and the old Antigravity MCP entry). Installing is always an explicit human action, never part of a task or a test.

## Change checklist

- Adding a runtime dependency: it is bundled into a shipped file, so it needs a pinned version, a license file under `release/legal/upstream/`, an entry in `THIRD_PARTY_NOTICES.md`, and a regenerated `dist/`.
- Changing a shipped asset: update the runtime asset list in `scripts/release-support.mjs`, or it will be missing from `dist/` and from the installed bundle.
- Changing a config or constitution schema: run `npm run generate:schemas`.
