import { z } from "zod";

import { assertPlainJson } from "./plain-json.js";
import { parseSingleYamlDocument } from "./yaml.js";

/**
 * Config is read tolerantly and written minimally. Repositories initialized by older templates
 * carry keys nothing reads any more; they parse and are ignored, so those configs keep working.
 * The shipped template no longer writes them. The legacy allowance:
 * - top level: `roles`, `producers` and `overrides` (the retired standalone review's routing),
 *   `implementation`, `repositories` and `max_attempts` accept any value, and `run` accepts the
 *   older route map beside the forge shape (`roles` + `compaction`) the template now writes;
 * - `approval_rules.subjects`: `prd` and `design` are accepted and never match, because a plan
 *   is evaluated as `phase-design` and a task's implementation as `phase-impl`.
 */

const REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
export const WORKFLOW_SUBJECTS = ["prd", "design", "phase-design", "phase-impl"] as const;
export type WorkflowSubject = (typeof WORKFLOW_SUBJECTS)[number];

const runRouteSchema = z.object({
  model: z.string().min(1).regex(/\S/, "model must contain a non-whitespace character"),
  effort: z.enum(REASONING_EFFORTS),
}).strict();
const legacyRunRoutesSchema = z.object({
  designer: runRouteSchema,
  implementer: runRouteSchema,
  explorer: runRouteSchema.optional(),
  "milestone-planner": runRouteSchema.optional(),
  "fidelity-reviewer": runRouteSchema.optional(),
  "runtime-reviewer": runRouteSchema.optional(),
  "hard-task-implementer": runRouteSchema.optional(),
  "hard-task-reviewer": runRouteSchema.optional(),
  "task-reviewer": runRouteSchema.optional(),
  "second-opinion-reviewer": runRouteSchema.optional(),
  "test-reviewer": runRouteSchema.optional(),
  "minor-fix-verifier": runRouteSchema.optional(),
  "major-fix-verifier": runRouteSchema.optional(),
}).strict().refine(
  (routes) => !routes["task-reviewer"] || !routes["second-opinion-reviewer"] ||
    routes["task-reviewer"].model !== routes["second-opinion-reviewer"].model,
  { message: "task reviewers must use distinct models", path: ["second-opinion-reviewer"] },
);

/**
 * Orchestrated-run (Archforge) routing. Forge routes name a `cli`. Every role is optional so
 * a repository overrides any subset and inherits the rest from the bundled template. `escalate`
 * lists the ordered fallbacks the orchestrator moves to when a task needs a stronger route.
 */
export const FORGE_CLI_PROVIDERS = ["claude", "codex", "antigravity"] as const;
export const FORGE_RUN_ROLES = [
  "orchestrator", "first-plan", "milestone-detail", "plan-review", "implementer",
  "reviewer-1", "reviewer-2", "verifier-fast", "verifier-deep", "merge-reviewer",
  "gate-fidelity", "gate-architecture", "gate-dogfood", "gate-runtime", "deferral", "adjudicator",
] as const;
export type ForgeRunRole = (typeof FORGE_RUN_ROLES)[number];

const nonEmptyString = z.string().min(1).regex(/\S/, "value must contain a non-whitespace character");

export const forgeRunStepSchema = z.object({
  cli: z.enum(FORGE_CLI_PROVIDERS),
  model: nonEmptyString,
  effort: z.enum(REASONING_EFFORTS),
}).strict();

export const forgeRunRouteSchema = forgeRunStepSchema.extend({
  escalate: z.array(forgeRunStepSchema).min(1).optional(),
}).strict();

const forgeRunRolesSchema = z.object(
  Object.fromEntries(FORGE_RUN_ROLES.map((role) => [role, forgeRunRouteSchema.optional()])) as
    Record<ForgeRunRole, z.ZodOptional<typeof forgeRunRouteSchema>>,
).strict();

export const compactionThresholdSchema = z.object({
  max_tokens: z.number().int().positive().safe().optional(),
  max_percent: z.number().positive().max(100).optional(),
}).strict().refine(
  (threshold) => threshold.max_tokens !== undefined || threshold.max_percent !== undefined,
  "compaction threshold must specify max_tokens or max_percent",
);

const forgeCompactionSchema = z.object({
  default: compactionThresholdSchema,
  models: z.record(nonEmptyString, compactionThresholdSchema).optional(),
}).strict();

const forgeRunConfigSchema = z.object({
  roles: forgeRunRolesSchema.optional(),
  compaction: forgeCompactionSchema.optional(),
}).strict().refine(
  (run) => run.roles !== undefined || run.compaction !== undefined,
  "run config must specify roles or compaction",
);

export type ForgeRunConfig = z.infer<typeof forgeRunConfigSchema>;
export type LegacyRunRoutes = z.infer<typeof legacyRunRoutesSchema>;

/** The two `run:` shapes are disjoint: legacy requires `designer`/`implementer`, forge allows only `roles`/`compaction`. */
export function isForgeRunConfig(run: ForgeRunConfig | LegacyRunRoutes): run is ForgeRunConfig {
  return "roles" in run || "compaction" in run;
}

/**
 * Declarative approval triggers: `subjects` names review subjects that always need a human
 * (`phase-design` for a plan review, `phase-impl` for an implementation review); `content` names
 * path globs whose change needs one. Evaluation lives in `src/policy/approval-rules.ts`. Both
 * lists are human-authored config, so their order is free; `subjects` rejects repeats, and
 * nothing here demands a sorted hand.
 */
const approvalRulesSchema = z.object({
  subjects: z.array(z.enum(WORKFLOW_SUBJECTS))
    .refine((subjects) => new Set(subjects).size === subjects.length, "approval rule subjects must not repeat"),
  content: z.array(z.object({
    paths: z.array(z.string().min(1).regex(/\S/u, "path pattern must contain a non-whitespace character")),
  }).strict()),
}).strict();

export const configV1Schema = z.object({
  schema_version: z.literal("1"),
  run: z.union([forgeRunConfigSchema, legacyRunRoutesSchema]).optional(),
  approval_rules: approvalRulesSchema.optional(),
  // Legacy, accepted with any value and ignored (see above).
  roles: z.unknown().optional(),
  producers: z.unknown().optional(),
  overrides: z.unknown().optional(),
  max_attempts: z.unknown().optional(),
  repositories: z.unknown().optional(),
  implementation: z.unknown().optional(),
}).strict();

export type ConfigV1 = z.infer<typeof configV1Schema>;

export function parseConfigV1(value: unknown): ConfigV1 {
  assertPlainJson(value, "config");
  return configV1Schema.parse(value);
}

export function parseConfigYaml(source: string, label = "config.yaml"): ConfigV1 {
  return parseConfigV1(parseSingleYamlDocument(source, label));
}
