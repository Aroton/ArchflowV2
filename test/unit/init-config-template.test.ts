import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";

import {
  FORGE_RUN_ROLES, isForgeRunConfig, parseConfigYaml, ROUTING_ROLES, type ConfigV1, type ForgeRunConfig,
} from "../../src/contracts/config.js";
import { configuredRoute, configuredRoutes } from "../helpers/dispatch-routes.js";

const template = () => readFile(new URL("../../assets/config.template.yaml", import.meta.url), "utf8");

describe("config template", () => {
  it("parses and resolves routes for claude, antigravity, and codex producers", async () => {
    const config = parseConfigYaml(await template(), "config.template.yaml");

    // Claude host
    expect(configuredRoute(config, "phase-impl", "counter-reviewer", "claude")).toMatchObject({
      model: "gpt-6.2-sol",
      effort: "high",
      family: "codex",
      adapter: "codex-cli",
    });
    expect(configuredRoute(config, "phase-impl", "adjudicator", "claude")).toMatchObject({
      model: "gemini-4-hydrogen-high",
      effort: "high",
      family: "gemini",
      adapter: "antigravity-cli",
    });

    // Antigravity host (multi-reviewer)
    expect(configuredRoutes(config, "phase-impl", "counter-reviewer", "antigravity")).toEqual([
      { model: "gpt-6.2-sol", effort: "high", family: "codex", adapter: "codex-cli" },
      { model: "claude-opus-5-5", effort: "medium", family: "claude", adapter: "claude-cli" },
    ]);
    expect(configuredRoute(config, "phase-impl", "adjudicator", "antigravity")).toMatchObject({
      model: "gemini-4-hydrogen-high",
      effort: "high",
      family: "gemini",
      adapter: "antigravity-cli",
    });

    // Codex host
    expect(configuredRoute(config, "phase-impl", "counter-reviewer", "codex")).toMatchObject({
      model: "claude-opus-5-5",
      effort: "medium",
      family: "claude",
      adapter: "claude-cli",
    });
    expect(configuredRoute(config, "phase-impl", "adjudicator", "codex")).toMatchObject({
      model: "gemini-4-hydrogen-high",
      effort: "high",
      family: "gemini",
      adapter: "antigravity-cli",
    });

    // Fallback roles
    expect(configuredRoute(config, "phase-impl", "counter-reviewer")).toMatchObject({
      model: "gpt-6.2-sol",
      effort: "high",
    });

    expect(config.approval_rules).toEqual({
      subjects: [],
      content: [
        { paths: ["**/*.sql"] },
      ],
    });
  });

  it("writes standalone routing, approval, and orchestrated-run keys", async () => {
    const config = parseConfigYaml(await template(), "config.template.yaml");

    expect(Object.keys(config).sort()).toEqual(["approval_rules", "producers", "roles", "run", "schema_version"]);
    expect(Object.keys(config.roles).sort()).toEqual([...ROUTING_ROLES].sort());
    for (const host of ["claude", "codex", "antigravity"] as const) {
      expect(Object.keys(config.producers?.[host] ?? {}).every((role) => role === "counter-reviewers" || (ROUTING_ROLES as readonly string[]).includes(role))).toBe(true);
    }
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

  it("still accepts legacy run blocks without changing standalone producer routes", async () => {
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
    const base = withRunBlock(undefined);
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
    const clean = parseConfigYaml(base);
    expect(configuredRoutes(config, "phase-impl", "counter-reviewer", "claude"))
      .toEqual(configuredRoutes(clean, "phase-impl", "counter-reviewer", "claude"));
  });

  it("reads a config written by the earlier template and resolves the same routes", async () => {
    const legacySource = await readFile(new URL("../fixtures/foundation/config/legacy-template.yaml", import.meta.url), "utf8");
    // The fixture is the template as shipped before review dropped the task workflow's keys.
    for (const key of ["implementation:", "test-reviewer:", "effort-reviewer:", "max_attempts:", "repositories:", "subjects: [prd, design]"]) {
      expect(legacySource).toContain(key);
    }
    const legacy = parseConfigYaml(legacySource, "legacy-template.yaml");
    expect(legacy.implementation).toBeDefined();
    expect(legacy.roles["test-reviewer"]).toBeDefined();
    expect(legacy.roles["effort-reviewer"]).toBeDefined();
    const current = parseConfigYaml(await template(), "config.template.yaml");
    const routes = (config: ConfigV1) => (["phase-design", "phase-impl"] as const).flatMap((stage) =>
      ([undefined, "claude", "codex", "antigravity"] as const).flatMap((host) =>
        ROUTING_ROLES.map((role) => ({ stage, host, role, routes: configuredRoutes(config, stage, role, host) }))));
    // After the fixture was written, the constitution reviewer's shipped route moved to Gemini 4 Hydrogen and the GPT
    // reviewers moved from Sol 6.1 to Sol 6.2; a repository that still has the earlier template keeps the routes it
    // names. Apart from the Sol model version, every other role resolves identically.
    const unchanged = (config: ConfigV1) => routes(config).filter((entry) => entry.role !== "adjudicator").map((entry) => ({
      ...entry,
      routes: entry.routes.map((route) => route.model === "gpt-6.1-sol" ? { ...route, model: "gpt-6.2-sol" } : route),
    }));
    expect(unchanged(legacy)).toEqual(unchanged(current));
    expect(configuredRoute(legacy, "phase-impl", "counter-reviewer", "claude")).toMatchObject({ model: "gpt-6.1-sol", effort: "high" });
    expect(configuredRoute(legacy, "phase-impl", "adjudicator", "claude")).toMatchObject({ model: "claude-opus-5-5", effort: "high" });
  });
});
