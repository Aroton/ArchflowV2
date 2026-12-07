import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * Spawned reviewers read these files as their criteria, and nothing parses them at runtime, so
 * this is the check that a rubric edit still leaves a usable list of criteria.
 */
describe("shipped review rubrics", () => {
  for (const name of ["implementation.yaml", "simple-plan.yaml"]) {
    it(`${name} holds uniquely named criteria, each with text and a blocking flag`, async () => {
      const rubric = parse(await readFile(new URL(`../../assets/rubrics/${name}`, import.meta.url), "utf8")) as {
        schema_version: unknown;
        criteria: Array<{ id: unknown; text: unknown; blocking: unknown }>;
      };
      expect(rubric.schema_version).toBe("1");
      expect(rubric.criteria.length).toBeGreaterThan(0);
      for (const criterion of rubric.criteria) {
        expect(criterion.id).toMatch(/^[a-z][a-z0-9-]*$/u);
        expect(typeof criterion.text === "string" && criterion.text.trim() !== "", String(criterion.id)).toBe(true);
        expect(typeof criterion.blocking, String(criterion.id)).toBe("boolean");
      }
      const ids = rubric.criteria.map((criterion) => criterion.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  }
});
