import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { parseConfigYaml, ROUTING_ROLES, type ConfigV1 } from "../../src/contracts/config.js";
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
    expect(configuredRoute(config, "phase-impl", "test-reviewer")).toMatchObject({
      model: "gpt-6.2-sol",
      effort: "low",
      family: "codex",
      adapter: "codex-cli",
    });

    expect(config.approval_rules).toEqual({
      subjects: [],
      content: [
        { paths: ["**/*.sql"] },
      ],
    });
  });

  it("writes standalone and T3 routing keys", async () => {
    const config = parseConfigYaml(await template(), "config.template.yaml");

    expect(Object.keys(config).sort()).toEqual(["approval_rules", "producers", "roles", "run", "schema_version"]);
    expect(Object.keys(config.roles).sort()).toEqual([...ROUTING_ROLES].sort());
    for (const host of ["claude", "codex", "antigravity"] as const) {
      expect(Object.keys(config.producers?.[host] ?? {}).every((role) => role === "counter-reviewers" || (ROUTING_ROLES as readonly string[]).includes(role))).toBe(true);
    }
  });

  it("accepts T3 worker routes without changing standalone producer routes", async () => {
    const source = await template();
    const config = parseConfigYaml(source);
    expect(config.run).toMatchObject({
      designer: { model: "claude-fable-5-2", effort: "high" },
      implementer: { model: "gpt-6.2-sol", effort: "high" },
    });
    expect(config.run?.["task-reviewer"]).toEqual({ model: "claude-opus-5-5", effort: "high" });
    expect(config.run?.["second-opinion-reviewer"]).toEqual({ model: "gpt-6.2-astra", effort: "high" });
    expect(() => parseConfigYaml(source.replace(
      "second-opinion-reviewer: { model: gpt-6.2-astra",
      "second-opinion-reviewer: { model: claude-opus-5-5",
    )))
      .toThrow("task reviewers must use distinct models");
    const { run: _run, ...legacy } = config;
    expect(configuredRoutes(config, "phase-impl", "counter-reviewer", "claude"))
      .toEqual(configuredRoutes(legacy, "phase-impl", "counter-reviewer", "claude"));
    expect(() => parseConfigYaml(source.replace("\nrun:\n", "\nrun:\n  orchestrator: { model: gpt-6.2-sol, effort: high }\n")))
      .toThrow();
  });

  it("reads a config written by the earlier template and resolves the same routes", async () => {
    const legacySource = await readFile(new URL("../fixtures/foundation/config/legacy-template.yaml", import.meta.url), "utf8");
    // The fixture is the template as shipped before review dropped the task workflow's keys.
    for (const key of ["implementation:", "effort-reviewer:", "max_attempts:", "repositories:", "subjects: [prd, design]"]) {
      expect(legacySource).toContain(key);
    }
    const legacy = parseConfigYaml(legacySource, "legacy-template.yaml");
    expect(legacy.implementation).toBeDefined();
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
