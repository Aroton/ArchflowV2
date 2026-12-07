import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { runInit } from "../../src/init/index.js";
import {
  cleanupTemporaryRepositories,
  createTempRepository,
} from "../helpers/temp-repository.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  cleanupTemporaryRepositories();
});

describe("init orchestration", () => {
  it("binds a subdirectory invocation to the worktree root", async () => {
    const repository = createTempRepository({ label: "init-orchestration", attributes: undefined });
    const nested = join(repository.path, "nested", "directory");
    const bin = join(repository.root, "bin");
    mkdirSync(nested, { recursive: true });
    mkdirSync(bin);

    const git = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const gitLauncher = join(bin, "git");
    writeFileSync(gitLauncher, `#!/bin/sh\nexec "${git}" "$@"\n`);
    chmodSync(gitLauncher, 0o755);
    vi.stubEnv("PATH", bin);
    vi.stubEnv("HOME", join(repository.root, "home"));

    const result = await runInit({ working_directory: nested });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.diagnostics.node_version).toBe(process.versions.node);
    expect(result.value.legacy_registrations).toEqual({ removed: [], left_alone: [] });
    expect(result.value.creates_commit).toBe(false);
    expect(() => JSON.stringify(result.value)).not.toThrow();

    expect(existsSync(join(repository.path, ".archflow", "config.yaml"))).toBe(true);
    expect(readFileSync(join(repository.path, ".archflow", ".gitignore"), "utf8")).toBe("/runtime/\n");
    expect(result.value.assets.runtime_gitignore).toBe("created");
    const cache = join(repository.path, ".archflow", "runtime", "tasks", "demo", "cache");
    const cached = join(cache, "result.json");
    mkdirSync(cache, { recursive: true });
    writeFileSync(cached, "{}\n");
    const status = repository.git("status", "--short", "--untracked-files=all");
    expect(status).toContain(".archflow/.gitignore");
    expect(status).toContain(".archflow/config.yaml");
    expect(status).not.toContain(".archflow/runtime/");
    expect(status).not.toContain(".archflow/workflow.yaml");
    expect(existsSync(join(repository.path, ".mcp.json"))).toBe(false);
    expect(existsSync(join(repository.path, ".codex"))).toBe(false);
    expect(existsSync(join(nested, ".archflow"))).toBe(false);
  });
});
