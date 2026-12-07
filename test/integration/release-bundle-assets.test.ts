import { execFileSync, spawnSync } from "node:child_process";
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink } from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Stages the release payload from the working tree, lays it out the way install.sh does
 * (<ARCHFLOW_HOME>/bundle/{dist,assets}), and runs the staged `archflow-local` against a scratch
 * repository with a scratch HOME. Only the manifest's runtime assets sit beside the bundle, so a
 * passing `config` proves the shipped rubrics, constitution and config template that spawned
 * reviewers read all resolve from the bundle rather than from this checkout.
 */
const TEST_TIMEOUT_MS = 120_000;
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let root = "";
let bin = "";
let home = "";
let bundleRoot = "";

async function findExecutable(name: string): Promise<string> {
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    if (directory === "") continue;
    try {
      await access(join(directory, name), constants.X_OK);
      return join(directory, name);
    } catch {
      // Keep searching PATH.
    }
  }
  throw new Error(`${name} must be on PATH`);
}

function scratchRepository(name: string): Promise<string> {
  const repository = join(root, name);
  return mkdir(repository).then(() => repository);
}

function git(repository: string, ...args: string[]): string {
  return execFileSync("git", ["-C", repository, ...args], { encoding: "utf8", env: environment() }).trim();
}

function environment(): NodeJS.ProcessEnv {
  return {
    HOME: home,
    LANG: "C.UTF-8",
    PATH: bin,
    TMPDIR: tmpdir(),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
  };
}

function runBundle(entry: string, cwd: string, args: readonly string[]) {
  return spawnSync(process.execPath, [entry, ...args], {
    cwd, encoding: "utf8", env: environment(), input: "", timeout: TEST_TIMEOUT_MS,
  });
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "archflow-release-bundle-assets-"));
  const stage = join(root, "stage");
  const staged = spawnSync(process.execPath, [join(repositoryRoot, "scripts/build-release.mjs"), "--output", stage], {
    cwd: repositoryRoot, encoding: "utf8", timeout: TEST_TIMEOUT_MS,
  });
  expect(staged.status, staged.stderr).toBe(0);

  home = join(root, "home");
  bundleRoot = join(home, ".archflow", "bundle");
  await cp(stage, join(bundleRoot, "dist"), { recursive: true });
  const manifest = JSON.parse(await readFile(join(stage, "manifest.json"), "utf8")) as { runtime_assets: Array<{ path: string }> };
  for (const { path } of manifest.runtime_assets) {
    await mkdir(dirname(join(bundleRoot, path)), { recursive: true });
    await cp(join(repositoryRoot, path), join(bundleRoot, path));
  }

  // A hermetic PATH: node and git only.
  bin = join(root, "bin");
  await mkdir(bin);
  await symlink(process.execPath, join(bin, "node"));
  await symlink(await findExecutable("git"), join(bin, "git"));
}, TEST_TIMEOUT_MS);

afterAll(async () => {
  if (root !== "") await rm(root, { recursive: true, force: true });
});

describe("staged release bundle", () => {
  it("resolves the rubrics, constitution and config template from the bundle", async () => {
    const repository = await scratchRepository("repository");
    git(repository, "init", "-q");

    const configured = runBundle(join(bundleRoot, "dist", "archflow-local.mjs"), repository, ["config"]);
    expect(configured.status, `${configured.stderr}${configured.stdout}`).toBe(0);
    const report = JSON.parse(configured.stdout) as {
      ok: boolean;
      value: {
        config_source: string;
        run: { roles: Record<string, unknown> };
        rubrics: { implementation: string; plan: string };
        constitution: { source: string; files: string[] };
      };
    };
    expect(report.ok, configured.stdout).toBe(true);
    expect(report.value.config_source).toBe("template-default");
    expect(Object.keys(report.value.run.roles)).toHaveLength(16);
    expect(report.value.rubrics).toEqual({
      implementation: join(bundleRoot, "assets", "rubrics", "implementation.yaml"),
      plan: join(bundleRoot, "assets", "rubrics", "simple-plan.yaml"),
    });
    // No .archflow/ in the scratch repository: the constitution is the bundle's shipped defaults.
    const shippedRules = (await readdir(join(bundleRoot, "assets", "constitution", "default"))).filter((name) => /^\d{2}-.*\.md$/u.test(name));
    expect(report.value.constitution.source).toBe("template-default");
    expect(report.value.constitution.files).toHaveLength(shippedRules.length);
    expect(report.value.constitution.files.every((path) => path.startsWith(join(bundleRoot, "assets", "constitution")))).toBe(true);
    expect(await readdir(repository)).not.toContain(".archflow");
  }, TEST_TIMEOUT_MS);

  it("names the searched directories when the bundle has no assets, and init does not ask for a retry", async () => {
    const lone = join(root, "lone", "dist");
    await mkdir(lone, { recursive: true });
    await cp(join(bundleRoot, "dist", "archflow-local.mjs"), join(lone, "archflow-local.mjs"));
    const repository = await scratchRepository("assetless");
    git(repository, "init", "-q");

    const initialized = runBundle(join(lone, "archflow-local.mjs"), repository, ["init"]);
    expect(initialized.status).not.toBe(0);
    expect(initialized.stderr).toContain(`installed ArchFlow assets are missing: looked in ${join(root, "lone", "assets")}/, ${join(root, "assets")}/`);
    expect(JSON.parse(initialized.stdout)).toMatchObject({
      ok: false,
      error: { code: "CONFIG_INVALID", retryable: false, diagnostic: { parameters: { issue_code: "installed-assets-missing" } } },
    });

    const configured = runBundle(join(lone, "archflow-local.mjs"), repository, ["config"]);
    expect(configured.status).not.toBe(0);
    expect(JSON.parse(configured.stdout)).toMatchObject({ ok: false, error: { code: "CONFIG_INVALID" } });
  }, TEST_TIMEOUT_MS);
});
