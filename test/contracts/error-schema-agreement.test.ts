import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { createJsonSchemaValidator } from "../helpers/json-schema.js";
import projectErrorSchema from "../../src/contracts/schemas/v1/project-error.schema.json" with { type: "json" };
import { PROJECT_ERROR_DEFINITIONS, createProjectError, parseProjectError, type ProjectError, type ProjectErrorCode } from "../../src/contracts/errors.js";

const D = "a".repeat(64);
const projectValidator = createJsonSchemaValidator(projectErrorSchema);
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");

/** One valid serialized value per registered code; the mapped type keeps the table exhaustive. */
const samples: { readonly [K in ProjectErrorCode]: Extract<ProjectError, { code: K }> } = {
  CONTRACT_INVALID: createProjectError("CONTRACT_INVALID", { issue_code: "local-command-invalid", issues: ["unknown archflow-local command"] }),
  CONFIG_INVALID: createProjectError("CONFIG_INVALID", { issue_code: "config-schema-invalid" }),
  REPOSITORY_NOT_FOUND: createProjectError("REPOSITORY_NOT_FOUND", { repository_candidate_digest: D }),
  IO_ERROR: createProjectError("IO_ERROR", { operation: "initialize-repository", attempt: 1 }),
};

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

describe("error JSON Schema authority", () => {
  it("agrees with the exhaustive serialized error registry on every code", () => {
    expect(Object.keys(samples)).toEqual(Object.keys(PROJECT_ERROR_DEFINITIONS));
    for (const sample of Object.values(samples)) {
      expect(projectValidator.validate(sample), `${sample.code}: ${JSON.stringify(projectValidator.validate.errors)}`).toBe(true);
      expect(parseProjectError(sample)).toBe(sample);
      for (const forged of [
        { ...sample, owner: "protocol" },
        { ...sample, retryable: !sample.retryable },
        { ...sample, next_action: "stop-and-inspect" },
        { ...sample, diagnostic: { ...sample.diagnostic, parameters: { ...sample.diagnostic.parameters, raw_exception: "secret" } } },
      ]) {
        expect(projectValidator.validate(forged), sample.code).toBe(false);
        expect(() => parseProjectError(forged), sample.code).toThrow();
      }
    }
  });

  it("publishes exactly one variant per registered code and rejects any other code", () => {
    const published = (projectErrorSchema.anyOf as readonly { readonly $ref: string }[]).map((entry) => entry.$ref.replace("#/$defs/E_", ""));
    expect(published).toEqual(Object.keys(PROJECT_ERROR_DEFINITIONS));
    const unregistered = { ...samples.IO_ERROR, code: "NOT_A_CODE", diagnostic: { ...samples.IO_ERROR.diagnostic, template_id: "NOT_A_CODE" } };
    expect(projectValidator.validate(unregistered)).toBe(false);
    expect(() => parseProjectError(unregistered)).toThrow();
  });

  it("registers exactly the codes that surviving source constructs", () => {
    const constructed = new Set<string>();
    for (const file of sourceFiles(sourceRoot)) {
      const calls = [...readFileSync(file, "utf8").matchAll(/\bcreateProjectError\(\s*(?:"(?<code>[A-Z_]+)")?/gu)];
      for (const call of calls) {
        const code = call.groups?.["code"];
        // A computed code would escape this scan, so every caller must name a literal.
        if (code === undefined) throw new TypeError(`${file} constructs a project error from a non-literal code`);
        constructed.add(code);
      }
    }
    expect([...constructed].sort()).toEqual(Object.keys(PROJECT_ERROR_DEFINITIONS).sort());
  });

  it("publishes the bounded optional CONFIG_INVALID issue list", () => {
    const error = createProjectError("CONFIG_INVALID", {
      issue_code: "config-schema-invalid",
      issues: ["repositories.apis.path: invalid declaration"],
    });
    expect(projectValidator.validate(error), JSON.stringify(projectValidator.validate.errors)).toBe(true);
    expect(projectValidator.validate({
      ...error,
      diagnostic: {
        ...error.diagnostic,
        parameters: { ...error.diagnostic.parameters, issues: Array.from({ length: 6 }, () => "invalid") },
      },
    })).toBe(false);
  });
});
