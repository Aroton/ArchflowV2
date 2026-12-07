import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";

import { FORGE_RUN_ROLES, isForgeRunConfig, parseConfigYaml, type ForgeRunConfig } from "../../src/contracts/config.js";

const template = () => readFile(new URL("../../assets/config.template.yaml", import.meta.url), "utf8");

describe("config template", () => {
  it("writes only the approval rules and the run routes, with no standalone review routing", async () => {
    const config = parseConfigYaml(await template(), "config.template.yaml");
    expect(Object.keys(config).sort()).toEqual(["approval_rules", "run", "schema_version"]);
    expect(config.approval_rules).toEqual({ subjects: [], content: [{ paths: ["**/*.sql"] }] });
  });

  it("seeds the 2026-12-03 orchestrated-run roles and compaction thresholds", async () => {
    const config = parseConfigYaml(await template(), "config.template.yaml");
    expect(config.run && isForgeRunConfig(config.run)).toBe(true);
    const run = config.run as ForgeRunConfig;
    // Expected values restate the M2.1 design table, not the template text.
    const sol = (effort: string) => ({ cli: "codex", model: "gpt-6.2-sol", effort });
    const neon = (effort: string) => ({ cli: "antigravity", model: "gemini-4-neon", effort });
    const opus = (effort: string) => ({ cli: "claude", model: "claude-opus-5-5", effort });
    expect(run.roles).toEqual({
      orchestrator: sol("medium"),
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
    });
    expect(Object.keys(run.roles ?? {}).sort()).toEqual([...FORGE_RUN_ROLES].sort());
    expect(run.compaction).toEqual({
      default: { max_percent: 60 },
      models: {
        "gpt-6.2-sol": { max_tokens: 200000, max_percent: 60 },
        "claude-opus-5-5": { max_tokens: 180000, max_percent: 60 },
        "gemini-4-neon": { max_tokens: 180000, max_percent: 60 },
      },
    });
  });

  it("still accepts legacy run blocks", async () => {
    // Replace the template's forge `run:` block structurally, so the legacy block is the only one.
    const legacyRun = {
      designer: { model: "claude-fable-5-2", effort: "high" },
      implementer: { model: "gpt-6.2-sol", effort: "high" },
      "task-reviewer": { model: "claude-opus-5-5", effort: "high" },
      "second-opinion-reviewer": { model: "gpt-6.2-astra", effort: "high" },
    };
    const source = await template();
    const withRunBlock = (run: unknown) => {
      const doc = parseDocument(source);
      if (run === undefined) doc.delete("run");
      else doc.set("run", run);
      return doc.toString();
    };
    const withRun = withRunBlock(legacyRun);
    const config = parseConfigYaml(withRun);
    expect(config.run).toMatchObject({
      designer: { model: "claude-fable-5-2", effort: "high" },
      implementer: { model: "gpt-6.2-sol", effort: "high" },
    });
    expect(() => parseConfigYaml(withRunBlock({
      ...legacyRun,
      "second-opinion-reviewer": { model: "claude-opus-5-5", effort: "high" },
    })))
      .toThrow("task reviewers must use distinct models");
    expect(parseConfigYaml(withRunBlock(undefined)).run).toBeUndefined();
  });

  it("reads a config written by an earlier template, ignoring its retired review routing", async () => {
    const legacySource = await readFile(new URL("../fixtures/foundation/config/legacy-template.yaml", import.meta.url), "utf8");
    // The fixture is the template as shipped before the task workflow's keys and the standalone review's routing were dropped.
    for (const key of ["implementation:", "test-reviewer:", "effort-reviewer:", "max_attempts:", "repositories:", "subjects: [prd, design]", "producers:"]) {
      expect(legacySource).toContain(key);
    }
    const legacy = parseConfigYaml(legacySource, "legacy-template.yaml");
    expect(legacy.implementation).toBeDefined();
    expect(legacy.roles).toBeDefined();
    expect(legacy.producers).toBeDefined();
    expect(legacy.approval_rules?.subjects).toEqual(["prd", "design"]);
  });
});
