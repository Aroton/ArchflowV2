# PATTERNS

**Explored:** 2026-12-07 · **Commit:** `0e9f809` · **Covers:** `src/`, `test/helpers/`, `tsconfig.json`, `vitest.config.ts`, `CLAUDE.md`, `skills/archflow-run-forge/scripts/prepare-spawn.mjs`

The idioms the surviving code actually uses, with the file that shows each one, and the reason it exists. Most are small defenses against a failure that really happened; read the reason before bending the rule. `CLAUDE.md` holds the standing conventions; this page shows them in the code.

## Language and module conventions

- **Strict TypeScript, ES modules.** `tsconfig.json` turns on `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax`, with `NodeNext` resolution, so relative imports end in `.js` and type-only imports say `import type`. The `!` after an index (`keys[i]!` in `src/contracts/canonical.ts`) is the visible cost of `noUncheckedIndexedAccess`: the code has just proven the index exists.
- **Optional fields are spread in, not assigned `undefined`.** Under `exactOptionalPropertyTypes`, `{ x: undefined }` is not `{}`. The pattern is `...(value === undefined ? {} : { value })` (`src/local/main.ts`, `src/local/commands.ts`). It also keeps absent fields out of canonical JSON.
- **Frozen results.** Values that cross a module boundary are `Object.freeze`d (`src/local/config.ts`, `src/init/assets.ts`), and read-only shapes are `Readonly<{…}>` or `readonly` arrays.
- **Style.** Two-space indent, double quotes, semicolons; a comment explains *why* a rule exists (often citing the failure that taught it) rather than restating the code.

## Naming

- **Files, types and tests are named for the behavior they cover, never the workflow phase that produced them** (`legacy-registration-cleanup.ts`, `local-cli-stdin-discipline.test.ts`). Finding the right file must not require project history.
- **Versioned shapes carry a suffix and a field.** Schemas and parsers read `configV1Schema`, `parseConfigV1`, `ConstitutionRuleV1`; the JSON has `schema_version: "1"` (`src/contracts/config.ts`, `constitution.ts`).
- **JSON field names are `snake_case`; TypeScript identifiers are `camelCase`.** The fields a caller reads (`approval_triggers`, `active_rules`, `run_source`) match the schema, not local style.
- **Some old names survive on purpose.** The approval-rule subjects `phase-design`/`phase-impl` and the plan rubric's file name `simple-plan.yaml` remain because repositories' `config.yaml` files and the run skill's scripts use them; see [COMPLEXITY.md](COMPLEXITY.md).

## Type and contract conventions

- **Data shapes are `type` aliases, not `interface`s.** A type reachable from a persisted or schema-generated root must be an alias: TypeScript gives index-signature compatibility only to aliases, so an `interface` nested inside fails the plain-JSON constraint with a misleading error about index signatures. Aliases also close declaration merging, so a shape is exactly what its schema says. The remaining `interface`s are behavioral contracts and in-process records (`GitRunner` in `src/repository/git.ts`, the error-registry definitions in `src/contracts/errors.ts`), the recursive `PlainJsonObject`, and the parsed-from-file `ConstitutionRuleV1`.
- **Branded strings for validated values.** `GitOid`, `Sha256Digest`, `SafeCode`, `RepositoryPathClaim` are `string & { [brand]: true }` with a module-private `unique symbol` (`src/contracts/canonical.ts`, `evidence.ts`, `path-claims.ts`). Only a `parse…` function mints one, so "this value was checked" is carried by the type. `RootBoundGitRunner` (`src/repository/identity.ts`) applies the same trick to a runner proven to be at the worktree root.
- **Closed objects.** Every zod object is `.strict()`; unknown keys are rejected, so a misspelled config key fails with its path instead of being ignored. The one exception is deliberate: config accepts retired keys (the old top-level review routing among them) with `z.unknown().optional()` and ignores them, so existing repositories keep working (`src/contracts/config.ts`).
- **Exhaustive tables keyed by a union.** The handler table is `Record<LocalCommand, …>` (`src/local/commands.ts`), so adding a command without its handler is a compile error.
- **Honest failure shapes.** Commands return `ProjectResult<T>`, an `ok`-discriminated union with a registry error (`createProjectError` in `src/contracts/errors.ts`: owner, retryable, strict parameters, a `next_action`), not a thrown exception, for anything a caller can act on.

## Validation of caller-owned objects

Parsed YAML and other caller-owned values can be inspected more than once; a getter or a mutation could show one value to a validation pass and another to a later one.

