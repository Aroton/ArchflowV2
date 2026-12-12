import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { FORGE_RUN_ROLES, parseConfigYaml, type ForgeRunConfig } from "../../src/contracts/config.js";

const template = () => readFile(new URL("../../assets/config.template.yaml", import.meta.url), "utf8");

describe("config template", () => {
  it("writes only the approval rules, the live ref and the run routes, with no standalone review routing", async () => {
    const config = parseConfigYaml(await template(), "config.template.yaml");
    expect(Object.keys(config).sort()).toEqual(["approval_rules", "live", "run", "schema_version"]);
    expect(config.approval_rules).toEqual({ subjects: [], content: [{ paths: ["**/*.sql"] }] });
    expect(config.live).toEqual({ ref: "origin/main", prototype_paths: [] });
  });

  it("seeds the orchestrated-run roles and compaction thresholds", async () => {
    const config = parseConfigYaml(await template(), "config.template.yaml");
    expect(config.run?.roles).toBeDefined();
    const run = config.run as ForgeRunConfig;
    // Expected values restate the M2.1 design table, not the template text.
    const sol = (effort: string) => ({ cli: "codex", model: "gpt-6.2-sol", effort });
    const neon = (effort: string) => ({ cli: "antigravity", model: "gemini-4-neon", effort });
    const opus = (effort: string) => ({ cli: "claude", model: "claude-opus-5-5", effort });
    expect(run.roles).toEqual({
      orchestrator: sol("medium"),
      "plan-orchestrator": neon("high"),
      "first-plan": neon("high"),
      "milestone-detail": { ...neon("medium"), escalate: [neon("high")] },
      "plan-review": sol("medium"),
      implementer: { ...opus("high"), escalate: [opus("xhigh"), { cli: "claude", model: "claude-fable-5-2", effort: "high" }] },
      "reviewer-1": sol("medium"),
      "reviewer-2": { ...opus("medium"), escalate: [opus("high")] },
      "verifier-fast": sol("low"),
      "verifier-deep": sol("medium"),
      "merge-reviewer": sol("low"),
      "gate-fidelity": neon("high"),
      "gate-architecture": sol("medium"),
      "gate-dogfood": sol("medium"),
      "gate-runtime": sol("medium"),
      deferral: sol("medium"),
      adjudicator: { cli: "antigravity", model: "gemini-4-hydrogen", effort: "high" },
      "solution-research": [sol("high"), opus("high"), neon("high")],
      "alternative-design": [neon("high"), sol("high"), opus("high")],
    });
    expect(Object.keys(run.roles ?? {}).sort()).toEqual([...FORGE_RUN_ROLES].sort());
    expect(run.compaction).toEqual({
      default: { max_tokens: 300_000, max_percent: 60 },
      models: {
        "gpt-6.2-sol": { max_tokens: 300_000, max_percent: 60 },
        "claude-opus-5-5": { max_tokens: 300_000, max_percent: 60 },
        "gemini-4-neon": { max_tokens: 300_000, max_percent: 60 },
      },
    });
  });

  it("refuses a config written by an earlier template, naming the retired keys and init --force", async () => {
    const legacySource = await readFile(new URL("../fixtures/foundation/config/legacy-template.yaml", import.meta.url), "utf8");
    // The fixture is the template as shipped before the task workflow's keys and the standalone review's routing were retired.
    for (const key of ["implementation:", "max_attempts:", "repositories:", "roles:", "producers:"]) expect(legacySource).toContain(key);
    expect(() => parseConfigYaml(legacySource, "legacy-template.yaml")).toThrow(/retired config keys .*`roles`.*init --force/u);
  });
});
