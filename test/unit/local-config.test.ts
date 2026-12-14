import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { parseConstitutionRuleFiles } from "../../src/contracts/constitution.js";
import { assetRoot } from "../../src/init/assets.js";
import { loadConstitutionFiles } from "../../src/policy/files.js";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { FORGE_RUN_ROLES } from "../../src/contracts/config.js";
import { runLocalConfig, type LocalConfigReport } from "../../src/local/config.js";
import { parseConfigYaml } from "../../src/contracts/config.js";

const roots: string[] = [];
const gitEnv = {
  ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
};
const git = (root: string, ...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", env: gitEnv }).trim();

async function repo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "archflow-local-config-"));
  roots.push(root);
  git(root, "init", "-q");
  await writeFile(join(root, "app.txt"), "x\n");
  git(root, "add", "."); git(root, "commit", "-qm", "base");
  return root;
}
async function put(root: string, path: string, text: string) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}
const config = (extra: string, approval = "approval_rules:\n  subjects: []\n  content:\n    - paths: [\"db/**\"]\n") =>
  `schema_version: "1"\n${approval}${extra}`;

async function ok(root: string, input: Partial<Parameters<typeof runLocalConfig>[0]> = {}): Promise<LocalConfigReport> {
  const result = await runLocalConfig({ working_directory: root, ...input });
  if (!result.ok) throw new Error(`expected ok: ${JSON.stringify(result.error)}`);
  return result.value;
}
async function failure(root: string, input: Partial<Parameters<typeof runLocalConfig>[0]> = {}) {
  const result = await runLocalConfig({ working_directory: root, ...input });
  if (result.ok) throw new Error("expected failure");
  return result.error;
}
const issuesOf = (error: { diagnostic: { parameters: Record<string, unknown> } }) => (error.diagnostic.parameters.issues ?? []) as string[];

afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe("archflow-local config run resolution", () => {
  it("falls back to the bundled template when the repository has no config", async () => {
    const template = parseConfigYaml(await readFile(new URL("../../assets/config.template.yaml", import.meta.url), "utf8"));
    const report = await ok(await repo());
    expect(report).toMatchObject({ schema_version: "1", config_source: "template-default", run_source: "template-default" });
    expect(Object.keys(report.run.roles).sort()).toEqual([...FORGE_RUN_ROLES].sort());
    expect(report.run).toEqual(template.run);
    expect(report.approval_rules).toEqual(template.approval_rules);
    expect(report.live).toEqual({ source: "template-default", ref: "origin/main", prototype_paths: [] });
    expect(report.constitution.source).toBe("template-default");
    expect(report.rubrics.plan.endsWith("rubrics/simple-plan.yaml")).toBe(true);
    expect(report.approval_triggers).toBeNull();
  });

  it("uses the template run when run: is missing, keeping the repository approval rules", async () => {
    const missing = await repo();
    await put(missing, ".archflow/config.yaml", config(""));
    const template = parseConfigYaml(await readFile(new URL("../../assets/config.template.yaml", import.meta.url), "utf8"));
    const report = await ok(missing);
    expect(report).toMatchObject({ config_source: "repo", run_source: "template-default" });
    expect(report.run).toEqual(template.run);
    expect(report.approval_rules).toEqual({ subjects: [], content: [{ paths: ["db/**"] }] });
  });

  it("reports the repository's live section whole, and refuses a ref git could read as an option", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", config("live:\n  ref: release/1.x\n  prototype_paths: [\"src/next/**\"]\n"));
    expect((await ok(root)).live).toEqual({ source: "repo", ref: "release/1.x", prototype_paths: ["src/next/**"] });
    await put(root, ".archflow/config.yaml", config("live:\n  ref: v2.0.0\n"));
    expect((await ok(root)).live).toEqual({ source: "repo", ref: "v2.0.0", prototype_paths: [] });
    for (const ref of ["--output=/tmp/x", "origin main"]) {
      await put(root, ".archflow/config.yaml", config(`live:\n  ref: "${ref}"\n`));
      expect(issuesOf(await failure(root)).join(" ")).toContain("live.ref");
    }
  });

  it("refuses a config with retired keys or the retired run map, naming init --force", async () => {
    for (const extra of ["roles:\n  counter-reviewer: { model: m, effort: high }\n", "run:\n  designer: { model: d, effort: high }\n  implementer: { model: i, effort: high }\n"]) {
      const root = await repo();
      await put(root, ".archflow/config.yaml", config(extra));
      const error = await failure(root);
      expect(error.code).toBe("CONFIG_INVALID");
      expect(issuesOf(error).join(" ")).toContain("init --force");
    }
  });

  it("merges a partial forge run over the template defaults", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", config([
      "run:", "  roles:", "    deferral: { cli: claude, model: custom-model, effort: low }",
      "  compaction:", "    default: { max_tokens: 1000 }", "    models:", "      custom-model: { max_percent: 50 }",
    ].join("\n") + "\n"));
    const report = await ok(root);
    expect(report.run_source).toBe("repo");
    expect(report.run.roles.deferral).toEqual({ cli: "claude", model: "custom-model", effort: "low" });
    expect(report.run.roles.orchestrator).toMatchObject({ model: "claude-opus-5-5" });
    expect(report.run.compaction.default).toEqual({ max_tokens: 1000 });
    expect(Object.keys(report.run.compaction.models ?? {}).sort()).toEqual(["claude-opus-5-5", "custom-model", "gemini-4-neon", "gpt-6.2-sol", "gpt-6.3-astra"]);
  });

  it("fails closed on an invalid existing config, a symlinked config, and invalid constitution rules", async () => {
    const invalid = await repo();
    await put(invalid, ".archflow/config.yaml", "schema_version: \"1\"\nrun:\n  roles:\n    implementer: { provider: x, cli: claude, model: m, effort: high }\n");
    expect((await failure(invalid)).code).toBe("CONFIG_INVALID");

    const linked = await repo();
    await put(linked, "real.yaml", config(""));
    await mkdir(join(linked, ".archflow"));
    await symlink(join(linked, "real.yaml"), join(linked, ".archflow/config.yaml"));
    expect((await failure(linked)).code).toBe("CONFIG_INVALID");

    const rules = await repo();
    await put(rules, ".archflow/constitution/default/00-a.md", "---\nid: a\nversion: 1\nstatus: bogus\n---\ntext\n");
    expect((await failure(rules)).code).toBe("CONFIG_INVALID");
    const mixed = await repo();
    await put(mixed, ".archflow/constitution/00-a.md", "---\nid: a\nversion: 1\nstatus: active\n---\ntext\n");
    await put(mixed, ".archflow/constitution/default/10-b.md", "---\nid: b\nversion: 1\nstatus: active\n---\ntext\n");
    expect((await failure(mixed)).code).toBe("CONFIG_INVALID");
  });
});