- **Plain JSON preflight** (`assertPlainJson`, `src/contracts/plain-json.ts`). Before anything is validated or hashed, the value is walked once and rejected if it holds accessors, non-enumerable properties, symbol keys, sparse arrays, `__proto__`/`constructor`/`prototype` keys, cycles, non-finite numbers, or if it mutates while being inspected.
- **Require `enumerable` as well as `value` when reading a descriptor** (`assertPlainJson` does both). Rejecting accessors prevents a value being read twice differently; rejecting non-enumerable *data* properties prevents a field that `JSON.stringify` (and so a digest) cannot see from being treated as present. They guard different hazards.
- **Materialize once.** Validate, then `structuredClone`, then use only the clone (`src/local/config.ts` clones the merged `run` routes and approval rules before reporting them). Otherwise an enumerable getter could satisfy validation and then feed a later step something else.
- **Canonical JSON for output and digests** (`canonicalJsonBytes`, `canonicalJsonDigest` in `src/contracts/canonical.ts`): object keys sorted by code-unit order, arrays left in order (their order is meaningful), two-space indent, one trailing newline, UTF-8, then SHA-256 for a digest. Every CLI result is printed this way, and the release manifest digests use the same rules, so equal content has one identity.
- **Reject, don't repair, paths.** Path claims are lexical (`src/contracts/path-claims.ts`: no `..`, drive or UNC prefixes, reserved Windows names, control characters); reading policy files then refuses symlink parents and uses `O_NOFOLLOW` (`safeParents` and `regular` in `src/policy/files.ts`).

## Error handling

- **Say what is safe; send detail to stderr.** A config failure is `CONFIG_INVALID` with bounded `issues` (each cut to 256 characters) and the reason on stderr (`src/local/config.ts`). Raw exceptions and paths do not become structured fields.
- **Last-resort boundary.** `src/local/main.ts` catches anything that escapes, prints a `CONTRACT_INVALID` JSON document, truncates the message to 256 characters in the document and 512 on stderr, and sets a non-zero exit code.

## CLI and process conventions

- **No command reads stdin.** A parent often leaves stdin open, so waiting for EOF would hang. Both commands take only flags, and `main.ts` parses the command line before doing anything else.
- **stdout is one canonical JSON document; stderr is for humans.** Exit code `1` whenever the result says `ok: false`.
- **Git calls.** `config` shells out with `git -C <root>` through `execFile`, never a shell (`src/local/config.ts`); `init` uses the typed runner in `src/repository/`. Never pass `--literal-pathspecs` together with a `:(top,literal)` pathspec: the flag turns the magic prefix into a literal filename and the command silently selects nothing.
- **The skill scripts call the CLI with stdin closed and capture its output through files** (`skills/archflow-run-forge/scripts/prepare-spawn.mjs`). Under Codex's Linux sandbox a Node child cannot identify the socket pair Node uses for a pipe, so it silently discards what it writes to stdout and still exits 0; regular files work in every sandbox.

## Test conventions

See [TESTING.md](TESTING.md) for the layout. The idioms:

- **Temporary repositories come from a helper** (`test/helpers/temp-repository.ts`), run with the ambient git configuration neutralized so a developer's `core.autocrlf` cannot change a result. Anything that spawns `git` is an integration test.
- **A scratch `HOME`.** Install and init tests stub `HOME` to a directory inside the temporary repository; nothing writes to the developer's `~/.claude`, `~/.agents`, `~/.archflow` or `~/.local/bin`.
- **Pin the failing window, not every permutation.** Tests cover a representative success and failure for each boundary; a limitation that cannot be fixed in code is written in [LIMITATIONS.md](LIMITATIONS.md) instead of kept as a permanent test.

## Documentation conventions

Each caps-named page opens with `**Explored:** <date> · **Commit:** <hash> · **Covers:** <paths>`, so a refresh can diff since that commit and re-explore only pages whose covered paths changed. Pages explain the *why* in plain language for a human auditor, use mermaid where a picture helps, and link only to pages that exist. A change that alters behavior a page describes updates that page in the same change.

## High-risk checklist

Before changing code in these areas, re-read the matching section above:

- A new config field: `.strict()`, plain-JSON preflight, materialize once; regenerate the schemas.
- A new path read from the repository: lexical claim, symlink-parent refusal, `O_NOFOLLOW`.
- A new error: a registry code with a fixed next action; raw detail to stderr only.
- A new command: add it to the handler table; it takes flags, never stdin.
