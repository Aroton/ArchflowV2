import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const TEST_TIMEOUT_MS = 120_000;
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const fakeHostFixture = join(repositoryRoot, "test", "fixtures", "init", "fake-host-cli.mjs");
const temporaryRoots: string[] = [];

async function checkoutCopy(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "archflow-install-"));
  temporaryRoots.push(root);
  await Promise.all([
    cp(join(repositoryRoot, "dist"), join(root, "dist"), { recursive: true }),
    cp(join(repositoryRoot, "assets"), join(root, "assets"), { recursive: true }),
    cp(join(repositoryRoot, "skills"), join(root, "skills"), { recursive: true }),
    cp(join(repositoryRoot, "skill-resources"), join(root, "skill-resources"), { recursive: true }),
    cp(join(repositoryRoot, "install.sh"), join(root, "install.sh")),
    cp(join(repositoryRoot, "package.json"), join(root, "package.json")),
  ]);
  await chmod(join(root, "install.sh"), 0o755);
  return root;
}

function runInstaller(
  root: string,
  home: string,
  bin: string,
  path = `${bin}${delimiter}${process.env.PATH ?? ""}`,
  environment: NodeJS.ProcessEnv = {},
  args: string[] = ["--claude"],
) {
  return spawnSync(join(root, "install.sh"), args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...environment, HOME: home, ARCHFLOW_HOME: join(home, "archflow-home"), ARCHFLOW_BIN: bin, PATH: path },
    timeout: TEST_TIMEOUT_MS,
  });
}

function git(root: string, ...argv: string[]): void {
  const result = spawnSync("git", argv, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_AUTHOR_NAME: "ArchFlow Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "ArchFlow Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
  expect(result.status, result.stderr).toBe(0);
}

async function installFakeHosts(bin: string): Promise<void> {
  for (const adapter of ["claude", "codex", "agy"] as const) {
    const launcher = join(bin, adapter);
    await writeFile(launcher, `#!/bin/sh\nFAKE_HOST_ADAPTER=${adapter} exec "${process.execPath}" "${fakeHostFixture}" "$@"\n`);
    await chmod(launcher, 0o755);
  }
}

async function runInputFreeInit(
  command: string,
  cwd: string,
  environment: NodeJS.ProcessEnv,
): Promise<Readonly<{ code: number | null; stdout: string; stderr: string }>> {
  const child = spawn(command, ["init"], { cwd, env: environment, stdio: ["pipe", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { stdout += chunk; });
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  const result = await new Promise<Readonly<{ code: number | null; stdout: string; stderr: string }>>((resolveResult, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("archflow-local init waited for stdin"));
    }, 5_000);
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolveResult({ code, stdout, stderr });
    });
  });
  child.stdin.destroy();
  return result;
}

/** Skills earlier releases installed and the current release no longer ships. */
const RETIRED_SKILLS = [
  "archflow-prd",
  "archflow-design",
  "archflow-phase-design",
  "archflow-phase-impl",
  "archflow-status",
  "archflow-upgrade",
  "archflow-simple",
  "archflow-plan-t3",
] as const;

/** The launcher earlier installers wrote for the MCP server, byte for byte. */
function oldMcpLauncher(bundleDir: string): string {
  return `#!/bin/sh\nexec node "${bundleDir}/dist/archflow-mcp.mjs" "$@"\n`;
}

function skillFile(name: string): string {
  return `---\nname: ${name}\ndescription: An ArchFlow skill an earlier release installed.\n---\n\n# ${name}\n`;
}

