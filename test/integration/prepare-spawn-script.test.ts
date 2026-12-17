import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { cleanupTemporaryRepositories, git, temporaryRoot } from "../helpers/temp-repository.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const script = join(root, "skills", "archflow-run-forge", "scripts", "prepare-spawn.mjs");
// The tracked bundle, run the way a multi-word ARCHFLOW_LOCAL names it.
const archflowLocal = `"${process.execPath}" "${join(root, "dist", "archflow-local.mjs")}"`;

afterAll(() => {
  cleanupTemporaryRepositories();
});

type Outcome = { status: number | null; stdout: string; stderr: string };

/** Runs the helper with stdin left open, as a parent session commonly does; it must answer without reading it. */
function helper(cwd: string, ...args: string[]): Promise<Outcome> {
  return new Promise((resolveOutcome, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd, env: { ...process.env, ARCHFLOW_LOCAL: archflowLocal }, stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`prepare-spawn ${args[0]} did not exit with stdin open`));
    }, 30_000);
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("close", (status) => {
      clearTimeout(timer);
      child.stdin.destroy();
      resolveOutcome({ status, stdout, stderr });
    });
  });
}

async function json(cwd: string, ...args: string[]): Promise<Record<string, unknown>> {
  const outcome = await helper(cwd, ...args);
  expect(outcome.status, outcome.stderr).toBe(0);
  return JSON.parse(outcome.stdout) as Record<string, unknown>;
}

