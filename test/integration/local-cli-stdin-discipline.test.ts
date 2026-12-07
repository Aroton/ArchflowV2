import { execFileSync, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_TIMEOUT_MS = 30_000;
const PROCESS_TIMEOUT_MS = 5_000;
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const roots: string[] = [];
let outputDirectory = "";
let localBundle = "";

beforeAll(async () => {
  outputDirectory = await mkdtemp(resolve(tmpdir(), "archflow-local-integration-"));
  // The installed layout: `dist/archflow-local.mjs` beside the `assets/` init scaffolds from.
  await mkdir(resolve(outputDirectory, "dist"));
  await cp(resolve(repositoryRoot, "assets"), resolve(outputDirectory, "assets"), { recursive: true });
  localBundle = resolve(outputDirectory, "dist/archflow-local.mjs");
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
}, TEST_TIMEOUT_MS);

afterAll(async () => {
  if (outputDirectory !== "") await rm(outputDirectory, { recursive: true, force: true });
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe("archflow-local process", () => {
  it("does not wait for stdin when init runs, since init has no input payload", async () => {
    const root = await mkdtemp(resolve(tmpdir(), "archflow-local-init-stdin-"));
    roots.push(root);
    const work = resolve(root, "work");
    const home = resolve(root, "home");
    const bin = resolve(root, "bin");
    for (const directory of [work, home, bin]) await mkdir(directory);
    execFileSync("git", ["-c", "init.defaultBranch=main", "init", "-q"], { cwd: work });
    const child = spawn(process.execPath, [localBundle, "init"], {
      cwd: work,
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", HOME: home, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stderr = "";
    let stdout = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });

    const result = await new Promise<Readonly<{ code: number | null; signal: NodeJS.Signals | null }>>((resolveResult, reject) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("archflow-local init waited for stdin"));
      }, PROCESS_TIMEOUT_MS);
      child.once("error", reject);
      child.once("exit", (code, signal) => {
        clearTimeout(timer);
        resolveResult({ code, signal });
      });
    });

    expect(result, stderr).toEqual({ code: 0, signal: null });
    expect(JSON.parse(stdout)).toMatchObject({ schema_version: "1", ok: true });
    child.stdin.destroy();
  }, TEST_TIMEOUT_MS);

  it("does not wait for stdin when config runs, since config has no input payload", async () => {
    const root = await mkdtemp(resolve(tmpdir(), "archflow-local-config-stdin-"));
    roots.push(root);
    execFileSync("git", ["-c", "init.defaultBranch=main", "init", "-q"], { cwd: root });
    const child = spawn(process.execPath, [localBundle, "config", "--subject", "phase-design"], {
      cwd: root,
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stderr = "";
    let stdout = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });

    const result = await new Promise<Readonly<{ code: number | null; signal: NodeJS.Signals | null }>>((resolveResult, reject) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("archflow-local config waited for stdin"));
      }, PROCESS_TIMEOUT_MS);
      child.once("error", reject);
      child.once("exit", (code, signal) => {
        clearTimeout(timer);
        resolveResult({ code, signal });
      });
    });

    expect(result, stderr).toEqual({ code: 0, signal: null });
    expect(JSON.parse(stdout)).toMatchObject({ schema_version: "1", ok: true, value: { approval_triggers: { subject: "phase-design" } } });
    child.stdin.destroy();
  }, TEST_TIMEOUT_MS);
});
