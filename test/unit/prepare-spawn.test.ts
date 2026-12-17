import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

type Step = { cli: string; model: string; effort: string };
type Route = Step & { escalate?: Step[] };
type Report = {
  repository_root: string;
  run_source: string;
  run: { roles: Record<string, Route | Step[]>; compaction: { default: Threshold; models?: Record<string, Threshold> } };
  rubrics: { implementation: string; plan: string };
  constitution: { files: string[]; active_rules: { id: string; version: number; path: string; review_trigger?: string }[] };
  approval_triggers: Record<string, unknown> | null;
};
type Threshold = { max_tokens?: number; max_percent?: number };
type SpawnOptions = {
  role: string; run?: string; domain?: string; task?: string; worktree?: string; writerCli?: string | string[];
  escalation?: number; seat?: number; stage?: string; extraFiles?: string[]; baseDir?: string;
};
type Helper = {
  MAX_SPAWN_FILES: number;
  splitCommand(text: string): string[];
  resolveSpawn(report: Report, options: SpawnOptions, exists?: (path: string) => boolean): Record<string, unknown>;
  checkApproval(report: Report): Record<string, unknown>;
  assemblePacket(input: {
    milestone: string; taskId: string; milestoneText: string; deferredText?: string; otherMilestoneTexts?: string[];
  }): { text: string; dependency_rows: string[]; missing_dependency_rows: string[]; design_sections: string[]; carried_deferred: number };
  evaluateCompaction(
    usage: { used: number | null; window: number | null; percent?: number | null; model?: string }, compaction: Report["run"]["compaction"], routeModel?: string,
  ): Record<string, unknown>;
  parseCount(text: string | undefined, flag: string): number | null;
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const scriptUrl = pathToFileURL(join(root, "skills", "archflow-run-forge", "scripts", "prepare-spawn.mjs")).href;
let helper: Helper;

beforeAll(async () => {
  helper = (await import(scriptUrl)) as Helper;
});

const step = (cli: string, model: string, effort: string): Step => ({ cli, model, effort });
const REPO = "/repo";
const RUN_DIR = "/repo/.archflow/runs/demo";

/** A config report shaped like `archflow-local config` output, with the shipped pairing (Claude writes, Codex reviews first). */
function report(overrides: Partial<Report> = {}, roleOverrides: Record<string, Route | Step[]> = {}): Report {
  return {
    repository_root: REPO,
    run_source: "template-default",
    run: {
      roles: {
        orchestrator: step("codex", "gpt-6.2-sol", "medium"),
        "first-plan": step("antigravity", "gemini-4-neon", "high"),
        "milestone-detail": step("antigravity", "gemini-4-neon", "medium"),
        "plan-review": step("codex", "gpt-6.2-sol", "medium"),
        implementer: { ...step("claude", "claude-opus-5-5", "high"), escalate: [step("claude", "claude-opus-5-5", "xhigh"), step("claude", "claude-fable-5-2", "high")] },
        "reviewer-1": step("codex", "gpt-6.2-sol", "medium"),
        "reviewer-2": { ...step("claude", "claude-opus-5-5", "medium"), escalate: [step("claude", "claude-opus-5-5", "high")] },
        "verifier-fast": step("codex", "gpt-6.2-sol", "low"),
        "verifier-deep": step("codex", "gpt-6.2-sol", "medium"),
        "merge-reviewer": step("codex", "gpt-6.2-sol", "low"),
        "gate-fidelity": step("antigravity", "gemini-4-neon", "high"),
        "gate-architecture": step("codex", "gpt-6.2-sol", "medium"),
        "gate-dogfood": step("codex", "gpt-6.2-sol", "medium"),
        "gate-runtime": step("codex", "gpt-6.2-sol", "medium"),
        deferral: step("codex", "gpt-6.2-sol", "medium"),
        adjudicator: step("antigravity", "gemini-4-hydrogen", "high"),
        "solution-research": [step("codex", "gpt-6.2-sol", "high"), step("claude", "claude-opus-5-5", "high"), step("antigravity", "gemini-4-neon", "high")],
        "alternative-design": [step("antigravity", "gemini-4-neon", "high"), step("codex", "gpt-6.2-sol", "high")],
        ...roleOverrides,
      },
      compaction: { default: { max_percent: 60 }, models: { "claude-opus-5-5": { max_tokens: 180_000, max_percent: 60 } } },
    },
    rubrics: { implementation: "/bundle/assets/rubrics/implementation.yaml", plan: "/bundle/assets/rubrics/simple-plan.yaml" },
    constitution: {
      files: ["/repo/.archflow/constitution/default/00-process.md", "/repo/.archflow/constitution/custom/10-x.md"],
      active_rules: [
        { id: "process", version: 2, path: "/repo/.archflow/constitution/default/00-process.md" },
        { id: "x", version: 1, path: "/repo/.archflow/constitution/custom/10-x.md", review_trigger: "x changes" },
      ],
    },
    approval_triggers: null,
    ...overrides,
  };
}

/** Files that exist for the persona and packet lookups. */
const present = (...paths: string[]) => (path: string) => paths.includes(path);

describe("prepare-spawn resolve: routes", () => {
  it("maps the role's cli to provider with its model and effort, and walks escalate[] by --escalation", () => {
    expect(helper.resolveSpawn(report(), { role: "implementer", worktree: "/wt/T1" })).toMatchObject({
      provider: "claude", model: "claude-opus-5-5", effort: "high", cwd: "/wt/T1", run_source: "template-default",
    });
    expect(helper.resolveSpawn(report(), { role: "implementer", worktree: "/wt/T1", escalation: 2 })).toMatchObject({
      provider: "claude", model: "claude-fable-5-2", effort: "high",
    });
    expect(helper.resolveSpawn(report(), { role: "gate-fidelity" })).toMatchObject({ provider: "antigravity", model: "gemini-4-neon" });
  });

  it("fails clearly past the end of the chain, for a role without escalate, and for an unknown role", () => {
    expect(() => helper.resolveSpawn(report(), { role: "implementer", worktree: "/wt", escalation: 3 })).toThrow(/past the end of run\.roles\.implementer\.escalate \(2 steps\)/u);
    expect(() => helper.resolveSpawn(report(), { role: "verifier-fast", escalation: 1 })).toThrow(/run\.roles\.verifier-fast has no escalate chain/u);
    expect(() => helper.resolveSpawn(report(), { role: "designer" })).toThrow(/unknown role "designer"/u);
  });
});

describe("prepare-spawn resolve: panels", () => {
  it("resolves each seat of a panel on its own family and gives it the panel's instruction file, with no persona or brief", () => {
    const seats = [1, 2, 3].map((seat) => helper.resolveSpawn(report(), { role: "solution-research", run: "demo", seat }, () => true));
    expect(seats.map((spawn) => spawn.provider)).toEqual(["codex", "claude", "antigravity"]);
    expect(existsSync((seats[0]!.files as string[])[0]!), "the panel's instruction file ships with the skill").toBe(true);
    for (const spawn of seats) {
      expect(spawn).toMatchObject({ persona: null, cwd: null });
      expect(spawn.files).toEqual([join(root, "skills", "archflow-run-forge", "planning-agents", "solution-researcher.md")]);
    }
    expect(helper.resolveSpawn(report(), { role: "alternative-design" })).toMatchObject({
      provider: "antigravity", files: [join(root, "skills", "archflow-run-forge", "planning-agents", "alternative-designer.md")],
    });
  });

  it("refuses a seat past the panel, a seat for any other role, and escalation or writer families on a panel", () => {
    expect(() => helper.resolveSpawn(report(), { role: "alternative-design", seat: 3 })).toThrow(/--seat 3 is outside run\.roles\.alternative-design, which has 2 seats/u);
    expect(() => helper.resolveSpawn(report(), { role: "solution-research", seat: 0 })).toThrow(/--seat 0 is outside/u);
    expect(() => helper.resolveSpawn(report(), { role: "reviewer-1", seat: 1 })).toThrow(/--seat applies only to a panel role/u);
    for (const escalation of [0, 1]) {
      expect(() => helper.resolveSpawn(report(), { role: "solution-research", escalation }), String(escalation)).toThrow(/is a panel: pick a seat with --seat/u);
    }
    expect(() => helper.resolveSpawn(report(), { role: "solution-research", writerCli: "claude" })).toThrow(/is a panel: pick a seat with --seat/u);
  });
});

describe("prepare-spawn resolve: RootsEditScope cwd", () => {
  it("gives only the implementer a cwd, and every other role null even when a worktree is named", () => {
    const roles = Object.keys(report().run.roles).filter((role) => role !== "implementer");
    expect(roles).toHaveLength(17);
    for (const role of roles) {
      expect(helper.resolveSpawn(report(), { role, worktree: "/wt/T1" }).cwd, role).toBeNull();
    }
  });

  it("refuses an implementer without a worktree, with a relative one, or with . or .. segments", () => {
    expect(() => helper.resolveSpawn(report(), { role: "implementer" })).toThrow(/needs --worktree/u);
    for (const worktree of ["wt/T1", "/wt/../etc", "/wt/./T1", "/wt/T1/.."]) {
      expect(() => helper.resolveSpawn(report(), { role: "implementer", worktree }), worktree).toThrow(/--worktree must/u);
    }
  });
});

describe("prepare-spawn resolve: reviewer family for the actual writer", () => {
  it("keeps the configured pair when the writer is the configured implementer CLI", () => {
    const first = helper.resolveSpawn(report(), { role: "reviewer-1" });
    const second = helper.resolveSpawn(report(), { role: "reviewer-2", writerCli: "claude" });
    expect(first).toMatchObject({ provider: "codex", model: "gpt-6.2-sol" });
    expect(second).toMatchObject({ provider: "claude", model: "claude-opus-5-5" });
    expect(first).not.toHaveProperty("derived_from");
    expect(second).not.toHaveProperty("derived_from");
  });

  it("swaps the pair with derived_from after a cross-family writer escalation, at the same escalation step", () => {
    const roles = { "reviewer-1": { ...step("codex", "gpt-6.2-sol", "medium"), escalate: [step("codex", "gpt-6.2-sol", "high")] } };
    expect(helper.resolveSpawn(report({}, roles), { role: "reviewer-1", writerCli: "codex" })).toMatchObject({
      provider: "claude", model: "claude-opus-5-5", effort: "medium", derived_from: "reviewer-2",
    });
    expect(helper.resolveSpawn(report({}, roles), { role: "reviewer-2", writerCli: "codex", escalation: 1 })).toMatchObject({
      provider: "codex", effort: "high", derived_from: "reviewer-1",
    });
  });

  it("falls back to the other reviewer role's escalate step when the role itself has no step at that escalation", () => {
    // reviewer-1 has no escalate chain here; reviewer-2's step 1 (claude/high) is the other family from a codex writer.
    expect(helper.resolveSpawn(report(), { role: "reviewer-1", writerCli: "codex", escalation: 1 })).toMatchObject({
      provider: "claude", model: "claude-opus-5-5", effort: "high", derived_from: "reviewer-2",
    });
  });

  it("fails naming the writer CLI, the role and the rule when no configured route fits", () => {
    expect(() => helper.resolveSpawn(report(), { role: "reviewer-2", writerCli: "antigravity" }))
      .toThrow(/writer CLI "antigravity".*reviewer-2 must use the same CLI family as the writer/u);
    // reviewer-1 has no escalate step 1 to swap to, and reviewer-2's own step 1 is the wrong family.
    expect(() => helper.resolveSpawn(report(), { role: "reviewer-2", writerCli: "codex", escalation: 1 }))
      .toThrow(/reviewer-2 must use the same CLI family.*run\.roles\.reviewer-1 has no step at escalation 1 \(0 escalate steps\)/u);
    // Neither role has a step at escalation 3: both chain lengths are named.
    expect(() => helper.resolveSpawn(report(), { role: "reviewer-1", writerCli: "codex", escalation: 3 }))
      .toThrow(/run\.roles\.reviewer-1 has no step at escalation 3 \(0 escalate steps\).*run\.roles\.reviewer-2 has no step at escalation 3 \(1 escalate step\)/u);
    const allClaude = { "reviewer-1": step("claude", "claude-opus-5-5", "medium") };
    expect(() => helper.resolveSpawn(report({}, allClaude), { role: "reviewer-1", writerCli: "claude" }))
      .toThrow(/reviewer-1 must use a different CLI family than the writer/u);
    expect(() => helper.resolveSpawn(report(), { role: "reviewer-1", writerCli: "gemini" })).toThrow(/--writer-cli must be one of/u);
  });

  it("gives plan-review only a route of another family than the planner, which defaults to first-plan's CLI", () => {
    expect(helper.resolveSpawn(report(), { role: "plan-review", writerCli: "antigravity" })).toMatchObject({ provider: "codex" });
    expect(helper.resolveSpawn(report(), { role: "plan-review" })).toMatchObject({ provider: "codex" });
    expect(() => helper.resolveSpawn(report(), { role: "plan-review", writerCli: "codex" }))
      .toThrow(/plan-review must use a different CLI family than the planner \("codex"\), but run\.roles\.plan-review gives "codex"/u);
    const samePlanner = { "first-plan": step("codex", "gpt-6.2-sol", "high") };
    expect(() => helper.resolveSpawn(report({}, samePlanner), { role: "plan-review" }))
      .toThrow(/plan-review must use a different CLI family than the planner/u);
  });

  it("resolves both reviewers of a full task at the writer's cross-family escalation index that config accepts", () => {
    // The Antigravity-escalated configuration `archflow-local config` accepts: implementer escalate[0] is antigravity and
    // reviewer-1's escalate[0] is in that family, so the pair swaps at escalation 1.
    const roles = {
      implementer: { ...step("claude", "claude-opus-5-5", "high"), escalate: [step("antigravity", "gemini-4-neon", "high")] },
      "reviewer-1": { ...step("codex", "gpt-6.2-sol", "medium"), escalate: [step("antigravity", "gemini-4-neon", "high")] },
    };
    expect(helper.resolveSpawn(report({}, roles), { role: "implementer", worktree: "/wt", escalation: 1 })).toMatchObject({ provider: "antigravity" });
    expect(helper.resolveSpawn(report({}, roles), { role: "reviewer-1", writerCli: "antigravity", escalation: 1 }))
      .toMatchObject({ provider: "claude", effort: "high", derived_from: "reviewer-2" });
    expect(helper.resolveSpawn(report({}, roles), { role: "reviewer-2", writerCli: "antigravity", escalation: 1 }))
      .toMatchObject({ provider: "antigravity", derived_from: "reviewer-1" });
    // Index 0, which a task row with no reviewer hatch would otherwise use, has no fitting Reviewer 2.
    expect(() => helper.resolveSpawn(report({}, roles), { role: "reviewer-2", writerCli: "antigravity" }))
      .toThrow(/no configured route fits reviewer-2 for writer CLI "antigravity"/u);
  });
});

describe("prepare-spawn resolve: adjudicator family and rule coverage", () => {
  it("keeps the configured route when no writer shares its family, and lists every active rule with its version", () => {
    const resolved = helper.resolveSpawn(report(), { role: "adjudicator", writerCli: ["claude", "codex"] });
    expect(resolved).toMatchObject({ provider: "antigravity", model: "gemini-4-hydrogen", cwd: null });
    expect(resolved).not.toHaveProperty("escalation");
    expect(resolved.active_rules).toEqual([{ id: "process", version: 2 }, { id: "x", version: 1 }]);
    // Without --writer-cli (the plan's adjudicator) the configured route is used as before.
    expect(helper.resolveSpawn(report(), { role: "adjudicator" })).toMatchObject({ provider: "antigravity" });
    expect(helper.resolveSpawn(report(), { role: "reviewer-1" })).not.toHaveProperty("active_rules");
  });

  it("moves to the first escalate step from another family than every writer, and reports which", () => {
    const adjudicator = {
      ...step("antigravity", "gemini-4-hydrogen", "high"),
      escalate: [step("antigravity", "gemini-4-neon", "high"), step("codex", "gpt-6.2-sol", "high"), step("claude", "claude-opus-5-5", "high")],
    };
    expect(helper.resolveSpawn(report({}, { adjudicator }), { role: "adjudicator", writerCli: ["claude", "antigravity"] }))
      .toMatchObject({ provider: "codex", model: "gpt-6.2-sol", escalation: 2 });
    expect(helper.resolveSpawn(report({}, { adjudicator }), { role: "adjudicator", writerCli: "antigravity", escalation: 3 }))
      .toMatchObject({ provider: "claude" });
  });

  it("refuses when every adjudicator step shares a writer's family, and repeated writers for any other role", () => {
    expect(() => helper.resolveSpawn(report(), { role: "adjudicator", writerCli: ["claude", "antigravity"] }))
      .toThrow(/no configured route fits adjudicator for writer CLIs "claude", "antigravity".*run\.roles\.adjudicator and its escalate steps give "antigravity"/u);
    expect(() => helper.resolveSpawn(report(), { role: "adjudicator", writerCli: "antigravity", escalation: 1 }))
      .toThrow(/run\.roles\.adjudicator has no escalate chain/u);
    expect(() => helper.resolveSpawn(report(), { role: "reviewer-1", writerCli: ["claude", "codex"] }))
      .toThrow(/--writer-cli is repeated only for the adjudicator/u);
    expect(() => helper.resolveSpawn(report(), { role: "adjudicator", writerCli: ["claude", "gemini"] })).toThrow(/--writer-cli must be one of/u);
  });
});

describe("prepare-spawn resolve: persona and files", () => {
  const agents = `${REPO}/.claude/agents`;

  it("resolves the domain persona, falls back to the general one, and gives planners none", () => {
    const exists = present(`${agents}/demo-skills-implementer.md`, `${agents}/demo-reviewer.md`, `${agents}/demo-skills-reviewer.md`);
    const persona = (options: SpawnOptions) => helper.resolveSpawn(report(), options, exists).persona;
    expect(persona({ role: "implementer", worktree: "/wt", run: "demo", domain: "skills" })).toBe("demo-skills-implementer");
    expect(persona({ role: "reviewer-1", run: "demo", domain: "docs" })).toBe("demo-reviewer");
    expect(persona({ role: "verifier-deep", run: "demo", domain: "skills" })).toBe("demo-skills-reviewer");
    expect(persona({ role: "adjudicator", run: "demo", domain: "skills" })).toBe("demo-reviewer");
    expect(persona({ role: "implementer", worktree: "/wt", run: "demo" })).toBeNull();
    for (const role of ["first-plan", "milestone-detail", "plan-review"]) expect(persona({ role, run: "demo" }), role).toBeNull();
    expect(persona({ role: "reviewer-1" })).toBeNull();
  });

  it("resolves a whole-milestone reviewer with the run's general persona, the parent root as cwd and only the extra files given", () => {
    const exists = present(`${agents}/demo-reviewer.md`, `${agents}/demo-skills-reviewer.md`, `${RUN_DIR}/BRIEF.md`);
    const resolved = helper.resolveSpawn(report(), {
      role: "reviewer-1", run: "demo", writerCli: "claude", extraFiles: [`${RUN_DIR}/PLAN.md`, `${RUN_DIR}/milestones/M1.md`],
    }, exists);
    expect(resolved).toMatchObject({ provider: "codex", persona: "demo-reviewer", cwd: null, overflow_files: [] });
    expect(resolved.files).toEqual([`${RUN_DIR}/BRIEF.md`, "/bundle/assets/rubrics/implementation.yaml", `${RUN_DIR}/PLAN.md`, `${RUN_DIR}/milestones/M1.md`]);
  });

  it("finds an implementer's persona in its worktree's own .claude/agents/, and refuses one only the parent holds", () => {
    const parentAgents = [`${agents}/demo-skills-implementer.md`, `${agents}/demo-implementer.md`];
    const options = { role: "implementer", worktree: "/wt", run: "demo", domain: "skills" };
    // A worktree with no agents directory reads the main checkout's, as before.
    expect(helper.resolveSpawn(report(), options, present(...parentAgents)).persona).toBe("demo-skills-implementer");
    const both = present(...parentAgents, "/wt/.claude/agents", "/wt/.claude/agents/demo-skills-implementer.md");
    expect(helper.resolveSpawn(report(), options, both).persona).toBe("demo-skills-implementer");
    // The domain agent was added after the worktree was created: spawn_agent would not find it there.
    const older = present(...parentAgents, "/wt/.claude/agents", "/wt/.claude/agents/demo-implementer.md");
    expect(() => helper.resolveSpawn(report(), options, older))
      .toThrow(/persona demo-skills-implementer, chosen from this checkout's \.claude\/agents\/, is not in the worktree's checked-out/u);
    // The domain agent was removed after the worktree was created: the general one this checkout chooses is still there.
    const removed = present(`${agents}/demo-implementer.md`, "/wt/.claude/agents", "/wt/.claude/agents/demo-skills-implementer.md", "/wt/.claude/agents/demo-implementer.md");
    expect(helper.resolveSpawn(report(), options, removed).persona).toBe("demo-implementer");
  });

  it("orders packet, brief, rubric and extra files without duplicates, and surfaces the approval verdict", () => {
    const approval = { subject: "phase-impl", wait: true, match: { kind: "subject", subject: "phase-impl" }, summary: "s", evaluated_paths: [] };
    const exists = present(`${RUN_DIR}/packets/M1-T1.md`, `${RUN_DIR}/BRIEF.md`);
    const resolved = helper.resolveSpawn(report({ approval_triggers: approval }), {
      role: "reviewer-1", run: "demo", task: "M1-T1", extraFiles: ["notes.md", `${RUN_DIR}/BRIEF.md`], baseDir: "/caller",
    }, exists);
    expect(resolved.files).toEqual([`${RUN_DIR}/packets/M1-T1.md`, `${RUN_DIR}/BRIEF.md`, "/bundle/assets/rubrics/implementation.yaml", "/caller/notes.md"]);
    expect(resolved.overflow_files).toEqual([]);
    expect(resolved.approval_triggers).toEqual(approval);

    const implementer = helper.resolveSpawn(report(), { role: "implementer", worktree: "/wt", run: "demo", task: "M1-T1" }, exists);
    expect(implementer.files).toEqual([`${RUN_DIR}/packets/M1-T1.md`]);
    expect(helper.resolveSpawn(report(), { role: "plan-review", run: "demo" }, exists).files)
      .toEqual([`${RUN_DIR}/BRIEF.md`, "/bundle/assets/rubrics/simple-plan.yaml"]);
    expect(helper.resolveSpawn(report(), { role: "reviewer-2", stage: "plan" }, exists).files).toEqual(["/bundle/assets/rubrics/simple-plan.yaml"]);
    expect(helper.resolveSpawn(report(), { role: "adjudicator" }).files).toEqual(report().constitution.files);
  });

  it("keeps the first 16 files and moves the rest to overflow_files", () => {
    const files = Array.from({ length: 20 }, (_, index) => `/repo/.archflow/constitution/custom/${String(index).padStart(2, "0")}.md`);
    const resolved = helper.resolveSpawn(report({ constitution: { files, active_rules: [] } }), { role: "adjudicator", extraFiles: ["/x.md"] });
    expect(helper.MAX_SPAWN_FILES).toBe(16);
    expect(resolved.files).toEqual(files.slice(0, 16));
    expect(resolved.overflow_files).toEqual([...files.slice(16), "/x.md"]);
  });
});

describe("prepare-spawn check-approval", () => {
  it("halts on a waiting verdict and proceeds otherwise, passing the match through", () => {
    const verdict = (wait: boolean) => ({
      subject: "phase-impl", wait, match: wait ? { kind: "content", paths: ["db/a.sql"] } : null, summary: wait ? "matched" : null,
      evaluated_paths: ["db/a.sql"], subject_match: false, content_matches: wait ? ["db/a.sql"] : [],
    });
    expect(helper.checkApproval(report({ approval_triggers: verdict(true) }))).toEqual({
      action: "halt", subject: "phase-impl", wait: true, match: { kind: "content", paths: ["db/a.sql"] }, summary: "matched", evaluated_paths: ["db/a.sql"],
      subject_match: false, content_matches: ["db/a.sql"],
    });
    expect(helper.checkApproval(report({ approval_triggers: verdict(false) }))).toMatchObject({ action: "proceed", wait: false, match: null });
    expect(() => helper.checkApproval(report())).toThrow(/pass --subject/u);
  });
});

const MILESTONE = `# Run — M3: things

## Design

### M3.1 Parser
- parse things
\`\`\`bash
# a comment inside a fence is not a heading
\`\`\`
- after the fence

### M3.2 Writer
- write things

### M3.20 Unrelated
- never cited

### Code Shape
- src/x.ts

## Tasks
| id | goal | files | acceptance tests | depends on | size | agent | review | lane |
|---|---|---|---|---|---|---|---|---|
| M3-T1 | Parse (M3.1) | \`src/a.ts\` | \`a|b\` passes | — | S | impl | light | A |
| M3-T2 | Write things (M3.2), see M3.1 | \`src/b.ts\` | \`x | y\` parses | M3-T1, M2-T4 (soft), M1-T9 | M | impl | full | A |
| M3-T3 | Ship it | \`src/c.ts\` | ok | M3-T2 | S | impl | light | A |
`;
const DEFERRED = `# deferred
<!-- grep -n '→ <id>' DEFERRED.md -->
- r1-F1 (major): thing → M3-T2 — later
- r1-F2 (minor): other → M3-T20 — not this task
- r1-F3 (minor): third → M3-T2.
`;
const OTHER = `## Tasks
| id | goal | files | acceptance tests | depends on | size | agent | review | lane |
|---|---|---|---|---|---|---|---|---|
| M2-T4 | Earlier | \`src/z.ts\` | ok | — | S | impl | light | A |
`;

describe("prepare-spawn packet", () => {
  it("extracts the task row, direct dependency rows, cited subsections and carried deferred entries", () => {
    const packet = helper.assemblePacket({ milestone: "M3", taskId: "M3-T2", milestoneText: MILESTONE, deferredText: DEFERRED, otherMilestoneTexts: [OTHER] });
    expect(packet.dependency_rows).toEqual(["M3-T1", "M2-T4"]);
    expect(packet.missing_dependency_rows).toEqual(["M1-T9"]);
    expect(packet.design_sections).toEqual(["M3.1", "M3.2"]);
    expect(packet.carried_deferred).toBe(2);
    expect(packet.text).toBe(`# Packet M3-T2 (M3)

## Task row

| id | goal | files | acceptance tests | depends on | size | agent | review | lane |
|---|---|---|---|---|---|---|---|---|
| M3-T2 | Write things (M3.2), see M3.1 | \`src/b.ts\` | \`x | y\` parses | M3-T1, M2-T4 (soft), M1-T9 | M | impl | full | A |

## Dependency rows

| id | goal | files | acceptance tests | depends on | size | agent | review | lane |
|---|---|---|---|---|---|---|---|---|
| M3-T1 | Parse (M3.1) | \`src/a.ts\` | \`a|b\` passes | — | S | impl | light | A |
| M2-T4 | Earlier | \`src/z.ts\` | ok | — | S | impl | light | A |

- M1-T9: no row in the milestone files (its milestone may be compacted).

## Design (M3.1, M3.2)

### M3.1 Parser
- parse things
\`\`\`bash
# a comment inside a fence is not a heading
\`\`\`
- after the fence

### M3.2 Writer
- write things

## Carried deferred findings

- r1-F1 (major): thing → M3-T2 — later
- r1-F3 (minor): third → M3-T2.
`);
  });

  it("keeps dependency rows under their own headers when an older milestone includes size", () => {
    const milestoneText = `## Tasks
| id | goal | files | acceptance tests | depends on | agent | review | lane |
|---|---|---|---|---|---|---|---|
| M3-T1 | Parse | parser.ts | ok | — | impl | full | A |
| M3-T2 | Import | import.ts | ok | M3-T1, M2-T4 | impl | full | A |
`;
    const packet = helper.assemblePacket({ milestone: "M3", taskId: "M3-T2", milestoneText, otherMilestoneTexts: [OTHER] });
    expect(packet.dependency_rows).toEqual(["M3-T1", "M2-T4"]);
    expect(packet.text).toContain(`## Dependency rows

| id | goal | files | acceptance tests | depends on | agent | review | lane |
|---|---|---|---|---|---|---|---|
| M3-T1 | Parse | parser.ts | ok | — | impl | full | A |

| id | goal | files | acceptance tests | depends on | size | agent | review | lane |
|---|---|---|---|---|---|---|---|---|
| M2-T4 | Earlier | \`src/z.ts\` | ok | — | S | impl | light | A |`);
  });

  it("reads the depends-on cell counted from the right when the goal or acceptance cell holds stray pipes", () => {
    // Guard test: the right-anchored read is already in place. A bare pipe outside code adds a cell to the left of the
    // dependency column, and a left-indexed lookup would read the acceptance cell instead.
    const text = `${MILESTONE}| M3-T4 | Parse a | b (M3.1) | \`src/d.ts\` | \`x|y\` ok | M3-T1 | S | impl | light | A |\n`;
    const packet = helper.assemblePacket({ milestone: "M3", taskId: "M3-T4", milestoneText: text });
    expect(packet.dependency_rows).toEqual(["M3-T1"]);
    expect(packet.missing_dependency_rows).toEqual([]);
  });

  it("falls back to the whole design when the row cites no subsection, and says None for empty parts", () => {
    const packet = helper.assemblePacket({ milestone: "M3", taskId: "M3-T3", milestoneText: MILESTONE });
    expect(packet.dependency_rows).toEqual(["M3-T2"]);
    expect(packet.design_sections).toEqual(["Design"]);
    expect(packet.text).toContain("## Design (whole section; the row cites no subsection)\n\n### M3.1 Parser");
    expect(packet.text).toContain("### Code Shape\n- src/x.ts\n\n## Carried deferred findings\n\nNone.\n");
    expect(packet.text).not.toContain("## Tasks");
    expect(helper.assemblePacket({ milestone: "M3", taskId: "M3-T1", milestoneText: MILESTONE }).text).toContain("## Dependency rows\n\nNone.\n");
  });

  it("fails when the task has no row", () => {
    expect(() => helper.assemblePacket({ milestone: "M3", taskId: "M3-T9", milestoneText: MILESTONE })).toThrow(/no task row for M3-T9/u);
  });
});

describe("prepare-spawn check-compaction", () => {
  const compaction = report().run.compaction;

  it("uses the exact model's threshold and falls back to default for an alias, unknown, empty or null model", () => {
    expect(helper.evaluateCompaction({ used: 100_000, window: 200_000, model: "claude-opus-5-5" }, compaction)).toEqual({
      action: "continue", used_tokens: 100_000, context_window: 200_000, percent_used: 50, model: "claude-opus-5-5",
      threshold_source: "model", threshold_model: "claude-opus-5-5", threshold: { max_tokens: 180_000, max_percent: 60 }, reason: "below-threshold",
    });
    for (const model of ["opus", "gpt-unknown", "", "null", undefined]) {
      const result = helper.evaluateCompaction({ used: 190_000, window: null, ...(model === undefined ? {} : { model }) }, compaction);
      expect(result, String(model)).toMatchObject({ threshold_source: "default", threshold: { max_percent: 60 }, action: "continue", reason: "window-unknown" });
    }
  });

  it("uses default for an alias even when run.compaction.models holds a key with the alias's name", () => {
    const withAliasKey = { ...compaction, models: { ...compaction.models, opus: { max_tokens: 1_000 } } };
    // 5,000 tokens with an unknown window would compact under models.opus; the default (60% only) cannot trip on tokens.
    for (const model of ["opus", "sonnet", "haiku"]) {
      expect(helper.evaluateCompaction({ used: 5_000, window: null, model }, withAliasKey), model)
        .toMatchObject({ action: "continue", threshold_source: "default", threshold: { max_percent: 60 }, reason: "window-unknown" });
    }
  });

  it("takes the orchestrator route model's threshold for a launch alias that names that model", () => {
    // 250,000 of a 1,000,000 window is 25%: the default (60%) continues, claude-opus-5-5's 180,000 cap compacts.
    const usage = { used: 250_000, window: 1_000_000, model: "opus" };
    expect(helper.evaluateCompaction(usage, compaction, "claude-opus-5-5")).toMatchObject({
      action: "compact", reason: "max-tokens", model: "opus", threshold_source: "model", threshold_model: "claude-opus-5-5",
      threshold: { max_tokens: 180_000, max_percent: 60 },
    });
    // A key spelled like the alias is still never read; the route model's is.
    const withAliasKey = { ...compaction, models: { ...compaction.models, opus: { max_tokens: 1_000_000 } } };
    expect(helper.evaluateCompaction(usage, withAliasKey, "claude-opus-5-5")).toMatchObject({ action: "compact", threshold_model: "claude-opus-5-5" });
    // An alias that does not name the route model, or no route model, keeps the default.
    for (const [model, route] of [["opus", "gpt-6.2-sol"], ["opus", undefined], ["sonnet", "claude-opus-5-5"]] as const) {
      expect(helper.evaluateCompaction({ ...usage, model }, compaction, route), `${model} on ${String(route)}`)
        .toMatchObject({ action: "continue", threshold_source: "default", threshold_model: null });
    }
  });

  it("continues on unknown usage, including Codex's 0 after a compaction", () => {
    for (const used of [0, null, -5]) {
      expect(helper.evaluateCompaction({ used, window: 200_000, model: "claude-opus-5-5" }, compaction)).toMatchObject({ action: "continue", reason: "usage-unknown", percent_used: null });
    }
  });

  it("judges max_tokens alone when the window is unknown", () => {
    const opus = (used: number) => helper.evaluateCompaction({ used, window: null, model: "claude-opus-5-5" }, compaction);
    expect(opus(180_000)).toMatchObject({ action: "compact", reason: "max-tokens", percent_used: null });
    expect(opus(179_999)).toMatchObject({ action: "continue", reason: "below-threshold" });
    expect(helper.evaluateCompaction({ used: 180_000, window: 0, model: "claude-opus-5-5" }, compaction)).toMatchObject({ action: "compact", reason: "max-tokens" });
  });

  it("lets the token cap decide even when the percentage crosses first", () => {
    expect(helper.evaluateCompaction({ used: 120_000, window: 200_000, model: "claude-opus-5-5" }, compaction))
      .toMatchObject({ action: "continue", reason: "below-threshold", percent_used: 60 });
    expect(helper.evaluateCompaction({ used: 179_999, window: null, percent: 90, model: "opus" }, compaction, "claude-opus-5-5"))
      .toMatchObject({ action: "continue", reason: "below-threshold" });
    expect(helper.evaluateCompaction({ used: 180_000, window: 1_000_000, model: "claude-opus-5-5" }, compaction))
      .toMatchObject({ action: "compact", reason: "max-tokens", percent_used: 18 });
    expect(helper.evaluateCompaction({ used: 180_000, window: 200_000, model: "claude-opus-5-5" }, compaction))
      .toMatchObject({ action: "compact", reason: "max-tokens", percent_used: 90 });
  });

  it("uses a reported percentage when the count is missing but respects the zero after a reload", () => {
    const usage = { used: null, window: null, percent: 60, model: "claude-opus-5-5" };
    expect(helper.evaluateCompaction(usage, compaction)).toMatchObject({ action: "compact", reason: "max-percent", percent_used: 60 });
    expect(helper.evaluateCompaction({ ...usage, used: 0 }, compaction)).toMatchObject({ action: "continue", reason: "usage-unknown" });
    expect(helper.evaluateCompaction(usage, { default: { max_tokens: 300_000 } })).toMatchObject({ action: "continue", reason: "usage-unknown" });
  });

  it("computes the percentage for percent-only thresholds, reporting two decimals", () => {
    expect(helper.evaluateCompaction({ used: 120_000, window: 200_000, model: "opus" }, compaction))
      .toMatchObject({ action: "compact", reason: "max-percent", percent_used: 60 });
    expect(helper.evaluateCompaction({ used: 2, window: 3, model: "opus" }, compaction)).toMatchObject({ action: "compact", percent_used: 66.67 });
    expect(helper.evaluateCompaction({ used: 1, window: 3, model: "opus" }, compaction)).toMatchObject({ action: "continue", percent_used: 33.33 });
  });

  it("reads token counts from the command line", () => {
    expect(helper.parseCount(undefined, "--used")).toBeNull();
    expect(helper.parseCount("null", "--used")).toBeNull();
    expect(helper.parseCount("", "--used")).toBeNull();
    expect(helper.parseCount("0", "--used")).toBe(0);
    expect(helper.parseCount("1234", "--used")).toBe(1234);
    expect(() => helper.parseCount("12k", "--window")).toThrow(/--window must be a whole number or null/u);
  });
});

describe("prepare-spawn splitCommand", () => {
  it("splits ARCHFLOW_LOCAL into words with plain quoting and no expansion", () => {
    expect(helper.splitCommand("archflow-local")).toEqual(["archflow-local"]);
    expect(helper.splitCommand("  node   /opt/dist/archflow-local.mjs ")).toEqual(["node", "/opt/dist/archflow-local.mjs"]);
    expect(helper.splitCommand(`"/opt/my node/node" '/a b/$HOME.mjs' c\\ d ""`)).toEqual(["/opt/my node/node", "/a b/$HOME.mjs", "c d", ""]);
    expect(() => helper.splitCommand(`node "/unterminated`)).toThrow(/unclosed " quote/u);
    expect(() => helper.splitCommand("   ")).toThrow(/ARCHFLOW_LOCAL is empty/u);
  });
});