/** A committed repository with no `.archflow/config.yaml`, so the bundled template (with its `**\/*.sql` rule) applies. */
function repository(label: string): string {
  const repo = join(temporaryRoot(label), "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "README.md"), "demo\n");
  git(repo, "add", "README.md");
  git(repo, "commit", "-q", "-m", "initial");
  return repo;
}

describe("prepare-spawn.mjs against the bundled archflow-local", () => {
  it("halts a pre-merge check once a fixer adds a protected file to a worktree that started clean", async () => {
    const repo = repository("prepare-spawn-impl");
    const worktree = join(dirname(repo), "wt-T1");
    git(repo, "worktree", "add", "-q", "-b", "demo-T1", worktree, "HEAD");

    const clean = await json(repo, "check-approval", "--subject", "phase-impl", "--worktree", worktree);
    expect(clean).toEqual({
      action: "proceed", subject: "phase-impl", wait: false, match: null, summary: null, evaluated_paths: [], subject_match: false, content_matches: [],
    });

    // The fix adds a migration; run-ledger files in the worktree are never the work under review.
    mkdirSync(join(worktree, "db"));
    writeFileSync(join(worktree, "db", "migration.sql"), "create table t (id int);\n");
    mkdirSync(join(worktree, ".archflow", "runs", "demo"), { recursive: true });
    writeFileSync(join(worktree, ".archflow", "runs", "demo", "notes.sql"), "-- ledger\n");
    const fixed = await json(repo, "check-approval", "--subject", "phase-impl", "--worktree", worktree);
    expect(fixed).toMatchObject({ action: "halt", wait: true, match: { kind: "content", paths: ["db/migration.sql"] }, evaluated_paths: ["db/migration.sql"] });
    expect(fixed.summary).toContain("db/migration.sql");

    // An agent that commits its work hides it from a check against the worktree's HEAD; the soft reset to the task's
    // base the orchestrator runs when the agent returns brings it back into the check.
    const base = git(worktree, "rev-parse", "HEAD");
    git(worktree, "add", "db/migration.sql");
    git(worktree, "commit", "-q", "-m", "agent commit");
    expect(await json(repo, "check-approval", "--subject", "phase-impl", "--worktree", worktree)).toMatchObject({ action: "proceed", evaluated_paths: [] });
    git(worktree, "reset", "-q", "--soft", base);
    expect(await json(repo, "check-approval", "--subject", "phase-impl", "--worktree", worktree)).toMatchObject({
      action: "halt", wait: true, match: { kind: "content", paths: ["db/migration.sql"] }, evaluated_paths: ["db/migration.sql"],
    });
  });

  it("halts on a subject rule with no changed path at all", async () => {
    const repo = repository("prepare-spawn-subject");
    mkdirSync(join(repo, ".archflow"));
    const template = readFileSync(join(root, "assets", "config.template.yaml"), "utf8");
    writeFileSync(join(repo, ".archflow", "config.yaml"), template.replace("  subjects: []", "  subjects: [phase-impl]"));
    git(repo, "add", ".archflow/config.yaml");
    git(repo, "commit", "-q", "-m", "config");
    expect(await json(repo, "check-approval", "--subject", "phase-impl")).toMatchObject({
      action: "halt", wait: true, match: { kind: "subject", subject: "phase-impl" }, evaluated_paths: [], subject_match: true, content_matches: [],
    });
  });

  it("names the content-rule matches of a task's diff apart from a subject match", async () => {
    const repo = repository("prepare-spawn-subject-and-content");
    mkdirSync(join(repo, ".archflow"));
    const template = readFileSync(join(root, "assets", "config.template.yaml"), "utf8");
    writeFileSync(join(repo, ".archflow", "config.yaml"), template.replace("  subjects: []", "  subjects: [phase-impl]"));
    git(repo, "add", ".archflow/config.yaml");
    git(repo, "commit", "-q", "-m", "config");
    const worktree = join(dirname(repo), "wt-T2");
    git(repo, "worktree", "add", "-q", "-b", "demo-T2", worktree, "HEAD");
    writeFileSync(join(worktree, "README.md"), "changed\n");
    mkdirSync(join(worktree, "db"));
    writeFileSync(join(worktree, "db", "migration.sql"), "create table t (id int);\n");
    expect(await json(repo, "check-approval", "--subject", "phase-impl", "--worktree", worktree)).toMatchObject({
      action: "halt", wait: true, match: { kind: "subject", subject: "phase-impl" },
      evaluated_paths: ["README.md", "db/migration.sql"], subject_match: true, content_matches: ["db/migration.sql"],
    });
  });

  it("evaluates a plan checkout for plan-review without prior reviews, keeps cwd null, and gives the plan rubric", async () => {
    const repo = repository("prepare-spawn-plan");
    const runDir = join(repo, ".archflow", "runs", "demo");
    mkdirSync(join(runDir, "reviews"), { recursive: true });
    writeFileSync(join(runDir, "PLAN.md"), "# Plan\n");
    writeFileSync(join(runDir, "BRIEF.md"), "# Brief\n");
    writeFileSync(join(runDir, "reviews", "plan-cr1.md"), "# Prior review\n");
    mkdirSync(join(repo, "db"));
    writeFileSync(join(repo, "db", "schema.sql"), "create table s (id int);\n");

    const resolved = await json(repo, "resolve", "--role", "plan-review", "--run", "demo", "--subject", "phase-design", "--worktree", repo);
    expect(resolved).toMatchObject({ provider: "codex", model: "gpt-6.3-astra", effort: "high", persona: null, cwd: null, overflow_files: [], run_source: "template-default" });
    expect(resolved.files).toEqual([join(runDir, "BRIEF.md"), join(root, "assets", "rubrics", "simple-plan.yaml")]);
    expect(resolved.approval_triggers).toMatchObject({
      subject: "phase-design", wait: true, match: { kind: "content", paths: ["db/schema.sql"] },
      evaluated_paths: [".archflow/runs/demo/BRIEF.md", ".archflow/runs/demo/PLAN.md", "db/schema.sql"],
    });
  });

  it("refuses a reviewer route that breaks the family rule for the actual writer", async () => {
    const repo = repository("prepare-spawn-family");
    const outcome = await helper(repo, "resolve", "--role", "reviewer-2", "--writer-cli", "antigravity");
    expect(outcome.status).toBe(1);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toMatch(/^prepare-spawn: no configured route fits reviewer-2 for writer CLI "antigravity"/u);
    expect(await json(repo, "resolve", "--role", "reviewer-1", "--writer-cli", "claude")).toMatchObject({ provider: "codex", derived_from: "reviewer-2" });
    // The adjudicator takes one --writer-cli per writer of the milestone; the template's has no step outside claude and antigravity.
    const adjudicator = await json(repo, "resolve", "--role", "adjudicator", "--writer-cli", "claude");
    expect(adjudicator).toMatchObject({ provider: "antigravity", cwd: null });
    expect((adjudicator.active_rules as unknown[]).length).toBeGreaterThan(0);
    const mixed = await helper(repo, "resolve", "--role", "adjudicator", "--writer-cli", "claude", "--writer-cli", "antigravity");
    expect(mixed.status).toBe(1);
    expect(mixed.stderr).toMatch(/^prepare-spawn: no configured route fits adjudicator for writer CLIs "claude", "antigravity"/u);
  });

  it("rejects --worktree without --subject for a reviewer, where the approval verdict would otherwise come back null", async () => {
    const repo = repository("prepare-spawn-worktree-subject");
    const outcome = await helper(repo, "resolve", "--role", "reviewer-1", "--worktree", repo);
    expect(outcome.status).toBe(1);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toMatch(/^prepare-spawn: --worktree needs --subject/u);
    // The implementer takes --worktree as its cwd, with no approval verdict asked for.
    expect(await json(repo, "resolve", "--role", "implementer", "--worktree", repo)).toMatchObject({ cwd: repo, approval_triggers: null });
  });

  it("resolves a relative --extra-file against --repo, not the caller's directory", async () => {
    const repo = repository("prepare-spawn-extra-file");
    const elsewhere = join(dirname(repo), "elsewhere");
    mkdirSync(elsewhere);
    const resolved = await json(elsewhere, "resolve", "--role", "reviewer-1", "--repo", repo, "--extra-file", "notes/extra.md");
    expect(resolved.files).toContain(join(repo, "notes", "extra.md"));
    expect(resolved.files).not.toContain(join(elsewhere, "notes", "extra.md"));
  });

  it("keeps the design and checks for a complete feature together in its packet", async () => {
    const repo = repository("prepare-spawn-packet");
    const runDir = join(repo, ".archflow", "runs", "demo");
    mkdirSync(join(runDir, "milestones"), { recursive: true });
    writeFileSync(join(runDir, "milestones", "M1.md"), [
      "# M1", "", "## Design", "", "### M1.1 Storage", "- persist selection: `pnpm test:store`", "",
      "### M1.2 Picker", "- restore selection: `pnpm test:ui`", "", "## Tasks",
      "| id | goal | files | acceptance tests | depends on | agent | review | lane |",
      "|---|---|---|---|---|---|---|---|",
      "| M1-T1 | Load presets | catalog.ts | lists presets | — | impl | full | A |",
      "| M1-T2 | Remember selection (M1.1, M1.2) | store.ts, picker.ts | save and reopen | M1-T1 | impl | full | A |", "",
    ].join("\n"));
    writeFileSync(join(runDir, "DEFERRED.md"), "- r1-F1 (minor): x → M1-T2 — later\n");

    const packet = await json(repo, "packet", "--run", "demo", "--milestone", "M1", "--task", "M1-T2");
    const packetPath = join(runDir, "packets", "M1-T2.md");
    const text = readFileSync(packetPath, "utf8");
    expect(packet).toEqual({ packet_path: packetPath, bytes: Buffer.byteLength(text), dependency_rows: ["M1-T1"], missing_dependency_rows: [], design_sections: ["M1.1", "M1.2"], carried_deferred: 1 });
    expect(text).toContain("store.ts, picker.ts | save and reopen");
    expect(text).toContain("### M1.1 Storage\n- persist selection: `pnpm test:store`");
    expect(text).toContain("### M1.2 Picker\n- restore selection: `pnpm test:ui`");
  });

  it("uses the 300k cap for listed, unlisted and unreported models, with percentage as a fallback", async () => {
    const repo = repository("prepare-spawn-compaction");
    expect(await json(repo, "check-compaction", "--used", "0", "--window", "null", "--model", "sonnet")).toMatchObject({ action: "continue", reason: "usage-unknown", threshold_source: "default" });
    expect(await json(repo, "check-compaction", "--used", "299999", "--window", "400000", "--model", "gpt-6.2-sol"))
      .toMatchObject({ action: "continue", reason: "below-threshold", threshold_source: "model" });
    expect(await json(repo, "check-compaction", "--used", "300000", "--window", "828400", "--model", "unlisted"))
      .toMatchObject({ action: "compact", reason: "max-tokens", threshold_source: "default", percent_used: 36.21 });
    expect(await json(repo, "check-compaction", "--used", "300000", "--window", "null", "--model", "null"))
      .toMatchObject({ action: "compact", reason: "max-tokens", threshold_source: "default" });
    expect(await json(repo, "check-compaction", "--used", "null", "--percent", "60.25"))
      .toMatchObject({ action: "compact", reason: "max-percent", percent_used: 60.25 });
  });

  it("gives a launch alias the threshold of the orchestrator route model it names", async () => {
    const repo = repository("prepare-spawn-compaction-alias");
    const template = readFileSync(join(root, "assets", "config.template.yaml"), "utf8");
    expect(template).toContain("orchestrator: { cli: claude, model: claude-opus-5-5, effort: high }");
    expect(await json(repo, "check-compaction", "--used", "300000", "--window", "1000000", "--model", "opus")).toMatchObject({
      action: "compact", reason: "max-tokens", model: "opus", threshold_source: "model", threshold_model: "claude-opus-5-5",
    });
  });

  it("resolves every spawn of a full task whose implementer escalates to Antigravity, as startup validation accepted it", async () => {
    const repo = repository("prepare-spawn-cross-family-escalation");
    mkdirSync(join(repo, ".archflow"));
    const template = readFileSync(join(root, "assets", "config.template.yaml"), "utf8");
    const implementerSteps = "        - { cli: codex, model: gpt-6.3-astra, effort: high }\n        - { cli: codex, model: gpt-6.3-astra, effort: xhigh }\n";
    const reviewerOne = "    reviewer-1:\n      cli: claude\n      model: claude-opus-5-5\n      effort: high\n      escalate:\n        - { cli: claude, model: claude-opus-5-5, effort: xhigh }\n";
    expect(template).toContain(implementerSteps);
    expect(template).toContain(reviewerOne);
    // The first escalation step moves the writer to Antigravity; reviewer-1 gets an Antigravity step at that index so reviewer-2 can follow the writer.
    const escalated = template
      .replace(implementerSteps, "        - { cli: antigravity, model: gemini-4-neon, effort: high }\n")
      .replace(reviewerOne, "    reviewer-1:\n      cli: claude\n      model: claude-opus-5-5\n      effort: high\n      escalate:\n        - { cli: antigravity, model: gemini-4-neon, effort: high }\n");
    writeFileSync(join(repo, ".archflow", "config.yaml"), escalated);
    git(repo, "add", ".archflow/config.yaml");
    git(repo, "commit", "-q", "-m", "config");
    // `archflow-local config` accepts this configuration (startup validation), so no spawn of the task may be refused afterwards.
    const worktree = join(dirname(repo), "wt-T1");
    git(repo, "worktree", "add", "-q", "-b", "demo-T1", worktree, "HEAD");
    expect(await json(repo, "resolve", "--role", "implementer", "--run", "demo", "--task", "T1", "--worktree", worktree, "--escalation", "1"))
      .toMatchObject({ provider: "antigravity", model: "gemini-4-neon" });
    expect(await json(repo, "resolve", "--role", "reviewer-1", "--writer-cli", "antigravity", "--escalation", "1"))
      .toMatchObject({ provider: "codex", derived_from: "reviewer-2" });
    expect(await json(repo, "resolve", "--role", "reviewer-2", "--writer-cli", "antigravity", "--escalation", "1"))
      .toMatchObject({ provider: "antigravity", derived_from: "reviewer-1" });
    // The delta review of that fixer's work is the same reviewer-1 resolution, with the findings' review file attached.
    const delta = await json(repo, "resolve", "--role", "reviewer-1", "--run", "demo", "--domain", "skills", "--task", "T1",
      "--writer-cli", "antigravity", "--escalation", "1", "--extra-file", ".archflow/runs/demo/reviews/T1-r1.md");
    expect(delta).toMatchObject({ provider: "codex", cwd: null, derived_from: "reviewer-2" });
    expect(delta.files).toContain(join(repo, ".archflow", "runs", "demo", "reviews", "T1-r1.md"));
    // Without the escalation index no Reviewer 2 fits an Antigravity writer, which is why the protocol passes it.
    const refused = await helper(repo, "resolve", "--role", "reviewer-2", "--writer-cli", "antigravity");
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(/no configured route fits reviewer-2 for writer CLI "antigravity"/u);
  });

  it("prints its usage on --help and exits 0, and prints it with an error when no command is given", async () => {
    const repo = repository("prepare-spawn-help");
    const help = await helper(repo, "--help");
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toMatch(/^Usage:\n/u);
    for (const command of ["resolve --role", "check-approval --subject", "packet --run", "check-compaction --used"]) {
      expect(help.stdout).toContain(`node prepare-spawn.mjs ${command}`);
    }
    const none = await helper(repo);
    expect(none.status).toBe(1);
    expect(none.stdout).toBe("");
    expect(none.stderr).toContain("prepare-spawn: expected a command: resolve, check-approval, packet, check-compaction");
    expect(none.stderr).toContain(help.stdout);
  });
});
