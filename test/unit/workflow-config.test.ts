import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { FORGE_RUN_ROLES, isForgeRunConfig, parseConfigV1, parseConfigYaml } from "../../src/contracts/config.js";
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
  it("accepts only role and phase model/effort selection", async () => {
    const config = parseConfigYaml(await fixture("config/valid.yaml"));
    const cr = config.overrides?.design?.["counter-reviewer"];
    expect(Array.isArray(cr) ? cr[0]?.effort : cr?.effort).toBe("xhigh");
  });

  it("accepts the retired producer role on read and rejects unknown roles still", () => {
    // Configs pinned before the producer role was removed round-trip unchanged; the key is
    // accepted and ignored because the producer is the connected host, never a config role.
    const retired = parseConfigYaml('schema_version: "1"\nroles:\n  producer:\n    model: gpt-example\n    effort: high\n  counter-reviewer:\n    model: claude-example\n    effort: high\n');
    expect(retired.roles.producer).toMatchObject({ model: "gpt-example", effort: "high" });
    expect(() => parseConfigYaml(JSON.stringify({
      schema_version: "1", roles: { prodcer: { model: "example", effort: "high" } },
    }))).toThrow();
  });

  it("rejects repository and model-family authority", async () => {
    const source = await fixture("config/invalid-authority.yaml");
    expect(() => parseConfigYaml(source)).toThrow();
  });

  it("rejects task, host, unknown role, and unknown phase keys", () => {
    const route = { model: "example", effort: "high" };
    for (const invalid of [
      { schema_version: "1", task: "other", roles: {} },
      { schema_version: "1", host: "codex", roles: {} },
      { schema_version: "1", roles: { reviewer: route } },
      { schema_version: "1", roles: {}, overrides: { release: { "counter-reviewer": route } } },
    ]) expect(() => parseConfigYaml(JSON.stringify(invalid))).toThrow();
  });

  describe("orchestrated run routing", () => {
    const step = { cli: "codex", model: "gpt-6.2-sol", effort: "medium" };
    const parseRun = (run: unknown) => parseConfigV1({ schema_version: "1", roles: {}, run });

    it("parses forge roles with escalate and compaction, keeping standalone keys", () => {
      const run = {
        roles: { implementer: { ...step, cli: "claude", escalate: [{ ...step, effort: "high" }] }, adjudicator: step },
        compaction: { default: { max_percent: 60 }, models: { "gpt-6.2-sol": { max_tokens: 200000 } } },
      };
      const config = parseConfigV1({
        schema_version: "1", roles: {}, run,
        producers: { claude: { adjudicator: { model: "x", effort: "high" } } },
        approval_rules: { subjects: ["phase-impl"], content: [] },
      });
      expect(config.run).toEqual(run);
      expect(config.run && isForgeRunConfig(config.run)).toBe(true);
      expect(config.producers?.claude?.adjudicator).toEqual({ model: "x", effort: "high" });
      expect(parseRun({ roles: { orchestrator: step } }).run).toEqual({ roles: { orchestrator: step } });
      expect(parseRun({ compaction: { default: { max_tokens: 1 } } }).run).toEqual({ compaction: { default: { max_tokens: 1 } } });
      for (const role of FORGE_RUN_ROLES) expect(() => parseRun({ roles: { [role]: step } })).not.toThrow();
    });

    it("preserves legacy run routes and tells them apart from forge config", () => {
      const legacy = { designer: { model: "m", effort: "high" }, implementer: { model: "n", effort: "high" } };
      const config = parseRun(legacy);
      expect(config.run).toEqual(legacy);
      expect(config.run && isForgeRunConfig(config.run)).toBe(false);
      expect(() => parseRun({ ...legacy, task: "x" })).toThrow();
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
    expectPreflightedBoundary(parseConfigV1, { schema_version: "1", roles: {} }, "schema_version");
  });
});
