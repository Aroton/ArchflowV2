import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { FORGE_PANEL_ROLES, FORGE_RUN_ROLES, parseConfigV1, parseConfigYaml, RETIRED_CONFIG_KEYS } from "../../src/contracts/config.js";
import { PlainJsonError } from "../../src/contracts/plain-json.js";

const fixture = (path: string) => readFile(new URL(`../fixtures/foundation/${path}`, import.meta.url), "utf8");

function expectPreflightedBoundary(
  parser: (value: unknown) => unknown,
  valid: Record<string, unknown>,
  accessorKey: string
): void {
  expect(() => parser(Object.create(valid))).toThrow(PlainJsonError);

  let getterCalls = 0;
  const accessor = { ...valid };
  Object.defineProperty(accessor, accessorKey, {
    enumerable: true,
    get: () => {
      getterCalls += 1;
      return valid[accessorKey];
    }
  });
  expect(() => parser(accessor)).toThrow(PlainJsonError);
  expect(getterCalls).toBe(0);

  const dangerous = structuredClone(valid);
  Object.defineProperty(dangerous, "constructor", { enumerable: true, value: "forbidden" });
  expect(() => parser(dangerous)).toThrow(PlainJsonError);
  expect(() => parser({ ...structuredClone(valid), unsupported: 1n })).toThrow(PlainJsonError);
}

describe("model routing configuration", () => {
  it("accepts run routes and approval rules", async () => {
    const config = parseConfigYaml(await fixture("config/valid.yaml"));
    expect(config.run?.roles?.["reviewer-1"]?.effort).toBe("xhigh");
    expect(config.approval_rules?.subjects).toEqual(["phase-design"]);
  });

  it("refuses every retired key with the init --force remedy, and rejects unknown top-level keys", () => {
    // The standalone review's routing and the task workflow's keys are retired: a config that still
    // carries one is refused, naming the key and how to refresh the file, never half-read.
    for (const key of RETIRED_CONFIG_KEYS) {
      expect(() => parseConfigV1({ schema_version: "1", [key]: {} }), key).toThrow(new RegExp(`retired config key \`${key}\`.*init --force`, "u"));
    }
    expect(() => parseConfigYaml('schema_version: "1"\nroles:\n  counter-reviewer:\n    model: x\n    effort: high\nproducers: {}\n'))
      .toThrow("retired config keys `roles`, `producers`");
    expect(() => parseConfigYaml(JSON.stringify({ schema_version: "1", prodcers: {} }))).toThrow();
  });

  it("rejects repository and model-family authority", async () => {
    const source = await fixture("config/invalid-authority.yaml");
    expect(() => parseConfigYaml(source)).toThrow();
  });

  it("rejects task and host keys", () => {
    for (const invalid of [
      { schema_version: "1", task: "other" },
      { schema_version: "1", host: "codex" },
    ]) expect(() => parseConfigYaml(JSON.stringify(invalid))).toThrow();
  });

  describe("orchestrated run routing", () => {
    const step = { cli: "codex", model: "gpt-6.2-sol", effort: "medium" };
    const parseRun = (run: unknown) => parseConfigV1({ schema_version: "1", run });

    it("parses forge roles with escalate and compaction beside approval rules", () => {
      const run = {
        roles: { implementer: { ...step, cli: "claude", escalate: [{ ...step, effort: "high" }] }, adjudicator: step },
        compaction: { default: { max_percent: 60 }, models: { "gpt-6.2-sol": { max_tokens: 200000 } } },
      };
      const config = parseConfigV1({
        schema_version: "1", run,
        approval_rules: { subjects: ["phase-impl"], content: [] },
      });
      expect(config.run).toEqual(run);
      expect(parseRun({ roles: { orchestrator: step } }).run).toEqual({ roles: { orchestrator: step } });
      expect(parseRun({ compaction: { default: { max_tokens: 1 } } }).run).toEqual({ compaction: { default: { max_tokens: 1 } } });
      for (const role of FORGE_RUN_ROLES) {
        const route = (FORGE_PANEL_ROLES as readonly string[]).includes(role) ? [step] : step;
        expect(() => parseRun({ roles: { [role]: route } })).not.toThrow();
      }
    });

    it("takes a panel role as a list of seats on distinct clis, and no other shape", () => {
      const seats = [step, { ...step, cli: "claude" }, { ...step, cli: "antigravity" }];
      expect(parseRun({ roles: { "solution-research": seats } }).run).toEqual({ roles: { "solution-research": seats } });
      expect(() => parseRun({ roles: { "alternative-design": [step, { ...step, model: "other" }] } })).toThrow(/different cli/u);
      for (const bad of [step, [], [{ ...step, escalate: [step] }]]) {
        expect(() => parseRun({ roles: { "solution-research": bad } }), JSON.stringify(bad)).toThrow();
      }
      expect(() => parseRun({ roles: { implementer: [step] } })).toThrow();
    });

    it("refuses the retired designer/implementer route map with the init --force remedy", () => {
      expect(() => parseRun({ designer: { model: "m", effort: "high" }, implementer: { model: "n", effort: "high" } }))
        .toThrow(/retired route map.*init --force/u);
    });

    it("rejects unknown keys, provider, unknown clis, empty and malformed forms", () => {
      for (const run of [
        {},
        { roles: {} , extra: 1 },
        { roles: { reviewer: step } },
        { roles: { implementer: { ...step, provider: "zai" } } },
        { roles: { implementer: { model: "m", effort: "high" } } },
        { roles: { implementer: { ...step, cli: "gemini" } } },
        { roles: { implementer: { ...step, model: "  " } } },
        { roles: { implementer: { ...step, escalate: [] } } },
        { roles: { implementer: { ...step, escalate: [{ ...step, escalate: [step] }] } } },
        { compaction: {} },
        { compaction: { default: {} } },
        { compaction: { default: { max_percent: 0 } } },
        { compaction: { default: { max_percent: 101 } } },
        { compaction: { default: { max_tokens: 1.5 } } },
        { compaction: { default: { max_percent: 60, max_tokens: 0 } } },
        { compaction: { default: { max_percent: 60 }, models: { "  ": { max_percent: 60 } } } },
        { compaction: { default: { max_percent: 60 }, models: { m: {} } } },
        { compaction: { default: { max_percent: 60 }, extra: 1 } },
      ]) expect(() => parseRun(run), JSON.stringify(run)).toThrow();
    });
  });

  it("plain-JSON preflights the direct unknown boundary without invoking getters", () => {
    expectPreflightedBoundary(parseConfigV1, { schema_version: "1" }, "schema_version");
  });
});
