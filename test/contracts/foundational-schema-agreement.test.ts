import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { configV1Schema } from "../../src/contracts/config.js";
import { constitutionRuleV1Schema } from "../../src/contracts/constitution.js";
import { assertZodAgreement, createJsonSchemaValidator } from "../helpers/json-schema.js";

const schema = async (name: string) => JSON.parse(await readFile(new URL(`../../src/contracts/schemas/v1/${name}.schema.json`, import.meta.url), "utf8")) as object;

describe("normative foundational JSON Schemas agree with Zod mirrors", () => {
  it("agrees for routing boundaries", async () => {
    const validator = createJsonSchemaValidator(await schema("config"));
    const valid = { schema_version: "1" };
    expect(assertZodAgreement(valid, validator, configV1Schema)).toEqual(valid);
    // The declarative approval triggers: subject list order is free (human-authored config), an
    // empty section is the autonomous default, and the content globs are plain non-empty strings.
    const rules = { subjects: ["phase-impl", "phase-design"], content: [{ paths: ["**/*.sql"] }, { paths: ["docs/**"] }] };
    expect(assertZodAgreement({ ...valid, approval_rules: rules }, validator, configV1Schema))
      .toEqual({ ...valid, approval_rules: rules });
    expect(assertZodAgreement({ ...valid, approval_rules: { subjects: [], content: [] } }, validator, configV1Schema))
      .toEqual({ ...valid, approval_rules: { subjects: [], content: [] } });
    for (const invalid of [
      { ...valid, repository: "/tmp/repo" },
      { ...valid, prodcers: {} },
      // Keys older templates wrote are retired: refused, not ignored.
      { ...valid, max_attempts: 5 },
      { ...valid, repositories: { apis: { path: "../apis" } } },
      { ...valid, implementation: "anything" },
      { ...valid, roles: { "counter-reviewer": { model: "gpt-6.2-sol", effort: "high" } } },
      { ...valid, producers: { claude: {} } },
      { ...valid, overrides: { "phase-impl": {} } },
      { ...valid, approval_rules: { subjects: ["prd", "design"], content: [] } },
      { ...valid, approval_rules: { subjects: ["explore"], content: [] } },
      { ...valid, approval_rules: { subjects: ["phase-impl", "PHASE-IMPL"], content: [] } },
      { ...valid, approval_rules: { subjects: [], content: [{ paths: ["**/*.sql"], note: "x" }] } },
      { ...valid, approval_rules: { subjects: [], content: [{ paths: ["   "] }] } },
      { ...valid, approval_rules: { subjects: [] } },
      { ...valid, approval_rules: { content: [], subjects: [], extra: true } },
    ]) expect(() => assertZodAgreement(invalid, validator, configV1Schema)).toThrow(/schema validation failed|additional properties/);
    // A repeated subject is the one rule the generated document cannot see: uniqueness keywords
    // are retired from generation, so Ajv accepts and only the Zod authority rejects.
    const repeated = { ...valid, approval_rules: { subjects: ["phase-impl", "phase-design", "phase-impl"], content: [] } };
    const before = structuredClone(repeated);
    expect(validator.validate(repeated)).toBe(true);
    expect(configV1Schema.safeParse(repeated).success).toBe(false);
    expect(repeated).toEqual(before);
  });

  it("agrees for orchestrated run routing and refuses the retired run map", async () => {
    const validator = createJsonSchemaValidator(await schema("config"));
    const base = { schema_version: "1" };
    const step = { cli: "claude", model: "claude-opus-5-5", effort: "high" };
    for (const run of [
      { roles: { implementer: { ...step, escalate: [{ ...step, effort: "xhigh" }] }, adjudicator: step } },
      { compaction: { default: { max_percent: 60 }, models: { "gpt-6.2-sol": { max_tokens: 200000, max_percent: 60 } } } },
      { roles: { orchestrator: step }, compaction: { default: { max_tokens: 100 } } },
    ]) expect(assertZodAgreement({ ...base, run }, validator, configV1Schema)).toEqual({ ...base, run });
    for (const run of [
      { roles: { reviewer: step } },
      { roles: { implementer: { ...step, provider: "zai" } } },
      { roles: { implementer: { model: "m", effort: "high" } } },
      { roles: { implementer: { ...step, cli: "gemini" } } },
      { roles: { implementer: { ...step, escalate: [] } } },
      { roles: { implementer: { ...step, escalate: [{ ...step, escalate: [step] }] } } },
      { roles: {}, extra: 1 },
      { compaction: { default: { max_percent: 0 } } },
      { compaction: { default: { max_percent: 101 } } },
      { compaction: { default: { max_tokens: 1.5 } } },
      { compaction: { models: { m: { max_percent: 60 } } } },
      { designer: { model: "m", effort: "high" } },
    ]) expect(() => assertZodAgreement({ ...base, run }, validator, configV1Schema), JSON.stringify(run)).toThrow(/schema validation failed|additional properties/);
    // Refinements the generated document cannot express: Ajv accepts, only the Zod authority rejects.
    for (const run of [
      {},
      { roles: { orchestrator: step }, compaction: { default: {} } },
      { compaction: { default: { max_percent: 60 }, models: { m: {} } } },
    ]) {
      const candidate = { ...base, run };
      const before = structuredClone(candidate);
      expect(validator.validate(candidate), JSON.stringify(run)).toBe(true);
      expect(configV1Schema.safeParse(candidate).success, JSON.stringify(run)).toBe(false);
      expect(candidate).toEqual(before);
    }
  });

  it("agrees for constitution rule shapes", async () => {
    const constitutionValidator = createJsonSchemaValidator(await schema("constitution-rule"));
    const rule = { id: "stable-rule", version: 1, status: "active", text: "Preserve this invariant." };
    expect(assertZodAgreement(rule, constitutionValidator, constitutionRuleV1Schema)).toEqual(rule);
    expect(() => assertZodAgreement({ ...rule, version: 0 }, constitutionValidator, constitutionRuleV1Schema)).toThrow();
  });
});