describe("archflow-local config failure reporting", () => {
  it("reports a config that is not UTF-8 as CONFIG_INVALID, not as a bad argument", async () => {
    const root = await repo();
    await mkdir(join(root, ".archflow"));
    await writeFile(join(root, ".archflow/config.yaml"), Buffer.from([0x73, 0xff, 0xfe, 0x0a]));
    expect((await failure(root)).code).toBe("CONFIG_INVALID");
    const rules = await repo();
    await put(rules, ".archflow/constitution/default/00-a.md", "x");
    await writeFile(join(rules, ".archflow/constitution/default/00-a.md"), Buffer.from([0xff, 0xfe]));
    expect((await failure(rules)).code).toBe("CONFIG_INVALID");
  });

  it("keeps the refusal reason when a rule file or the constitution directory is a symlink", async () => {
    const dir = await repo();
    await put(dir, "real/00-a.md", "---\nid: a\nversion: 1\nstatus: active\n---\ntext\n");
    await mkdir(join(dir, ".archflow"));
    await symlink(join(dir, "real"), join(dir, ".archflow/constitution"));
    const linkedDirectory = await failure(dir);
    expect(linkedDirectory.code).toBe("CONFIG_INVALID");
    expect(issuesOf(linkedDirectory).join(" ")).toMatch(/symlink|regular/iu);
    const root = await repo();
    await put(root, "elsewhere.md", "---\nid: a\nversion: 1\nstatus: active\n---\ntext\n");
    await mkdir(join(root, ".archflow/constitution/default"), { recursive: true });
    await symlink(join(root, "elsewhere.md"), join(root, ".archflow/constitution/default/00-a.md"));
    const error = await failure(root);
    expect(error.code).toBe("CONFIG_INVALID");
    expect(issuesOf(error).join(" ")).toMatch(/symlink|regular/iu);
  });

  it("falls back to the bundled defaults only when the directory is not a git repository", async () => {
    const plain = await mkdtemp(join(tmpdir(), "archflow-local-config-plain-"));
    roots.push(plain);
    const report = await ok(plain);
    expect(report.repository_root).toBe(plain);
    expect(report.config_source).toBe("template-default");
  });

  it("fails closed when an inherited GIT_DIR points at missing repository metadata", async () => {
    const plain = await mkdtemp(join(tmpdir(), "archflow-local-config-plain-"));
    roots.push(plain);
    const saved = process.env.GIT_DIR;
    process.env.GIT_DIR = join(plain, "no-such-git-dir");
    try {
      const error = await failure(plain);
      expect(error.code).toBe("CONFIG_INVALID");
      expect(issuesOf(error).join(" ")).toContain("repository");
    } finally {
      if (saved === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = saved;
    }
  });

  it("fails closed when git cannot discover the repository for another reason", async () => {
    const root = await repo();
    await rm(join(root, ".git"), { recursive: true });
    await writeFile(join(root, ".git"), "this is not a gitfile\n");
    const error = await failure(root);
    expect(error.code).toBe("CONFIG_INVALID");
    expect(issuesOf(error).join(" ")).toContain("repository");
  });
});

describe("archflow-local config reviewer-family policy", () => {
  const step = (cli: string) => `{ cli: ${cli}, model: m, effort: high }`;
  const withRoles = (lines: string[]) => config(`run:\n  roles:\n${lines.map((line) => `    ${line}`).join("\n")}\n`);
  const cases: Array<[string, string[], string[]]> = [
    ["implementer moved to claude leaves template reviewer-1 claude and reviewer-2 codex", [`implementer: ${step("claude")}`], ["run.roles.reviewer-1.cli", "run.roles.reviewer-1.escalate[0].cli", "run.roles.reviewer-2.cli", "run.roles.reviewer-2.escalate[0].cli"]],
    ["reviewer-1 in the writer family", [`reviewer-1: ${step("codex")}`], ["run.roles.reviewer-1.cli"]],
    ["reviewer-1 escalate step in the writer family", [`reviewer-1: { cli: claude, model: m, effort: high, escalate: [${step("codex")}] }`], ["run.roles.reviewer-1.escalate[0].cli"]],
    ["reviewer-2 in another family", [`reviewer-2: ${step("claude")}`], ["run.roles.reviewer-2.cli"]],
    ["reviewer-2 escalate step in another family", [`reviewer-2: { cli: codex, model: m, effort: high, escalate: [${step("antigravity")}] }`], ["run.roles.reviewer-2.escalate[0].cli"]],
  ];
  for (const [name, lines, labels] of cases) {
    it(`refuses ${name}`, async () => {
      const root = await repo();
      await put(root, ".archflow/config.yaml", withRoles(lines));
      const error = await failure(root);
      expect(error.code).toBe("CONFIG_INVALID");
      const issues = issuesOf(error);
      expect(issues).toHaveLength(labels.length);
      labels.forEach((label, index) => {
        expect(issues[index]).toContain(label);
        expect(issues[index]).toContain("implementer");
      });
    });
  }

  const planCases: Array<[string, string[], string]> = [
    ["plan-review in the first-plan family", [`plan-review: ${step("antigravity")}`], "run.roles.plan-review.cli"],
    ["plan-review in the milestone-detail family", [`first-plan: ${step("claude")}`, `milestone-detail: ${step("codex")}`], "run.roles.plan-review.cli"],
    ["plan-review in a family the first-plan planner escalates to", [`first-plan: { cli: claude, model: m, effort: high, escalate: [${step("codex")}] }`], "run.roles.plan-review.cli"],
  ];
  for (const [name, lines, label] of planCases) {
    it(`refuses ${name}`, async () => {
      const root = await repo();
      await put(root, ".archflow/config.yaml", withRoles(lines));
      const error = await failure(root);
      expect(error.code).toBe("CONFIG_INVALID");
      expect(issuesOf(error)).toHaveLength(1);
      expect(issuesOf(error)[0]).toContain(label);
      expect(issuesOf(error)[0]).toContain("planner");
    });
  }

  const withEscalatedWriter = (writerFamily: string, reviewers: string[]) => withRoles([
    `implementer: { cli: codex, model: m, effort: high, escalate: [${step(writerFamily)}] }`, ...reviewers,
  ]);

  it("refuses an implementer escalation to a family where reviewer-2 has no fitting step at that index", async () => {
    const root = await repo();
    // Template reviewer-2 is codex with one codex escalate step; reviewer-1 is overridden to claude without escalate.
    // At escalation 1 the writer is claude: reviewer-1 resolves through reviewer-2's codex step, but reviewer-2 needs claude
    // and reviewer-1 has no step at that index.
    await put(root, ".archflow/config.yaml", withEscalatedWriter("claude", [`reviewer-1: ${step("claude")}`]));
    const error = await failure(root);
    expect(error.code).toBe("CONFIG_INVALID");
    const issues = issuesOf(error);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("run.roles.implementer.escalate[0].cli");
    expect(issues[0]).toContain("no fitting reviewer-2;");
    // The remedy is the one that works: both chains extended through the failing index with complete route entries,
    // reviewer-1 taking the writer's family at that step, reviewer-2 keeping the base family.
    expect(issues[0]).toContain("extend reviewer-1 and reviewer-2 escalate through [0] with full {cli, model, effort} entries");
    expect(issues[0]).toContain('reviewer-1 "claude", reviewer-2 "codex".');
    expect(issues[0]!.length).toBeLessThanOrEqual(256);
  });

  it("accepts a base plan-review route with an unused escalation in the default planner's family", async () => {
    const root = await repo();
    // Only the base plan-review route is ever spawned, so an escalate step in the first-plan family (antigravity) is never used.
    await put(root, ".archflow/config.yaml", withRoles([
      `plan-review: { cli: codex, model: m, effort: high, escalate: [${step("antigravity")}] }`,
    ]));
    const report = await ok(root);
    expect(report.run.roles["plan-review"]?.cli).toBe("codex");
    expect(report.run.roles["first-plan"]?.cli).toBe("antigravity");
  });

  it("refuses an implementer escalation to a family no reviewer route covers", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", withEscalatedWriter("antigravity", []));
    const issues = issuesOf(await failure(root));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("run.roles.implementer.escalate[0].cli");
    expect(issues[0]).toContain("no fitting reviewer-2");
    expect(issues[0]!.length).toBeLessThanOrEqual(256);
  });

  it("accepts an implementer escalation whose reviewer pair swaps at the same index", async () => {
    const root = await repo();
    for (const family of ["claude", "antigravity"]) {
      await put(root, ".archflow/config.yaml", withEscalatedWriter(family, [
        `reviewer-1: { cli: claude, model: m, effort: high, escalate: [${step(family)}] }`,
      ]));
      await ok(root);
    }
  });

  it("accepts a coherent override of the writer and both reviewers", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", withRoles([
      `implementer: ${step("claude")}`, `reviewer-1: ${step("codex")}`,
      `reviewer-2: { cli: claude, model: m, effort: high, escalate: [${step("claude")}] }`,
    ]));
    const report = await ok(root);
    expect(report.run.roles.implementer?.cli).toBe("claude");
    expect(report.run.roles["reviewer-1"]?.cli).toBe("codex");
  });
});

