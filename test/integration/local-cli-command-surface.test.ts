import { spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSync } from "esbuild";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { LOCAL_COMMANDS } from "../../src/local/commands.js";

const TIMEOUT = 30_000;
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const roots: string[] = [];
let bundleRoot = "";
let localBundle = "";

const gitEnvironment: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "ArchFlow Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "ArchFlow Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

/** Commands earlier releases shipped (task workflow, MCP debugging, helper choreography); none survive. */
const REMOVED_COMMANDS = [
  "validate", "hash", "render", "snapshot", "restore", "clean", "reconcile",
  "manual-status", "automation-status", "upgrade", "upgrade-adopt", "set-commit-authority",
  "implementation-profiles", "review-preview",
  "build-request", "envelope", "decide", "commit", "status", "gate-preview",
  // The standalone counter-review; /archflow-counter-review spawns its reviewers through Archforge now.
  "review",
] as const;

beforeAll(async () => {
  bundleRoot = await mkdtemp(resolve(tmpdir(), "archflow-local-cli-"));
  await mkdir(resolve(bundleRoot, "dist"));
  await cp(resolve(repositoryRoot, "assets"), resolve(bundleRoot, "assets"), { recursive: true });
  localBundle = resolve(bundleRoot, "dist/archflow-local.mjs");
  buildSync({
    absWorkingDir: repositoryRoot,
    entryPoints: ["src/local/main.ts"],
    outfile: localBundle,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
  });
}, TIMEOUT);

