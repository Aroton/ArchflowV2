import { describe, expect, it } from "vitest";

import { PROJECT_ERROR_DEFINITIONS, createProjectError, parseProjectError } from "../../src/contracts/errors.js";

describe("error registry", () => {
  it("is exhaustive and recursively immutable at definition boundaries", () => {
    expect(Object.keys(PROJECT_ERROR_DEFINITIONS)).toEqual(["CONTRACT_INVALID", "CONFIG_INVALID", "REPOSITORY_NOT_FOUND", "IO_ERROR"]);
    // Retired with the standalone review's reviewer dispatch: Archforge launches the reviewer CLIs now.
    for (const retired of ["CLI_MISSING", "TIMEOUT", "CANCELLED", "RATE_LIMITED", "MODEL_OUTPUT_INVALID", "PROCESS_FAILED"]) {
      expect(Object.keys(PROJECT_ERROR_DEFINITIONS)).not.toContain(retired);
    }
    // The staged-request kinds retired with the local staging path.
    expect(Object.keys(PROJECT_ERROR_DEFINITIONS)).not.toContain("STAGED_REQUEST_NOT_FOUND");
    // Retired with the byte pin: config became an editable input, so no comparison fires.
    expect(Object.keys(PROJECT_ERROR_DEFINITIONS)).not.toContain("PINNED_CONFIG_MISMATCH");
    expect(Object.keys(PROJECT_ERROR_DEFINITIONS)).not.toContain("STAGED_REQUEST_MISMATCH");
    expect(Object.isFrozen(PROJECT_ERROR_DEFINITIONS)).toBe(true);
    expect(Object.isFrozen(PROJECT_ERROR_DEFINITIONS.IO_ERROR)).toBe(true);
    expect(Object.isFrozen(PROJECT_ERROR_DEFINITIONS.IO_ERROR.parameter_parser)).toBe(true);
  });

  it("constructs only registry-correlated serialized values", () => {
    const failure = createProjectError("IO_ERROR", { operation: "initialize-repository", attempt: 2 });
    expect(failure).toEqual({ schema_version: "1", code: "IO_ERROR", owner: "repository", retryable: true, diagnostic: { template_id: "IO_ERROR", parameters: { operation: "initialize-repository", attempt: 2 } }, next_action: "retry-unchanged-attempt" });
    expect(parseProjectError(failure)).toBe(failure);
    expect(() => parseProjectError({ ...failure, retryable: false })).toThrow();
    expect(() => createProjectError("IO_ERROR", { operation: "initialize-repository", attempt: 2, raw_exception: "secret" } as never)).toThrow();
    const reordered = { next_action: failure.next_action, diagnostic: { parameters: { attempt: 2, operation: "initialize-repository" }, template_id: failure.code }, retryable: failure.retryable, owner: failure.owner, code: failure.code, schema_version: failure.schema_version };
    expect(parseProjectError(reordered)).toBe(reordered);
  });

  it("rejects a serialized value whose code the registry does not declare", () => {
    const failure = createProjectError("IO_ERROR", { operation: "initialize-repository", attempt: 2 });
    expect(() => parseProjectError({ ...failure, code: "NOT_A_CODE", diagnostic: { ...failure.diagnostic, template_id: "NOT_A_CODE" } })).toThrow("unknown code");
  });
});