describe("archflow-local config constitution and approval rules", () => {
  const rule = (id: string, status: string, trigger = "") => `---\nid: ${id}\nversion: 1\nstatus: ${status}\n${trigger}---\nrule ${id}\n`;

  it("returns sorted absolute winning paths with custom shadowing default and deprecated excluded", async () => {
    const root = await repo();
    const dir = join(root, ".archflow/constitution");
    await put(root, ".archflow/constitution/default/10-b.md", rule("b", "active"));
    await put(root, ".archflow/constitution/default/20-c.md", rule("c", "active"));
    await put(root, ".archflow/constitution/default/30-old.md", rule("old", "active"));
    await put(root, ".archflow/constitution/custom/05-b.md", rule("b", "active", "review_trigger: schema change\n"));
    await put(root, ".archflow/constitution/custom/40-old.md", rule("old", "deprecated"));
    const report = await ok(root);
    expect(report.constitution.source).toBe("repo");
    expect(report.constitution.files).toEqual([join(dir, "custom/05-b.md"), join(dir, "default/20-c.md")]);
    expect(report.constitution.active_rules).toEqual([
      { id: "b", version: 1, path: join(dir, "custom/05-b.md"), review_trigger: "schema change" },
      { id: "c", version: 1, path: join(dir, "default/20-c.md") },
    ]);
  });

  it("orders constitution paths by code unit regardless of locale", async () => {
    const root = await repo();
    await put(root, ".archflow/constitution/custom/10-a.md", rule("a", "active"));
    await put(root, ".archflow/constitution/custom/10-B.md", rule("b", "active"));
    const report = await ok(root);
    const names = report.constitution.files.map((path) => path.slice(path.lastIndexOf("/") + 1));
    expect(names).toEqual(["10-B.md", "10-a.md"]);
  });

  it("reports the same active rules the layered constitution parse yields", async () => {
    const root = await repo();
    await put(root, ".archflow/constitution/default/10-b.md", rule("b", "active"));
    await put(root, ".archflow/constitution/custom/05-b.md", rule("b", "active"));
    await put(root, ".archflow/constitution/custom/06-d.md", rule("d", "deprecated"));
    const { files } = await loadConstitutionFiles(root, await assetRoot());
    const loaded = [...parseConstitutionRuleFiles(files).values()].filter((entry) => entry.status === "active")
      .map((entry) => `${entry.id}:${entry.version}`).sort();
    const reported = (await ok(root)).constitution.active_rules.map((entry) => `${entry.id}:${entry.version}`).sort();
    expect(reported).toEqual(loaded);
  });

  it("evaluates subject rules even with no changed paths", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", config("", "approval_rules:\n  subjects: [phase-design]\n  content: []\n"));
    const design = await ok(root, { subject: "phase-design" });
    expect(design.approval_triggers).toMatchObject({ subject: "phase-design", wait: true, match: { kind: "subject", subject: "phase-design" }, evaluated_paths: [] });
    expect(design.approval_triggers?.summary).toContain("phase-design");
    expect((await ok(root, { subject: "phase-impl" })).approval_triggers).toMatchObject({ wait: false, match: null, summary: null });
  });

  it("evaluates content rules over worktree changes and explicit paths, excluding run ledgers", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", config(""));
    git(root, "add", "."); git(root, "commit", "-qm", "config");
    await put(root, "app.txt", "changed\n");
    await put(root, "db/new.sql", "x");
    await put(root, ".archflow/runs/r/PLAN.md", "p");
    await put(root, ".archflow/runs/r/reviews/a.md", "r");
    const impl = await ok(root, { subject: "phase-impl", worktree: root, changed_paths: ["db/extra.sql", "db/new.sql"] });
    expect(impl.approval_triggers).toMatchObject({
      wait: true, match: { kind: "content", paths: ["db/extra.sql", "db/new.sql"] },
      evaluated_paths: ["app.txt", "db/extra.sql", "db/new.sql"],
    });
    const design = await ok(root, { subject: "phase-design", worktree: root });
    expect(design.approval_triggers?.evaluated_paths).toEqual([".archflow/runs/r/PLAN.md", "app.txt", "db/new.sql"]);
  });

  it("reports a subject match and the content-rule path matches separately when both rules apply", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", config("", "approval_rules:\n  subjects: [phase-impl]\n  content:\n    - paths: [\"**/*.sql\"]\n"));
    const report = await ok(root, { subject: "phase-impl", changed_paths: ["README.md", "db/migration.sql"] });
    expect(report.approval_triggers).toMatchObject({
      wait: true, match: { kind: "subject", subject: "phase-impl" }, evaluated_paths: ["README.md", "db/migration.sql"],
      subject_match: true, content_matches: ["db/migration.sql"],
    });
    const design = await ok(root, { subject: "phase-design", changed_paths: ["README.md"] });
    expect(design.approval_triggers).toMatchObject({ wait: false, subject_match: false, content_matches: [] });
  });

  it("evaluates both sides of a staged rename out of a protected path", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", config("", "approval_rules:\n  subjects: []\n  content:\n    - paths: [\"**/*.sql\"]\n"));
    await put(root, "db/schema.sql", "create table t();\n");
    git(root, "add", "."); git(root, "commit", "-qm", "schema");
    git(root, "mv", "db/schema.sql", "db/schema.txt");
    const report = await ok(root, { subject: "phase-impl", worktree: root });
    expect(report.approval_triggers).toMatchObject({
      wait: true, match: { kind: "content", paths: ["db/schema.sql"] }, evaluated_paths: ["db/schema.sql", "db/schema.txt"],
    });
  });

  it("collects changed and untracked paths from the repository top level when --worktree is a subdirectory", async () => {
    const root = await repo();
    await put(root, ".archflow/config.yaml", config(""));
    await put(root, "db/keep.txt", "k");
    git(root, "add", "."); git(root, "commit", "-qm", "config");
    await put(root, "app.txt", "changed\n");
    await put(root, "db/new.sql", "x");
    const report = await ok(root, { subject: "phase-impl", worktree: join(root, "db") });
    expect(report.approval_triggers).toMatchObject({ wait: true, evaluated_paths: ["app.txt", "db/new.sql"] });
  });

  it("keeps a repository path that ends in a space intact for the root and the worktree changes", async () => {
    const parent = await mkdtemp(join(tmpdir(), "archflow-local-config-space-"));
    roots.push(parent);
    const root = join(parent, "repo ");
    await mkdir(root);
    git(root, "init", "-q");
    await put(root, ".archflow/config.yaml", config(""));
    await put(root, "app.txt", "x\n");
    git(root, "add", "."); git(root, "commit", "-qm", "base");
    await put(root, "db/new.sql", "x");
    const report = await ok(root, { subject: "phase-impl", worktree: root });
    expect(report.repository_root).toBe(root);
    expect(report.approval_triggers).toMatchObject({ wait: true, evaluated_paths: ["db/new.sql"] });
  });

  it("rejects malformed arguments", async () => {
    const root = await repo();
    await expect(runLocalConfig({ working_directory: root, subject: "design" })).rejects.toThrow("--subject must be phase-design or phase-impl");
    await expect(runLocalConfig({ working_directory: root, worktree: root })).rejects.toThrow("require --subject");
    await expect(runLocalConfig({ working_directory: root, changed_paths: ["a"] })).rejects.toThrow("require --subject");
    await expect(runLocalConfig({ working_directory: root, subject: "phase-impl", changed_paths: ["../escape"] })).rejects.toThrow("--changed-path");
  });
});
