import { z } from "zod";

import { assertPlainJson } from "./plain-json.js";
import { parseSingleYamlDocument } from "./yaml.js";

/**
 * Keys earlier templates wrote that nothing reads any more: the standalone review's routing
 * (`roles`, `producers`, `overrides`) and the task workflow's `implementation`, `repositories` and
 * `max_attempts`. A config that still carries one is refused with the fix, rather than half-read:
 * `archflow-local init --force` replaces `.archflow/config.yaml` with the current template.
 */
export const RETIRED_CONFIG_KEYS = ["roles", "producers", "overrides", "implementation", "repositories", "max_attempts"] as const;
const REINIT = "re-run `archflow-local init --force` to replace .archflow/config.yaml with the current template";

const REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
export const WORKFLOW_SUBJECTS = ["phase-design", "phase-impl"] as const;
export type WorkflowSubject = (typeof WORKFLOW_SUBJECTS)[number];

/**
 * Orchestrated-run (Archforge) routing. Forge routes name a `cli`. Every role is optional so
 * a repository overrides any subset and inherits the rest from the bundled template. `escalate`
 * lists the ordered fallbacks the orchestrator moves to when a task needs a stronger route.
 */
export const FORGE_CLI_PROVIDERS = ["claude", "codex", "antigravity"] as const;
/**
 * Panel roles take a list of routes, one seat per CLI family, instead of one route: their job is to bring
 * independent answers from different model families (solution research, alternative designs).
 */
export const FORGE_PANEL_ROLES = ["solution-research", "alternative-design"] as const;
export const FORGE_RUN_ROLES = [
  "orchestrator", "plan-orchestrator", "first-plan", "milestone-detail", "plan-review", "implementer",
  "reviewer-1", "reviewer-2", "verifier-fast", "verifier-deep", "merge-reviewer",
  "gate-fidelity", "gate-architecture", "gate-dogfood", "gate-runtime", "deferral", "adjudicator",
  ...FORGE_PANEL_ROLES,
] as const;
export type ForgeRunRole = (typeof FORGE_RUN_ROLES)[number];
type ForgePanelRole = (typeof FORGE_PANEL_ROLES)[number];
const isPanelRole = (role: ForgeRunRole): role is ForgePanelRole => (FORGE_PANEL_ROLES as readonly string[]).includes(role);

const nonEmptyString = z.string().min(1).regex(/\S/, "value must contain a non-whitespace character");

export const forgeRunStepSchema = z.object({
  cli: z.enum(FORGE_CLI_PROVIDERS),
  model: nonEmptyString,
  effort: z.enum(REASONING_EFFORTS),
}).strict();

export const forgeRunRouteSchema = forgeRunStepSchema.extend({
  escalate: z.array(forgeRunStepSchema).min(1).optional(),
}).strict();

export const forgeRunPanelSchema = z.array(forgeRunStepSchema).min(1).refine(
  (seats) => new Set(seats.map((seat) => seat.cli)).size === seats.length,
  "each seat of a panel must use a different cli",
);

const forgeRunRolesSchema = z.object(
  Object.fromEntries(FORGE_RUN_ROLES.map((role) => [role, (isPanelRole(role) ? forgeRunPanelSchema : forgeRunRouteSchema).optional()])) as
    Record<Exclude<ForgeRunRole, ForgePanelRole>, z.ZodOptional<typeof forgeRunRouteSchema>> &
    Record<ForgePanelRole, z.ZodOptional<typeof forgeRunPanelSchema>>,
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

/**
 * What counts as live: code reachable from `ref` (a git ref such as `origin/main`) is live, outside the `prototype_paths`
 * path globs; everything else is in flight. Skills and reviewers owe compatibility only to the shape a surface has on
 * that ref. Nothing here runs git: the planning skill and reviewers check the ref themselves. The ref may not start
 * with `-`, so it can never be read as an option when pasted into a git command.
 */
const liveConfigSchema = z.object({
  ref: z.string().regex(/^[^\s-]\S*$/u, "live.ref must be a git ref with no whitespace that does not start with '-'"),
  prototype_paths: z.array(z.string().min(1).regex(/\S/u, "path pattern must contain a non-whitespace character")).optional(),
}).strict();

export type LiveConfig = z.infer<typeof liveConfigSchema>;

export const configV1Schema = z.object({
  schema_version: z.literal("1"),
  run: forgeRunConfigSchema.optional(),
  approval_rules: approvalRulesSchema.optional(),
  live: liveConfigSchema.optional(),
}).strict();

export type ConfigV1 = z.infer<typeof configV1Schema>;

export function parseConfigV1(value: unknown): ConfigV1 {
  assertPlainJson(value, "config");
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const retired = RETIRED_CONFIG_KEYS.filter((key) => Object.hasOwn(value, key));
    if (retired.length > 0) throw new TypeError(`retired config key${retired.length === 1 ? "" : "s"} ${retired.map((key) => `\`${key}\``).join(", ")}: ${REINIT}`);
    const run = (value as Record<string, unknown>).run;
    if (run !== null && typeof run === "object" && !Array.isArray(run) && (Object.hasOwn(run, "designer") || Object.hasOwn(run, "implementer"))) {
      throw new TypeError(`\`run\` has the retired route map (designer/implementer); the run routes live under run.roles: ${REINIT}`);
    }
  }
  return configV1Schema.parse(value);
}

export function parseConfigYaml(source: string, label = "config.yaml"): ConfigV1 {
  return parseConfigV1(parseSingleYamlDocument(source, label));
}