afterAll(async () => { if (bundleRoot !== "") await rm(bundleRoot, { recursive: true, force: true }); });
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function git(root: string, ...argv: string[]): string {
  return execFileSync("git", argv, { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();
}

/** A committed scratch repository plus a scratch HOME, so init touches nothing real. */
function repository(): Readonly<{ root: string; env: NodeJS.ProcessEnv }> {
  const root = mkdtempSync(join(tmpdir(), "archflow-local-cli-repo-"));
  roots.push(root);
  const work = join(root, "work");
  const home = join(root, "home");
  const bin = join(root, "bin");
  for (const directory of [work, home, bin]) mkdirSync(directory);
  git(work, "-c", "init.defaultBranch=main", "init", "-q");
  writeFileSync(join(work, "README.md"), "repository\n");
  git(work, "add", "--", "README.md");
  git(work, "commit", "-q", "-m", "root");
  return { root: work, env: { ...gitEnvironment, HOME: home, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` } };
}

function cli(cwd: string, env: NodeJS.ProcessEnv, ...argv: string[]): Readonly<{ status: number | null; stdout: string; stderr: string; value?: any }> {
  const result = spawnSync(process.execPath, [localBundle, ...argv], { cwd, env, input: "", encoding: "utf8", timeout: TIMEOUT });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    ...(result.stdout === "" || argv.includes("--help") ? {} : { value: JSON.parse(result.stdout) }),
  };
}

describe("bundled local CLI", () => {
  it("lists exactly init and config in its usage", () => {
    const help = cli(repositoryRoot, gitEnvironment, "--help");
    expect(help.status).toBe(0);
    const listed = [...help.stdout.matchAll(/^  (\S+)/gmu)].map((match) => match[1]);
    expect(listed.sort()).toEqual(["config", "init"]);
    expect([...LOCAL_COMMANDS].sort()).toEqual(["config", "init"]);
    expect(help.stdout).toContain("usage: archflow-local <command>");
    expect(help.stdout).not.toMatch(/--task|--producer|--input|review/u);
  }, TIMEOUT);

  it("rejects every other command name with the unknown-command message", () => {
    for (const removed of [...REMOVED_COMMANDS, "upgrade adopt"]) {
      const rejected = cli(repositoryRoot, gitEnvironment, ...removed.split(" "));
      expect(rejected.status, `${removed} must reject`).toBe(1);
      expect(rejected.stderr).toMatch(/unknown archflow-local command/u);
      expect(rejected.value).toMatchObject({
        schema_version: "1",
        ok: false,
        error: { code: "CONTRACT_INVALID", diagnostic: { parameters: { issue_code: "local-command-invalid" } } },
      });
    }
  }, TIMEOUT);

  it("rejects options that belong to the other command", () => {
    const fixture = repository();
    for (const command of ["init", "config"]) {
      // The retired review command's options are unknown to both remaining commands.
      expect(cli(fixture.root, fixture.env, command, "--producer", "claude").stderr, command).toMatch(/Unknown option '--producer'/u);
      expect(cli(fixture.root, fixture.env, command, "--input", "payload.json").stderr, command).toMatch(/Unknown option '--input'/u);
    }
    expect(cli(fixture.root, fixture.env, "init", "--task", "example").stderr).toMatch(/Unknown option '--task'/u);
    expect(cli(fixture.root, fixture.env, "config", "--force").stderr).toContain("--force is supported only by init");
    expect(cli(fixture.root, fixture.env, "config", "--worktree", fixture.root).stderr).toContain("--worktree and --changed-path require --subject");
    expect(cli(fixture.root, fixture.env, "config", "--changed-path", "a.sql").stderr).toContain("--worktree and --changed-path require --subject");
    expect(cli(fixture.root, fixture.env, "config", "--subject", "design").stderr).toContain("--subject must be phase-design or phase-impl");
    expect(cli(fixture.root, fixture.env, "init", "--subject", "phase-impl").stderr).toContain("supported only by config");
    expect(existsSync(join(fixture.root, ".archflow"))).toBe(false);
  }, TIMEOUT);

  it("reports effective config and approval triggers without writing the repository", () => {
    const fixture = repository();
    const defaults = cli(fixture.root, fixture.env, "config");
    expect(defaults.status, defaults.stderr).toBe(0);
    expect(defaults.value).toMatchObject({ ok: true, value: { schema_version: "1", config_source: "template-default", run_source: "template-default", approval_triggers: null } });
    expect(Object.keys(defaults.value.value.run.roles)).toHaveLength(19);
    expect(defaults.value.value.constitution.files.every((path: string) => path.startsWith("/") && path.includes("/assets/constitution/default/"))).toBe(true);
    expect(existsSync(join(fixture.root, ".archflow"))).toBe(false);

    const triggers = cli(fixture.root, fixture.env, "config", "--subject", "phase-impl", "--changed-path", "db/a.sql", "--changed-path", "README.md");
    expect(triggers.status, triggers.stderr).toBe(0);
    expect(triggers.value.value.approval_triggers).toMatchObject({
      subject: "phase-impl", wait: true, match: { kind: "content", paths: ["db/a.sql"] }, evaluated_paths: ["README.md", "db/a.sql"],
      subject_match: false, content_matches: ["db/a.sql"],
    });
  }, TIMEOUT);

  it("fails closed with CONFIG_INVALID and a nonzero exit on a reviewer-family violation", () => {
    const fixture = repository();
    mkdirSync(join(fixture.root, ".archflow"));
    writeFileSync(join(fixture.root, ".archflow/config.yaml"), 'schema_version: "1"\nrun:\n  roles:\n    implementer: { cli: claude, model: m, effort: high }\n');
    const result = cli(fixture.root, fixture.env, "config");
    expect(result.status).toBe(1);
    expect(result.value).toMatchObject({ ok: false, error: { code: "CONFIG_INVALID" } });
    expect(result.stderr).toContain("reviewer-1 must use a different CLI family than implementer");
  }, TIMEOUT);

  it("initializes a repository with only the config, constitution and runtime ignore file", () => {
    const fixture = repository();
    const initialized = cli(fixture.root, fixture.env, "init");
    expect(initialized.status, initialized.stderr).toBe(0);
    expect(initialized.value).toMatchObject({ schema_version: "1", ok: true });
    expect(readdirSync(join(fixture.root, ".archflow")).sort()).toEqual([".gitignore", "config.yaml", "constitution"]);
    const refreshed = cli(fixture.root, fixture.env, "init", "--force");
    expect(refreshed.status, refreshed.stderr).toBe(0);
    expect(refreshed.value).toMatchObject({ schema_version: "1", ok: true });
  }, TIMEOUT);

  it("reports a failed config result through the process exit code", () => {
    const fixture = repository();
    mkdirSync(join(fixture.root, ".archflow"));
    writeFileSync(join(fixture.root, ".archflow/config.yaml"), 'schema_version: "1"\nunknown_key: true\n');
    // A structured project failure keeps its full JSON body on stdout — scripts still parse the
    // error — while the exit code turns nonzero so an unchecked shell pipeline cannot mistake the
    // failure for success.
    const result = cli(fixture.root, fixture.env, "config");
    expect(result.status).toBe(1);
    expect(result.value).toMatchObject({ schema_version: "1", ok: false, error: { code: "CONFIG_INVALID" } });
    expect(result.stderr).toContain("config failed: CONFIG_INVALID");
  }, TIMEOUT);
});