/** Seeds one retired skill the way an earlier install laid it out, and returns its file paths. */
async function seedRetiredSkill(skillRoot: string, skill: string): Promise<string[]> {
  await mkdir(join(skillRoot, skill, "references"), { recursive: true });
  await writeFile(join(skillRoot, skill, "SKILL.md"), skillFile(skill));
  await writeFile(join(skillRoot, skill, "references", "guide.md"), "reference\n");
  return [`${skill}/SKILL.md`, `${skill}/references/guide.md`];
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/**
 * Fingerprints every path in the developer's real home that an installer run could touch, so a
 * test can prove it ran entirely inside its scratch HOME.
 */
async function realHomeFingerprint(): Promise<Record<string, string>> {
  const home = homedir();
  const paths = [
    join(home, ".local", "bin", "archflow-local"),
    join(home, ".local", "bin", "archflow-mcp"),
    join(home, ".archflow", "bundle"),
    join(home, ".gemini", "config", "mcp_config.json"),
  ];
  for (const skillRoot of [join(home, ".claude", "skills"), join(home, ".agents", "skills"), join(home, ".gemini", "config", "skills")]) {
    paths.push(join(skillRoot, ".archflow-installed"), join(skillRoot, "archflow-init", "SKILL.md"), join(skillRoot, "archflow-run"));
    for (const skill of RETIRED_SKILLS) paths.push(join(skillRoot, skill));
  }
  const fingerprint: Record<string, string> = {};
  for (const path of paths) {
    try {
      const info = await lstat(path);
      fingerprint[path] = `${info.ino}:${info.size}:${info.mtimeMs}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      fingerprint[path] = "absent";
    }
  }
  return fingerprint;
}

/** Records every entry under a directory with its type, bytes, and timestamps, so a test can prove nothing changed. */
async function treeSnapshot(dir: string): Promise<Record<string, string>> {
  const snapshot: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const info = await lstat(path);
    const content = info.isFile() ? await readFile(path, "utf8") : info.isSymbolicLink() ? "link" : "dir";
    snapshot[path.slice(dir.length + 1)] = `${info.ino}:${info.mtimeMs}:${content}`;
  }
  return snapshot;
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("installer", () => {
  it("rejects unexpected extra arguments before doing any work", () => {
    const result = spawnSync("bash", [join(repositoryRoot, "install.sh"), "--claude", "--bogus"], {
      cwd: repositoryRoot,
      encoding: "utf8",
      timeout: TEST_TIMEOUT_MS,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Unexpected extra arguments: --claude --bogus");
    expect(result.stderr).toContain("Usage: ./install.sh [--claude|--codex|--antigravity|--agy]");
  });

  it.each(["--antigravity", "--agy"])("installs skills selectively for Antigravity with %s", async (flag) => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    const antigravitySkillRoot = join(home, ".gemini", "config", "skills");
    const claudeSkillRoot = join(home, ".claude", "skills");
    const codexSkillRoot = join(home, ".agents", "skills");

    const installed = runInstaller(root, home, bin, undefined, {}, [flag]);
    expect(installed.error).toBeUndefined();
    expect(installed.status, installed.stderr).toBe(0);
    expect(installed.stdout).toContain("ArchFlow Antigravity skills installed to");
    expect(installed.stdout).toContain("Antigravity: /archflow-init");
    expect(installed.stdout).not.toContain("Claude Code: /archflow-init");
    expect(installed.stdout).not.toContain("Codex: $archflow-init");

    expect(await readFile(join(antigravitySkillRoot, "archflow-init", "SKILL.md"), "utf8"))
      .toBe(await readFile(join(root, "skills", "archflow-init", "SKILL.md"), "utf8"));
    expect(await readFile(join(antigravitySkillRoot, ".archflow-installed"), "utf8")).toContain("archflow-init/SKILL.md");

    await expect(readFile(join(claudeSkillRoot, "archflow-init", "SKILL.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(codexSkillRoot, "archflow-init", "SKILL.md"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("installs to Claude, Codex, and Antigravity when invoked without flags", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    const claudeSkillRoot = join(home, ".claude", "skills");
    const codexSkillRoot = join(home, ".agents", "skills");
    const antigravitySkillRoot = join(home, ".gemini", "config", "skills");

    const installed = runInstaller(root, home, bin, undefined, {}, []);
    expect(installed.error).toBeUndefined();
    expect(installed.status, installed.stderr).toBe(0);
    expect(installed.stdout).toContain("ArchFlow Claude Code skills installed to");
    expect(installed.stdout).toContain("ArchFlow Codex skills installed to");
    expect(installed.stdout).toContain("ArchFlow Antigravity skills installed to");

    expect(await readFile(join(claudeSkillRoot, "archflow-init", "SKILL.md"), "utf8")).toBeDefined();
    expect(await readFile(join(codexSkillRoot, "archflow-init", "SKILL.md"), "utf8")).toBeDefined();
    expect(await readFile(join(antigravitySkillRoot, "archflow-init", "SKILL.md"), "utf8")).toBeDefined();
    const exploreSkill = await readFile(join(root, "skills", "archflow-explore", "SKILL.md"), "utf8");
    for (const skillRoot of [claudeSkillRoot, codexSkillRoot, antigravitySkillRoot]) {
      expect(await readFile(join(skillRoot, "archflow-explore", "SKILL.md"), "utf8")).toBe(exploreSkill);
      expect(await readFile(join(skillRoot, ".archflow-installed"), "utf8")).toContain("archflow-explore/SKILL.md");
    }
    const counterReviewSkill = await readFile(join(root, "skills", "archflow-counter-review", "SKILL.md"), "utf8");
    for (const skillRoot of [claudeSkillRoot, codexSkillRoot, antigravitySkillRoot]) {
      expect(await readFile(join(skillRoot, "archflow-counter-review", "SKILL.md"), "utf8")).toBe(counterReviewSkill);
      expect(await readFile(join(skillRoot, ".archflow-installed"), "utf8")).toContain("archflow-counter-review/SKILL.md");
    }
    const runSkill = await readFile(join(root, "skills", "archflow-run-forge", "SKILL.md"), "utf8");
    const compactSkill = await readFile(join(root, "skills", "archflow-compact", "SKILL.md"), "utf8");
    const common = join(root, "skill-resources", "arch-plan");
    const sharedFiles = (await readdir(common, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(common.length + 1));
    expect(sharedFiles).toContain("COMPACT.md");
    for (const skillRoot of [claudeSkillRoot, codexSkillRoot, antigravitySkillRoot]) {
      expect(await readFile(join(skillRoot, "archflow-run-forge", "SKILL.md"), "utf8")).toBe(runSkill);
      expect(await readFile(join(skillRoot, "archflow-compact", "SKILL.md"), "utf8")).toBe(compactSkill);
      expect(await exists(join(skillRoot, "archflow-run-forge", "scripts", "counter-review.sh"))).toBe(false);
      expect(await exists(join(skillRoot, "archflow-run-forge", "scripts", "wait.sh"))).toBe(false);
      expect((await lstat(join(skillRoot, "archflow-run-forge", "scripts", "prepare-spawn.mjs"))).isFile()).toBe(true);
      expect(await exists(join(skillRoot, "archflow-run"))).toBe(false);
      const manifest = await readFile(join(skillRoot, ".archflow-installed"), "utf8");
      expect(manifest).toContain("archflow-compact/SKILL.md\n");
      expect(manifest).toContain("archflow-compact/shared/COMPACT.md\n");
      for (const skill of ["archflow-run-forge", "archflow-compact"]) {
        expect((await lstat(join(skillRoot, skill, "shared"))).isDirectory()).toBe(true);
        for (const file of sharedFiles) {
          const path = join(skill, "shared", file);
          expect((await lstat(join(skillRoot, path))).isFile()).toBe(true);
          expect(await readFile(join(skillRoot, path))).toEqual(await readFile(join(common, file)));
          expect(manifest).toContain(`${path}\n`);
        }
      }
    }
    expect(installed.stdout).not.toContain("T3 Code:");
    expect(installed.stdout).toContain("Claude Code: /archflow-init, /archflow-constitution, /archflow-explore, /archflow-counter-review, /archflow-compact, /archflow-run-forge\n");
    expect(installed.stdout).toContain("Codex: $archflow-init, $archflow-constitution, $archflow-explore, $archflow-counter-review, $archflow-compact, $archflow-run-forge\n");
    expect(installed.stdout).toContain("Antigravity: /archflow-init, /archflow-constitution, /archflow-explore, /archflow-counter-review, /archflow-compact, /archflow-run-forge\n");
    for (const skill of RETIRED_SKILLS) expect(installed.stdout).not.toContain(skill);
  });

  it("removes what an earlier install left for the MCP server, only where ArchFlow provably owns it", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    const claudeSkillRoot = join(home, ".claude", "skills");
    const codexSkillRoot = join(home, ".agents", "skills");
    const antigravitySkillRoot = join(home, ".gemini", "config", "skills");
    const realHomeBefore = await realHomeFingerprint();

    // An earlier install: the MCP launcher it wrote, and the retired skills in every location.
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, "archflow-mcp"), oldMcpLauncher(join(home, ".archflow", "bundle")));
    await chmod(join(bin, "archflow-mcp"), 0o755);
    // Claude Code: a current-style install whose owner manifest lists every retired file.
    const claudeOwned: string[] = ["archflow-init/SKILL.md"];
    for (const skill of RETIRED_SKILLS) claudeOwned.push(...await seedRetiredSkill(claudeSkillRoot, skill));
    await writeFile(join(claudeSkillRoot, ".archflow-installed"), `${claudeOwned.sort().join("\n")}\n`);
    // Codex: an install from before the owner manifest existed.
    for (const skill of RETIRED_SKILLS) await seedRetiredSkill(codexSkillRoot, skill);
    await mkdir(join(codexSkillRoot, "archflow-phase"), { recursive: true });
    await writeFile(join(codexSkillRoot, "archflow-phase", "SKILL.md"), skillFile("archflow-phase"));
    // Antigravity: an older manifest that predates some of the retired skills.
    const antigravityOwned: string[] = [];
    for (const skill of RETIRED_SKILLS) {
      const files = await seedRetiredSkill(antigravitySkillRoot, skill);
      if (skill !== "archflow-simple" && skill !== "archflow-upgrade" && skill !== "archflow-plan-t3") antigravityOwned.push(...files);
    }
    await writeFile(join(antigravitySkillRoot, ".archflow-installed"), `${antigravityOwned.sort().join("\n")}\n`);
    // A skill a person installed beside ArchFlow's is never touched.
    await mkdir(join(codexSkillRoot, "my-skill"), { recursive: true });
    await writeFile(join(codexSkillRoot, "my-skill", "SKILL.md"), skillFile("my-skill"));
    // The Antigravity registration an earlier init wrote, beside a server and a setting the person owns.
    const mcpConfig = join(home, ".gemini", "config", "mcp_config.json");
    const otherServer = { command: "/usr/local/bin/other-server", args: ["--stdio"], env: { TOKEN_FILE: "/tmp/token" } };
    await writeFile(mcpConfig, `${JSON.stringify({
      mcpServers: {
        archflow: { command: join(home, ".local", "bin", "archflow-mcp"), args: [], timeoutSeconds: 3600 },
        other: otherServer,
      },
      theme: "dark",
    }, null, 2)}\n`);
    await chmod(mcpConfig, 0o600);

    const installed = runInstaller(root, home, bin, undefined, {}, []);
    expect(installed.error).toBeUndefined();
    expect(installed.status, installed.stderr).toBe(0);

    // The MCP launcher the old installer wrote is gone; the local launcher is the only one.
    expect(await exists(join(bin, "archflow-mcp"))).toBe(false);
    expect(await readFile(join(bin, "archflow-local"), "utf8")).toContain("/dist/archflow-local.mjs");
    expect(installed.stdout).toContain(`Removed the retired archflow-mcp launcher from ${bin}/`);

    // Every retired skill directory is gone from all three locations; the surviving skills are installed.
    for (const skillRoot of [claudeSkillRoot, codexSkillRoot, antigravitySkillRoot]) {
      for (const skill of RETIRED_SKILLS) expect(await exists(join(skillRoot, skill)), `${skillRoot}/${skill}`).toBe(false);
      expect(await exists(join(skillRoot, "archflow-phase"))).toBe(false);
      expect((await readdir(skillRoot)).filter((name) => name.startsWith("archflow-")).sort())
        .toEqual(["archflow-compact", "archflow-constitution", "archflow-counter-review", "archflow-explore", "archflow-init", "archflow-run-forge"]);
      const manifest = await readFile(join(skillRoot, ".archflow-installed"), "utf8");
      for (const skill of RETIRED_SKILLS) expect(manifest).not.toContain(`${skill}/`);
    }
    expect(await readFile(join(codexSkillRoot, "my-skill", "SKILL.md"), "utf8")).toBe(skillFile("my-skill"));
    expect(installed.stdout).toContain(`Removed retired ArchFlow skills from ${codexSkillRoot}/: archflow-phase ${RETIRED_SKILLS.join(" ")}`);
    expect(installed.stdout).toContain(`Removed retired ArchFlow skills from ${antigravitySkillRoot}/: archflow-upgrade archflow-simple archflow-plan-t3`);

    // The Antigravity entry is removed and reported; the other server and setting are kept, as is the mode.
    expect(JSON.parse(await readFile(mcpConfig, "utf8"))).toEqual({ mcpServers: { other: otherServer }, theme: "dark" });
    expect((await stat(mcpConfig)).mode & 0o777).toBe(0o600);
    expect(installed.stdout).toContain(
      `Removed the retired "archflow" MCP server entry (command ${join(home, ".local", "bin", "archflow-mcp")}) from ${mcpConfig}`,
    );
    expect(installed.stderr).toBe("");

    // A second install finds nothing left to remove.
    const reinstalled = runInstaller(root, home, bin, undefined, {}, []);
    expect(reinstalled.status, reinstalled.stderr).toBe(0);
    expect(reinstalled.stdout).not.toContain("Removed");
    expect(reinstalled.stderr).toBe("");

    expect(await realHomeFingerprint()).toEqual(realHomeBefore);
  }, TEST_TIMEOUT_MS);

  it("keeps leftovers that are not provably ArchFlow's and says so", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    const realHomeBefore = await realHomeFingerprint();

    await mkdir(bin, { recursive: true });
    const foreignLauncher = "#!/bin/sh\nexec /opt/someone-else/archflow-mcp \"$@\"\n";
    await writeFile(join(bin, "archflow-mcp"), foreignLauncher);
    const claudeSkillRoot = join(home, ".claude", "skills");
    // A person's own skill under a retired name, and a retired directory without a SKILL.md.
    await mkdir(join(claudeSkillRoot, "archflow-design"), { recursive: true });
    await writeFile(join(claudeSkillRoot, "archflow-design", "SKILL.md"), skillFile("my-design-notes"));
    await mkdir(join(claudeSkillRoot, "archflow-status"), { recursive: true });
    await writeFile(join(claudeSkillRoot, "archflow-status", "notes.md"), "mine\n");
    // A manifest-owned file sits beside a file the person added: only the owned file goes.
    await mkdir(join(claudeSkillRoot, "archflow-prd"), { recursive: true });
    await writeFile(join(claudeSkillRoot, "archflow-prd", "SKILL.md"), skillFile("archflow-prd"));
    await writeFile(join(claudeSkillRoot, "archflow-prd", "my-notes.md"), "mine\n");
    await writeFile(join(claudeSkillRoot, ".archflow-installed"), "archflow-prd/SKILL.md\n");

    const installed = runInstaller(root, home, bin);
    expect(installed.error).toBeUndefined();
    expect(installed.status, installed.stderr).toBe(0);

    expect(await readFile(join(bin, "archflow-mcp"), "utf8")).toBe(foreignLauncher);
    expect(installed.stderr).toContain(`Kept ${join(bin, "archflow-mcp")}: it is not the archflow-mcp launcher an earlier ArchFlow install wrote.`);
    expect(installed.stdout).not.toContain("Removed the retired archflow-mcp launcher");

    expect(await readFile(join(claudeSkillRoot, "archflow-design", "SKILL.md"), "utf8")).toBe(skillFile("my-design-notes"));
    expect(installed.stderr).toContain(`Kept ${join(claudeSkillRoot, "archflow-design")}: its SKILL.md names "my-design-notes", not the retired ArchFlow skill archflow-design.`);
    expect(await readFile(join(claudeSkillRoot, "archflow-status", "notes.md"), "utf8")).toBe("mine\n");
    expect(installed.stderr).toContain(`Kept ${join(claudeSkillRoot, "archflow-status")}: it holds files but no SKILL.md naming the retired ArchFlow skill archflow-status, so they are not provably ArchFlow's.`);
    expect(await exists(join(claudeSkillRoot, "archflow-prd", "SKILL.md"))).toBe(false);
    expect(await readFile(join(claudeSkillRoot, "archflow-prd", "my-notes.md"), "utf8")).toBe("mine\n");
    expect(installed.stdout).not.toContain("Removed retired ArchFlow skills");

    expect(await realHomeFingerprint()).toEqual(realHomeBefore);
  }, TEST_TIMEOUT_MS);

  it("removes only a launcher of exactly the shape earlier installers wrote", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    await mkdir(bin, { recursive: true });
    // The old shape plus one extra line is no longer provably ArchFlow's.
    const edited = `${oldMcpLauncher("/opt/archflow/bundle")}echo edited\n`;
    await writeFile(join(bin, "archflow-mcp"), edited);
    const installed = runInstaller(root, home, bin);
    expect(installed.status, installed.stderr).toBe(0);
    expect(await readFile(join(bin, "archflow-mcp"), "utf8")).toBe(edited);
    expect(installed.stderr).toContain(`Kept ${join(bin, "archflow-mcp")}`);
  }, TEST_TIMEOUT_MS);

  it("never removes or writes anything through a symbolic link under a skills root", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    const skillRoot = join(home, ".claude", "skills");
    const outside = join(root, "dotfiles");
    const realHomeBefore = await realHomeFingerprint();

    // A retired skill and a surviving skill whose directories link to a checkout outside the skills root.
    await mkdir(join(outside, "archflow-prd", "references"), { recursive: true });
    await writeFile(join(outside, "archflow-prd", "SKILL.md"), skillFile("archflow-prd"));
    await writeFile(join(outside, "archflow-prd", "references", "guide.md"), "reference\n");
    await mkdir(join(outside, "archflow-init", "obsolete"), { recursive: true });
    await writeFile(join(outside, "archflow-init", "SKILL.md"), "my working copy\n");
    await writeFile(join(outside, "archflow-init", "obsolete", "old.md"), "old\n");
    await mkdir(skillRoot, { recursive: true });
    await symlink(join(outside, "archflow-prd"), join(skillRoot, "archflow-prd"));
    await symlink(join(outside, "archflow-init"), join(skillRoot, "archflow-init"));
    const sharedLink = join(skillRoot, "archflow-run", "shared", "REVIEW.md");
    await mkdir(dirname(sharedLink), { recursive: true });
    await symlink(join(outside, "archflow-init", "SKILL.md"), sharedLink);
    const sharedBlock = join(skillRoot, "archflow-compact", "shared");
    await mkdir(dirname(sharedBlock), { recursive: true });
    await writeFile(sharedBlock, "human-owned file\n");
    // The owner manifest lists dropped files behind entries that now block their paths.
    await writeFile(join(skillRoot, ".archflow-installed"), [
      "archflow-compact/shared/obsolete.md",
      "archflow-init/SKILL.md",
      "archflow-init/obsolete/old.md",
      "archflow-prd/SKILL.md",
      "archflow-prd/references/guide.md",
    ].join("\n") + "\n");
    const outsideBefore = await treeSnapshot(outside);

    const installed = runInstaller(root, home, bin);
    expect(installed.error).toBeUndefined();
    expect(installed.status, installed.stderr).toBe(0);

    expect(await treeSnapshot(outside)).toEqual(outsideBefore);
    expect((await lstat(join(skillRoot, "archflow-prd"))).isSymbolicLink()).toBe(true);
    expect((await lstat(join(skillRoot, "archflow-init"))).isSymbolicLink()).toBe(true);
    expect((await lstat(sharedLink)).isSymbolicLink()).toBe(true);
    expect(await readFile(sharedBlock, "utf8")).toBe("human-owned file\n");
    expect(installed.stderr).toContain(`Kept ${sharedBlock}: its file type blocks installing`);
    expect(installed.stderr).toContain(
      `Kept the files an earlier install put under ${join(skillRoot, "archflow-init")}: it is a symbolic link, so the installer does not remove anything through it.`,
    );
    expect(installed.stderr).toContain(
      `Kept the files an earlier install put under ${join(skillRoot, "archflow-prd")}: it is a symbolic link`,
    );
    expect(installed.stderr).toContain(
      `Kept ${join(skillRoot, "archflow-prd")}: it is a symbolic link, so the installer does not remove it or anything it points to.`,
    );
    expect(installed.stderr).toContain(
      `Skipped installing archflow-init into ${join(skillRoot, "archflow-init")}: it is a symbolic link`,
    );
    // The other skills install normally, and the owner manifest claims nothing behind the link.
    expect(await readFile(join(skillRoot, "archflow-run-forge", "SKILL.md"), "utf8"))
      .toBe(await readFile(join(root, "skills", "archflow-run-forge", "SKILL.md"), "utf8"));
    // The old archflow-run directory holds only the symbolic link and no pristine SKILL.md, so it is kept whole and reported once.
    expect((await lstat(sharedLink)).isSymbolicLink()).toBe(true);
    expect(installed.stderr).toContain(`Kept ${join(skillRoot, "archflow-run")}: an older or customized archflow-run skill is there`);
    const manifest = await readFile(join(skillRoot, ".archflow-installed"), "utf8");
    expect(manifest).not.toContain("archflow-init/");
    expect(manifest).not.toContain("archflow-compact/shared/");
    expect(manifest).toContain("archflow-compact/SKILL.md\n");
    expect(manifest).not.toContain("archflow-run/");
    expect(manifest).toContain("archflow-run-forge/shared/templates/PLAN.md\n");
    expect(manifest).toContain("archflow-run-forge/SKILL.md\n");
    expect(installed.stdout).toContain("Claude Code: /archflow-init, /archflow-constitution, /archflow-explore, /archflow-counter-review, /archflow-compact, /archflow-run-forge\n");

    expect(await realHomeFingerprint()).toEqual(realHomeBefore);
  }, TEST_TIMEOUT_MS);

  it("installs shared plan files from the canonical source when checkout links are flattened", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const source = join(root, "skills");
    const expanded = join(source, "archflow-run-forge", "shared");
    const compactExpanded = join(source, "archflow-compact", "shared");
    await rm(expanded);
    await rm(compactExpanded, { force: true, recursive: true });
    await mkdir(expanded);
    await writeFile(join(expanded, "REVIEW.md"), "stale expanded copy\n");
    await writeFile(join(expanded, "extra.md"), "unrelated copy-only file\n");
    await mkdir(compactExpanded, { recursive: true });
    await writeFile(join(compactExpanded, "COMPACT.md"), "stale expanded copy\n");
    await writeFile(join(compactExpanded, "extra.md"), "unrelated copy-only file\n");

    const installed = runInstaller(root, home, join(home, "bin"));
    expect(installed.status, installed.stderr).toBe(0);
    const skillRoot = join(home, ".claude", "skills");
    const manifest = (await readFile(join(skillRoot, ".archflow-installed"), "utf8")).split("\n");
    const reviewGuide = await readFile(join(root, "skill-resources", "arch-plan", "REVIEW.md"), "utf8");
    const compactGuide = await readFile(join(root, "skill-resources", "arch-plan", "COMPACT.md"), "utf8");
    for (const skill of ["archflow-run-forge", "archflow-compact"]) {
      const relative = join(skill, "shared", "REVIEW.md");
      expect(await readFile(join(skillRoot, relative), "utf8")).toBe(reviewGuide);
      expect(manifest.filter((path) => path === relative)).toHaveLength(1);
    }
    expect(await readFile(join(skillRoot, "archflow-compact", "shared", "COMPACT.md"), "utf8")).toBe(compactGuide);
    expect(await exists(join(skillRoot, "archflow-run-forge", "shared", "extra.md"))).toBe(false);
    expect(await exists(join(skillRoot, "archflow-compact", "shared", "extra.md"))).toBe(false);
  }, TEST_TIMEOUT_MS);

  describe.each([
    {
      name: "counter-review.sh",
      fixture: "archflow-run-forge-counter-review.sh",
      digest: "3d8c89323edd0b87f447a766a9035e7453489a2f671bd7c3a3ccfc944dadec58",
    },
    {
      name: "wait.sh",
      fixture: "archflow-run-forge-wait.sh",
      digest: "5d609c1964d3a1ec09359e1895b602a8f2ea26c885e844b3e71a436670bae407",
    },
  ])("retiring the forge $name script", ({ name, fixture, digest }) => {
    const RETIRED = join("archflow-run-forge", "scripts", name);
    // The last release that shipped the script, checked in so the test needs no branch history. install.sh
    // hard-codes the digest of these bytes as the unmodified copy it may remove.
    function shippedBytes(): Buffer {
      return readFileSync(join(repositoryRoot, "test", "fixtures", "install", fixture));
    }

    it("pins the fixture to the digest install.sh recognizes", () => {
      expect(createHash("sha256").update(shippedBytes()).digest("hex")).toBe(digest);
      expect(readFileSync(join(repositoryRoot, "install.sh"), "utf8")).toContain(`archflow-run-forge/scripts/${name}) expected=${digest}`);
    });

    /** An earlier install's ownership manifest naming the script, plus the script itself with the given bytes. */
    async function seedEarlierInstall(skillRoot: string, bytes: Buffer | string): Promise<void> {
      await mkdir(join(skillRoot, "archflow-run-forge", "scripts"), { recursive: true });
      await writeFile(join(skillRoot, RETIRED), bytes);
      await writeFile(join(skillRoot, ".archflow-installed"), `${RETIRED}\n`);
    }

    it("removes an unmodified installed copy on upgrade and keeps the scripts that remain", async () => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const skillRoot = join(home, ".claude", "skills");
      const realHomeBefore = await realHomeFingerprint();
      await seedEarlierInstall(skillRoot, shippedBytes());

      const installed = runInstaller(root, home, join(home, "bin"));
      expect(installed.status, installed.stderr).toBe(0);
      expect(await exists(join(skillRoot, RETIRED))).toBe(false);
      expect(installed.stderr).not.toContain(name);
      expect((await lstat(join(skillRoot, "archflow-run-forge", "scripts", "prepare-spawn.mjs"))).isFile()).toBe(true);
      expect(await readFile(join(skillRoot, ".archflow-installed"), "utf8")).not.toContain(name);
      expect(await realHomeFingerprint()).toEqual(realHomeBefore);
    }, TEST_TIMEOUT_MS);

    it("keeps an edited installed copy byte for byte and says so", async () => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const skillRoot = join(home, ".claude", "skills");
      const realHomeBefore = await realHomeFingerprint();
      const edited = `${shippedBytes().toString("utf8")}# my own tweak\n`;
      await seedEarlierInstall(skillRoot, edited);

      const installed = runInstaller(root, home, join(home, "bin"));
      expect(installed.status, installed.stderr).toBe(0);
      expect(await readFile(join(skillRoot, RETIRED), "utf8")).toBe(edited);
      expect(installed.stderr).toContain(`Kept ${join(skillRoot, RETIRED)}: it differs from the old shipped file.`);
      expect(installed.stderr.split("\n").filter((line) => line.includes(name))).toHaveLength(1);
      expect(await realHomeFingerprint()).toEqual(realHomeBefore);
    }, TEST_TIMEOUT_MS);

    it("keeps any other stale forge file it has no shipped digest for, and says so", async () => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const skillRoot = join(home, ".claude", "skills");
      const realHomeBefore = await realHomeFingerprint();
      const stale = join("archflow-run-forge", "scripts", "retired-helper.sh");
      await mkdir(join(skillRoot, "archflow-run-forge", "scripts"), { recursive: true });
      await writeFile(join(skillRoot, stale), "#!/bin/sh\n# edited by hand\n");
      await writeFile(join(skillRoot, ".archflow-installed"), `${stale}\n`);

      const installed = runInstaller(root, home, join(home, "bin"));
      expect(installed.status, installed.stderr).toBe(0);
      expect(await readFile(join(skillRoot, stale), "utf8")).toBe("#!/bin/sh\n# edited by hand\n");
      expect(installed.stderr).toContain(`Kept ${join(skillRoot, stale)}: it differs from the old shipped file.`);
      expect(await realHomeFingerprint()).toEqual(realHomeBefore);
    }, TEST_TIMEOUT_MS);

    it("does not remove through a symbolic link", async () => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const skillRoot = join(home, ".claude", "skills");
      const realHomeBefore = await realHomeFingerprint();
      const outside = join(root, "dotfiles", name);
      await mkdir(dirname(outside), { recursive: true });
      await writeFile(outside, shippedBytes());
      await mkdir(join(skillRoot, "archflow-run-forge", "scripts"), { recursive: true });
      await symlink(outside, join(skillRoot, RETIRED));
      await writeFile(join(skillRoot, ".archflow-installed"), `${RETIRED}\n`);

      const installed = runInstaller(root, home, join(home, "bin"));
      expect(installed.status, installed.stderr).toBe(0);
      expect((await lstat(join(skillRoot, RETIRED))).isSymbolicLink()).toBe(true);
      expect(await readFile(outside)).toEqual(shippedBytes());
      expect(installed.stderr).toContain(`put under ${join(skillRoot, RETIRED)}: it is a symbolic link`);
      expect(await realHomeFingerprint()).toEqual(realHomeBefore);
    }, TEST_TIMEOUT_MS);
  });

  describe("retiring the former archflow-run skill", () => {
    // The commit before the Archforge cutover: the skill's own files, and the shared resources the installer copied into it.
    const LEGACY_COMMIT = "3d81296";
    const LEGACY_SKILL_FILES = ["SKILL.md", "PLANNING.md", "PROTOCOL.md", "scripts/context.sh", "scripts/counter-review.sh", "scripts/wait.sh"];
    const LEGACY_SHARED_FILES = [
      "COMPACT.md", "REVIEW.md", "WORKTREES.md", "scripts/cleanup.sh", "templates/.gitignore", "templates/DEFERRED.md", "templates/HISTORY.md",
      "templates/MILESTONE.md", "templates/PLAN.md", "templates/PROGRESS.md", "templates/agents/implementer.md", "templates/agents/reviewer.md",
    ];
    const LEGACY_PATHS = [...LEGACY_SKILL_FILES, ...LEGACY_SHARED_FILES.map((file) => `shared/${file}`)];

    function legacyBytes(relative: string): Buffer {
      const source = relative.startsWith("shared/") ? `skill-resources/arch-plan/${relative.slice("shared/".length)}` : `skills/archflow-run/${relative}`;
      const shown = spawnSync("git", ["show", `${LEGACY_COMMIT}:${source}`], { cwd: repositoryRoot, maxBuffer: 16 * 1024 * 1024 });
      expect(shown.status, `git show ${LEGACY_COMMIT}:${source} (the history this test needs): ${String(shown.stderr)}`).toBe(0);
      return shown.stdout;
    }

    /** Lays out an old archflow-run install under `directory`: every shipped file with its shipped bytes. */
    async function seedLegacyLayout(directory: string): Promise<void> {
      for (const relative of LEGACY_PATHS) {
        await mkdir(dirname(join(directory, relative)), { recursive: true });
        await writeFile(join(directory, relative), legacyBytes(relative));
      }
    }

    async function seedLegacyManifest(skillRoot: string): Promise<void> {
      await mkdir(skillRoot, { recursive: true });
      await writeFile(join(skillRoot, ".archflow-installed"), LEGACY_PATHS.map((relative) => `archflow-run/${relative}\n`).join(""));
    }

    it.each([true, false])("removes a pristine old archflow-run layout cleanly (ownership manifest: %s)", async (withManifest) => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const skillRoot = join(home, ".claude", "skills");
      const realHomeBefore = await realHomeFingerprint();
      await seedLegacyLayout(join(skillRoot, "archflow-run"));
      if (withManifest) await seedLegacyManifest(skillRoot);

      const installed = runInstaller(root, home, join(home, "bin"));
      expect(installed.status, installed.stderr).toBe(0);

      expect(await exists(join(skillRoot, "archflow-run"))).toBe(false);
      expect(installed.stderr).not.toContain("Kept");
      expect(await readFile(join(skillRoot, "archflow-run-forge", "SKILL.md"), "utf8"))
        .toBe(await readFile(join(root, "skills", "archflow-run-forge", "SKILL.md"), "utf8"));
      expect(await readFile(join(skillRoot, ".archflow-installed"), "utf8")).not.toContain("archflow-run/");
      expect(await realHomeFingerprint()).toEqual(realHomeBefore);
    }, TEST_TIMEOUT_MS);

    it.each([true, false])("keeps a customized shipped file and an untracked user file byte for byte and reports them (ownership manifest: %s)", async (withManifest) => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const skillRoot = join(home, ".claude", "skills");
      const old = join(skillRoot, "archflow-run");
      const realHomeBefore = await realHomeFingerprint();
      await seedLegacyLayout(old);
      await writeFile(join(old, "PROTOCOL.md"), "my customized protocol\n");
      await writeFile(join(old, "shared", "templates", "PLAN.md"), "my customized plan template\n");
      await writeFile(join(old, "my-notes.md"), "my own notes\n");
      await writeFile(join(old, "shared", "templates", "agents", "my-agent.md"), "my own agent\n");
      if (withManifest) await seedLegacyManifest(skillRoot);

      const installed = runInstaller(root, home, join(home, "bin"));
      expect(installed.status, installed.stderr).toBe(0);

      const kept = ["PROTOCOL.md", "my-notes.md", "shared/templates/PLAN.md", "shared/templates/agents/my-agent.md"];
      const remaining = (await readdir(old, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(old.length + 1))
        .sort();
      expect(remaining).toEqual(kept);
      expect(await readFile(join(old, "PROTOCOL.md"), "utf8")).toBe("my customized protocol\n");
      expect(await readFile(join(old, "shared", "templates", "PLAN.md"), "utf8")).toBe("my customized plan template\n");
      expect(await readFile(join(old, "my-notes.md"), "utf8")).toBe("my own notes\n");
      expect(await readFile(join(old, "shared", "templates", "agents", "my-agent.md"), "utf8")).toBe("my own agent\n");
      // Unmodified shipped files and the directories they leave empty are gone.
      expect(await exists(join(old, "SKILL.md"))).toBe(false);
      expect(await exists(join(old, "scripts"))).toBe(false);
      expect(installed.stderr).toContain(`Kept ${join(old, "PROTOCOL.md")}: it differs from the old shipped file.`);
      expect(installed.stderr).toContain(`Kept ${join(old, "shared", "templates", "PLAN.md")}: it differs from the old shipped file.`);
      expect(installed.stderr).toContain(`Kept ${old}: it still holds files that are not unmodified files of the retired ArchFlow skill.`);
      for (const line of installed.stderr.split("\n").filter((entry) => entry.startsWith("Kept "))) {
        expect(installed.stderr.split("\n").filter((entry) => entry === line), line).toHaveLength(1);
      }
      expect(installed.stdout).not.toContain("Removed the retired ArchFlow skill archflow-run");
      expect(await readFile(join(skillRoot, ".archflow-installed"), "utf8")).not.toContain("archflow-run/");
      expect(await realHomeFingerprint()).toEqual(realHomeBefore);
    }, TEST_TIMEOUT_MS);

    it.each([
      ["an older release", async (old: string) => writeFile(join(old, "SKILL.md"), "an older archflow-run skill\n")],
      ["a customized one", async (old: string) => writeFile(join(old, "SKILL.md"), `${legacyBytes("SKILL.md")}my addition\n`)],
      ["a missing one", async (old: string) => rm(join(old, "SKILL.md"))],
      ["a symbolic link", async (old: string) => {
        await rm(join(old, "SKILL.md"));
        await symlink(join(old, "PLANNING.md"), join(old, "SKILL.md"));
      }],
    ])("leaves the whole directory alone and says so once when SKILL.md is %s", async (_name, changeSkill) => {
      for (const withManifest of [true, false]) {
        const root = await checkoutCopy();
        const home = join(root, "home");
        const skillRoot = join(home, ".claude", "skills");
        const old = join(skillRoot, "archflow-run");
        const realHomeBefore = await realHomeFingerprint();
        // Every other file is an unmodified shipped file, as in an install made before the last release.
        await seedLegacyLayout(old);
        await changeSkill(old);
        if (withManifest) await seedLegacyManifest(skillRoot);
        const before = await treeSnapshot(old);

        const installed = runInstaller(root, home, join(home, "bin"), undefined, {}, ["--claude"]);
        expect(installed.status, installed.stderr).toBe(0);

        expect(await treeSnapshot(old)).toEqual(before);
        const keptLines = installed.stderr.split("\n").filter((line) => line.startsWith("Kept "));
        expect(keptLines).toEqual([`Kept ${old}: an older or customized archflow-run skill is there, so the installer left the whole directory in place.`]);
        expect(installed.stdout).not.toContain("Removed the retired ArchFlow skill archflow-run");
        expect(await realHomeFingerprint()).toEqual(realHomeBefore);
      }
    }, TEST_TIMEOUT_MS);

    it.each([true, false])("never removes or writes through symbolic links (ownership manifest: %s)", async (withManifest) => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const skillRoot = join(home, ".claude", "skills");
      const old = join(skillRoot, "archflow-run");
      const linkedRoot = join(home, ".agents", "skills");
      const outside = join(root, "dotfiles");
      const realHomeBefore = await realHomeFingerprint();
      // A real old layout whose shared/ directory is a link to a checkout outside the skills root.
      await seedLegacyLayout(join(outside, "checkout"));
      await seedLegacyLayout(old);
      await rm(join(old, "shared"), { recursive: true });
      await symlink(join(outside, "checkout", "shared"), join(old, "shared"));
      // A second client whose whole archflow-run directory is a link.
      await mkdir(linkedRoot, { recursive: true });
      await symlink(join(outside, "checkout"), join(linkedRoot, "archflow-run"));
      if (withManifest) {
        await seedLegacyManifest(skillRoot);
        await seedLegacyManifest(linkedRoot);
      }
      const outsideBefore = await treeSnapshot(outside);

      const installed = runInstaller(root, home, join(home, "bin"), undefined, {}, ["--claude"]);
      expect(installed.status, installed.stderr).toBe(0);
      const installedCodex = runInstaller(root, home, join(home, "bin"), undefined, {}, ["--codex"]);
      expect(installedCodex.status, installedCodex.stderr).toBe(0);

      expect(await treeSnapshot(outside)).toEqual(outsideBefore);
      expect((await lstat(join(old, "shared"))).isSymbolicLink()).toBe(true);
      expect((await lstat(join(linkedRoot, "archflow-run"))).isSymbolicLink()).toBe(true);
      // One line for the linked directory, however many legacy files lie behind it.
      expect(installed.stderr.split("\n").filter((line) => line.includes(`${join(old, "shared")}: it is a symbolic link`))).toHaveLength(1);
      expect(installedCodex.stderr).toContain(`${join(linkedRoot, "archflow-run")}: it is a symbolic link`);
      // The real files beside the link were unmodified shipped files and are retired.
      expect(await exists(join(old, "SKILL.md"))).toBe(false);
      expect(await exists(join(old, "PROTOCOL.md"))).toBe(false);
      expect(await exists(join(old, "scripts"))).toBe(false);
      expect(await realHomeFingerprint()).toEqual(realHomeBefore);
    }, TEST_TIMEOUT_MS);
  });

  describe("Antigravity registration cleanup", () => {
    async function installWithConfig(seed: (path: string) => Promise<void>) {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const bin = join(home, "bin");
      const path = join(home, ".gemini", "config", "mcp_config.json");
      await mkdir(dirname(path), { recursive: true });
      await seed(path);
      const installed = runInstaller(root, home, bin, undefined, {}, ["--antigravity"]);
      expect(installed.error).toBeUndefined();
      expect(installed.status, installed.stderr).toBe(0);
      return { root, path, installed };
    }

    it("keeps a foreign archflow entry byte for byte", async () => {
      const source = `${JSON.stringify({ mcpServers: { archflow: { command: "/opt/tools/my-archflow-server", args: [] } } }, null, 2)}\n`;
      const { path, installed } = await installWithConfig((target) => writeFile(target, source));
      expect(await readFile(path, "utf8")).toBe(source);
      expect(installed.stderr).toContain(`Kept the "archflow" MCP server entry in ${path}: its command is not the archflow-mcp launcher ArchFlow registered.`);
      expect(installed.stdout).not.toContain("MCP server entry");
    }, TEST_TIMEOUT_MS);

    it("leaves an empty server map when the ArchFlow entry was the only content", async () => {
      const { path, installed } = await installWithConfig((target) => writeFile(target, `${JSON.stringify({
        mcpServers: { archflow: { command: "archflow-mcp", args: [], timeoutSeconds: 3600 } },
      }, null, 2)}\n`));
      expect(await readFile(path, "utf8")).toBe(`${JSON.stringify({ mcpServers: {} }, null, 2)}\n`);
      expect(installed.stdout).toContain(`Removed the retired "archflow" MCP server entry (command archflow-mcp) from ${path}`);
    }, TEST_TIMEOUT_MS);

    it("leaves invalid JSON alone and warns", async () => {
      const source = "{ \"mcpServers\": { \"archflow\": { \"command\": \"archflow-mcp\" } ";
      const { path, installed } = await installWithConfig((target) => writeFile(target, source));
      expect(await readFile(path, "utf8")).toBe(source);
      expect(installed.stderr).toContain(`Left ${path} alone: it is not valid JSON.`);
    }, TEST_TIMEOUT_MS);

    it("does not follow a symlinked config file", async () => {
      const source = `${JSON.stringify({ mcpServers: { archflow: { command: "archflow-mcp", args: [] } } }, null, 2)}\n`;
      let target = "";
      const { path, installed } = await installWithConfig(async (link) => {
        target = join(dirname(dirname(dirname(link))), "dotfiles-mcp_config.json");
        await writeFile(target, source);
        await symlink(target, link);
      });
      expect((await lstat(path)).isSymbolicLink()).toBe(true);
      expect(await readFile(target, "utf8")).toBe(source);
      expect(installed.stderr).toContain(`Left ${path} alone: it is a symbolic link.`);
    }, TEST_TIMEOUT_MS);

    it.skipIf(process.getuid?.() === 0)("leaves an unreadable config alone, warns, and still finishes the install", async () => {
      const source = `${JSON.stringify({ mcpServers: { archflow: { command: "archflow-mcp", args: [] } } }, null, 2)}\n`;
      const root = await checkoutCopy();
      const home = join(root, "home");
      const bin = join(home, "bin");
      const path = join(home, ".gemini", "config", "mcp_config.json");
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, source);
      await chmod(path, 0o000);
      const installed = runInstaller(root, home, bin, undefined, {}, ["--agy"]);
      expect(installed.error).toBeUndefined();
      expect(installed.status, installed.stderr).toBe(0);
      expect((await stat(path)).mode & 0o777).toBe(0o000);
      await chmod(path, 0o600);
      expect(await readFile(path, "utf8")).toBe(source);
      expect(installed.stderr).toContain(`Left ${path} alone: EACCES`);
      expect(installed.stderr).toContain("Remove its \"archflow\" MCP server entry by hand if it runs archflow-mcp.");
      expect(installed.stderr).not.toContain("    at ");
      expect((await readdir(dirname(path))).sort()).toEqual(["mcp_config.json", "skills"]);
      expect(installed.stdout).toContain(`ArchFlow bundle installed to ${join(home, "archflow-home", "bundle")}/`);
      expect(installed.stdout).toContain("Antigravity: /archflow-init, /archflow-constitution, /archflow-explore, /archflow-counter-review, /archflow-compact, /archflow-run-forge\n");
    }, TEST_TIMEOUT_MS);

    it("is not touched by an install that does not target Antigravity", async () => {
      const root = await checkoutCopy();
      const home = join(root, "home");
      const bin = join(home, "bin");
      const path = join(home, ".gemini", "config", "mcp_config.json");
      const source = `${JSON.stringify({ mcpServers: { archflow: { command: "archflow-mcp", args: [] } } }, null, 2)}\n`;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, source);
      const installed = runInstaller(root, home, bin, undefined, {}, ["--claude"]);
      expect(installed.status, installed.stderr).toBe(0);
      expect(await readFile(path, "utf8")).toBe(source);
    }, TEST_TIMEOUT_MS);
  });

  it("installs a verified offline bundle and prunes only previously owned skill files", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    const skillRoot = join(home, ".claude", "skills");
    await mkdir(join(skillRoot, "unrelated"), { recursive: true });
    await mkdir(join(skillRoot, "archflow-status"), { recursive: true });
    await writeFile(join(skillRoot, "unrelated", "SKILL.md"), "human-owned\n");
    await writeFile(join(skillRoot, "archflow-status", "obsolete.md"), "obsolete\n");
    const existing = join(skillRoot, "archflow-compact", "SKILL.md");
    await mkdir(dirname(existing), { recursive: true });
    await writeFile(existing, "human-owned skill\n");
    const oldT3Skill = join(skillRoot, "arch-plan-t3");
    await mkdir(join(oldT3Skill, "shared", "templates"), { recursive: true });
    await writeFile(join(oldT3Skill, "SKILL.md"), "---\nname: arch-plan-t3\n---\nCustomized T3 skill.\n");
    await writeFile(join(oldT3Skill, "shared", "templates", ".gitignore"), "/packets/\n/worktrees/\n");
    await writeFile(join(oldT3Skill, "notes.md"), "human-owned T3 notes\n");
    await writeFile(join(skillRoot, ".archflow-installed"), [
      "archflow-status/obsolete.md", "arch-plan-t3/SKILL.md", "arch-plan-t3/shared/templates/.gitignore",
    ].join("\n") + "\n");

    const installed = runInstaller(root, home, bin);
    expect(installed.error).toBeUndefined();
    expect(installed.status, installed.stderr).toBe(0);
    expect(await readFile(join(skillRoot, "unrelated", "SKILL.md"), "utf8")).toBe("human-owned\n");
    await expect(readFile(join(skillRoot, "archflow-status", "obsolete.md"))).rejects.toMatchObject({ code: "ENOENT" });
    // The directory the pruned file left empty goes with it.
    expect(await exists(join(skillRoot, "archflow-status"))).toBe(false);
    expect(await readFile(existing, "utf8")).toBe("human-owned skill\n");
    expect(await readFile(join(oldT3Skill, "shared", "templates", ".gitignore"), "utf8"))
      .toBe("/packets/\n/worktrees/\n");
    expect(await readFile(join(oldT3Skill, "SKILL.md"), "utf8")).toContain("Customized T3 skill.\n");
    expect(await readFile(join(oldT3Skill, "notes.md"), "utf8")).toBe("human-owned T3 notes\n");
    expect(installed.stderr).toContain(`Kept the former T3 skill at ${oldT3Skill} and its supporting files`);
    expect(await readFile(join(skillRoot, ".archflow-installed"), "utf8")).not.toContain("arch-plan-t3/");
    expect(await readFile(join(skillRoot, ".archflow-installed"), "utf8")).not.toContain("archflow-compact/SKILL.md");
    expect(await readFile(join(home, "archflow-home", "bundle", "assets", "config.template.yaml"), "utf8"))
      .toBe(await readFile(join(root, "assets", "config.template.yaml"), "utf8"));
    expect(await readFile(join(home, "archflow-home", "bundle", "assets", "archflow.gitignore"), "utf8"))
      .toBe("/runtime/\n");

    // The bundle holds exactly the runtime assets the release manifest lists, nothing else from assets/.
    const manifest = JSON.parse(await readFile(join(root, "dist", "manifest.json"), "utf8")) as { runtime_assets: Array<{ path: string }> };
    const bundledAssets = (await readdir(join(home, "archflow-home", "bundle", "assets"), { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(join(home, "archflow-home", "bundle").length + 1))
      .sort();
    expect(bundledAssets).toEqual(manifest.runtime_assets.map((record) => record.path).sort());
    expect(bundledAssets).not.toContain("assets/review-inputs.yaml");
    expect(bundledAssets).not.toContain("assets/rubrics/README.md");

    // The installer writes exactly one launcher, for the local CLI.
    const launcher = await readFile(join(bin, "archflow-local"), "utf8");
    expect(launcher).toBe(`#!/bin/sh\nexec node "${join(home, "archflow-home", "bundle")}/dist/archflow-local.mjs" "$@"\n`);
    await expect(readFile(join(bin, "archflow-mcp"))).rejects.toMatchObject({ code: "ENOENT" });

    git(root, "-c", "init.defaultBranch=main", "init", "-q");
    await installFakeHosts(bin);
    const hostEnvironment = {
      ...process.env,
      HOME: home,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    };
    const initialized = await runInputFreeInit(join(bin, "archflow-local"), root, hostEnvironment);
    expect(initialized.code, initialized.stderr).toBe(0);
    const report = JSON.parse(initialized.stdout) as {
      ok: boolean;
      value: { creates_commit: boolean; assets: { created: string[]; runtime_gitignore: string } };
    };
    expect(report).toMatchObject({ ok: true, value: { creates_commit: false, assets: { runtime_gitignore: "created" } } });
    expect(report.value.assets.created).toEqual(expect.arrayContaining([
      ".archflow/.gitignore",
      ".archflow/config.yaml",
      ".archflow/constitution/README.md",
      ".archflow/constitution/custom/README.md",
    ]));
    expect(report.value).not.toHaveProperty("creates_task_state");

    // Init scaffolds policy from the installed bundle and registers no MCP server anywhere.
    expect(await readFile(join(root, ".archflow", "config.yaml"), "utf8"))
      .toBe(await readFile(join(home, "archflow-home", "bundle", "assets", "config.template.yaml"), "utf8"));
    expect(await readFile(join(root, ".archflow", ".gitignore"), "utf8")).toBe("/runtime/\n");
    for (const absent of [join(root, ".archflow", "workflow.yaml"), join(root, ".mcp.json"), join(root, ".codex", "config.toml")]) {
      await expect(readFile(absent)).rejects.toMatchObject({ code: "ENOENT" });
    }
    git(root, "add", "--", ".archflow/.gitignore", ".archflow/constitution", ".archflow/config.yaml");
    git(root, "commit", "-q", "-m", "approve policy");

    // The committed policy is portable: no machine-local install path leaks into it.
    const portable = [
      await readFile(join(root, ".archflow", "config.yaml"), "utf8"),
      await readFile(join(root, ".archflow", ".gitignore"), "utf8"),
      initialized.stdout,
    ].join("\n");
    expect(portable).not.toContain(home);
    expect(portable).not.toContain(join(home, "archflow-home"));
  }, TEST_TIMEOUT_MS);

  it("rejects a mutated runtime asset before copying it", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    await writeFile(join(root, "assets", "archflow.gitignore"), "mutated\n");
    const installed = runInstaller(root, home, bin);
    expect(installed.status).toBe(1);
    expect(installed.stderr).toContain("payload verification failed for assets/archflow.gitignore");
  }, TEST_TIMEOUT_MS);

  it("prints the exact PATH export and fails when launchers are not resolvable", async () => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "not-on-path");
    const installed = runInstaller(root, home, bin, process.env.PATH ?? "");
    expect(installed.status).toBe(1);
    expect(installed.stderr).toContain(`export PATH="${bin}:$PATH"`);
  }, TEST_TIMEOUT_MS);

  it.each(["23.99.0", "24.14.0"])("rejects unsupported Node %s before installation", async (version) => {
    const root = await checkoutCopy();
    const home = join(root, "home");
    const bin = join(home, "bin");
    await mkdir(bin, { recursive: true });
    const fakeNode = join(bin, "node");
    const fakeNodeProgram = join(bin, "fake-node.cjs");
    await writeFile(fakeNodeProgram, `Object.defineProperty(process.versions, "node", { value: process.env.FAKE_NODE_VERSION });\nif (process.argv[2] !== "-e") process.exit(92);\nconst source = process.argv[3];\nprocess.argv = [process.argv[0], ...process.argv.slice(4)];\neval(source);\n`);
    await writeFile(fakeNode, `#!/bin/sh\nexec "${process.execPath}" "${fakeNodeProgram}" "$@"\n`);
    await chmod(fakeNode, 0o755);
    const installed = runInstaller(
      root,
      home,
      bin,
      `${bin}${delimiter}${process.env.PATH ?? ""}`,
      { FAKE_NODE_VERSION: version },
    );
    expect(installed.status).toBe(1);
    expect(installed.stderr).toContain(`ArchFlow requires Node ^24.15.0; observed ${version}.`);
  }, TEST_TIMEOUT_MS);
});
