import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  FORGE_RUN_ROLES, parseConfigYaml, type ConfigV1, type ForgeRunConfig, type LiveConfig, type WorkflowSubject,
} from "../contracts/config.js";
import { parseConstitutionRuleFiles, parseConstitutionRuleMarkdown } from "../contracts/constitution.js";
import { createProjectError, describeValidationIssues, type ProjectResult } from "../contracts/errors.js";
import { parseRepositoryPathClaim } from "../contracts/path-claims.js";
import { assetRoot } from "../init/assets.js";
import { approvalRuleMatchSummary, contentRuleMatches, evaluateApprovalRules } from "../policy/approval-rules.js";
import { loadConstitutionFiles, PolicyFileError, regular } from "../policy/files.js";

const exec = promisify(execFile);

export const CONFIG_SUBJECTS = ["phase-design", "phase-impl"] as const;

type Run = Readonly<{
  roles: NonNullable<ForgeRunConfig["roles"]>;
  compaction: NonNullable<ForgeRunConfig["compaction"]>;
}>;

export type LocalConfigReport = Readonly<{
  schema_version: "1";
  repository_root: string;
  config_source: "template-default" | "repo";
  run_source: "template-default" | "repo";
  run: Run;
  approval_rules: ConfigV1["approval_rules"] | null;
  /** What counts as live: the repository's `live` section when it has one, else the template's, taken whole. */
  live: Readonly<{ source: "template-default" | "repo"; ref: string; prototype_paths: readonly string[] }>;
  constitution: Readonly<{
    source: "template-default" | "repo";
    files: readonly string[];
    active_rules: readonly Readonly<{ id: string; version: number; path: string; review_trigger?: string }>[];
  }>;
  rubrics: Readonly<{ implementation: string; plan: string }>;
  approval_triggers: Readonly<{
    subject: WorkflowSubject;
    wait: boolean;
    match: unknown;
    summary: string | null;
    evaluated_paths: readonly string[];
    /** Whether a `subjects` rule names this subject; `match` then shows only the subject. */
    subject_match: boolean;
    /** The evaluated paths a `content` rule matches, reported even when a subject rule matched too. */
    content_matches: readonly string[];
  }> | null;
}>;

export type LocalConfigInput = Readonly<{
  working_directory: string;
  subject?: string;
  worktree?: string;
  changed_paths?: readonly string[];
  signal?: AbortSignal;
}>;

/** A bad command-line argument, reported as a usage error; every other failure is a CONFIG_INVALID result. */
class ConfigArgumentError extends TypeError {}

class ConfigFailure extends Error {
  constructor(readonly issue_code: string, readonly issues: readonly string[]) { super(issues.join("; ")); }
}

const absent = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

async function git(directory: string, args: readonly string[], signal?: AbortSignal): Promise<string> {
  const result = await exec("git", ["-C", directory, ...args], {
    encoding: "utf8", maxBuffer: 25 * 1024 * 1024, timeout: 30_000, env: { ...process.env, LC_ALL: "C" }, ...(signal === undefined ? {} : { signal }),
  });
  return result.stdout;
}

/** Git prints a path followed by one newline; any other trailing whitespace belongs to the path. */
const withoutNewline = (output: string) => output.replace(/\n$/u, "");

/** The checkout's top level; the working directory itself only when git confirms it is not inside a repository (its ordinary discovery miss, not a stale GIT_DIR). */
async function repositoryRoot(workingDirectory: string, signal: AbortSignal | undefined): Promise<string> {
  try { return withoutNewline(await git(workingDirectory, ["rev-parse", "--show-toplevel"], signal)); }
  catch (error) {
    if (/not a git repository \(or any (?:of the )?parent/u.test(String((error as { stderr?: unknown }).stderr ?? ""))) return workingDirectory;
    throw new ConfigFailure("repository-unreadable", [`git could not locate the repository from ${workingDirectory}; resolve the git error (for example safe.directory) and retry`]);
  }
}

/**
 * R9 reviewer-family policy on the merged roles: every step of `reviewer-1` (base route and each
 * `escalate[]` entry) runs in a different CLI family than the writer, every step of `reviewer-2`
 * in the writer's family; an implementer escalation to another family needs reviewers that fit at the same escalation index,
 * and the base `plan-review` route differs from its planners' families (ADR-016). A repository that overrides only `implementer.cli` breaks the template
 * pairing, so this checks the merged result rather than the repository's own fragment.
 */
function reviewerFamilyIssues(roles: Run["roles"]): string[] {
  const writer = roles.implementer?.cli;
  if (writer === undefined) return ["run.roles.implementer is required to derive reviewer families"];
  const issues: string[] = [];
  for (const role of ["reviewer-1", "reviewer-2"] as const) {
    const route = roles[role];
    if (route === undefined) continue;
    const steps = [
      { label: `run.roles.${role}`, cli: route.cli },
      ...(route.escalate ?? []).map((step, index) => ({ label: `run.roles.${role}.escalate[${index}]`, cli: step.cli })),
    ];
    for (const step of steps) {
      if (role === "reviewer-1" && step.cli === writer) {
        issues.push(`${step.label}.cli is "${step.cli}", the same family as implementer.cli "${writer}"; reviewer-1 must use a different CLI family than implementer. Change reviewer-1 or implementer.cli.`);
      } else if (role === "reviewer-2" && step.cli !== writer) {
        issues.push(`${step.label}.cli is "${step.cli}" but implementer.cli is "${writer}"; reviewer-2 must use the same CLI family as implementer. Change reviewer-2 or implementer.cli.`);
      }
    }
  }
  // An implementer escalation to another family swaps the reviewer pair. Resolve both reviewers at that same escalation
  // index exactly as prepare-spawn `reviewerStep` does (own step if it fits, else the other role's step at that index),
  // so a full task that would be refused after the work is refused here, before it starts. A step in the base family
  // keeps the pair the checks above already cover.
  (roles.implementer?.escalate ?? []).forEach((writerStep, index) => {
    if (writerStep.cli === writer) return;
    const stepAt = (role: "reviewer-1" | "reviewer-2") => roles[role]?.escalate?.[index];
    const resolves = (role: "reviewer-1" | "reviewer-2") => {
      const fits = (cli: string | undefined) => cli !== undefined && (role === "reviewer-1" ? cli !== writerStep.cli : cli === writerStep.cli);
      return fits(stepAt(role)?.cli) || fits(stepAt(role === "reviewer-1" ? "reviewer-2" : "reviewer-1")?.cli);
    };
    const unfit = (["reviewer-1", "reviewer-2"] as const).filter((role) => !resolves(role));
    if (unfit.length === 0) return;
    const label = `run.roles.implementer.escalate[${index}]`;
    // Issues are clipped at 256 characters, so the remedy stays short.
    issues.push(`${label}.cli "${writerStep.cli}" leaves no fitting ${unfit.join(" and ")}; extend reviewer-1 and reviewer-2 escalate through [${index}] `
      + `with full {cli, model, effort} entries: reviewer-1 "${writerStep.cli}", reviewer-2 "${writer}".`);
  });
  // ADR-016: the plan is reviewed by another family than the one that wrote it; mirrors prepare-spawn `resolveSpawn`.
  // Only the base plan-review route is ever spawned, against the first-plan and milestone-detail planners and their escalations.
  const planReview = roles["plan-review"];
  if (planReview !== undefined) {
    const planner = (["first-plan", "milestone-detail"] as const).find((name) => [roles[name]?.cli, ...(roles[name]?.escalate ?? []).map((entry) => entry.cli)].includes(planReview.cli));
    if (planner !== undefined) issues.push(`run.roles.plan-review.cli is "${planReview.cli}", the same family as the ${planner} planner; plan-review must use a different CLI family than the planner. Change plan-review or ${planner}.`);
  }
  return issues;
}

function mergeRun(templateRun: Run, repoRun: ForgeRunConfig): Run {
  return {
    roles: { ...templateRun.roles, ...(repoRun.roles ?? {}) },
    compaction: repoRun.compaction === undefined ? templateRun.compaction : {
      default: repoRun.compaction.default,
      models: { ...templateRun.compaction.models, ...(repoRun.compaction.models ?? {}) },
    },
  };
}

function parseConfig(text: string, label: string): ConfigV1 {
  try { return parseConfigYaml(text, label); }
  catch (error) { throw new ConfigFailure("config-invalid", describeValidationIssues(error) ?? [`${label} does not match the config schema`]); }
}

function templateLiveOf(template: ConfigV1): LiveConfig {
  if (template.live === undefined) throw new ConfigFailure("template-live-invalid", ["the bundled config template must define live; reinstall ArchFlow"]);
  return template.live;
}

function templateRunOf(template: ConfigV1): Run {
  const run = template.run;
  if (run === undefined || run.compaction === undefined ||
    run.roles === undefined || FORGE_RUN_ROLES.some((role) => run.roles?.[role] === undefined)) {
    throw new ConfigFailure("template-run-invalid", ["the bundled config template must define every run role and run.compaction; reinstall ArchFlow"]);
  }
  return { roles: run.roles, compaction: run.compaction };
}

const layerRank = (key: string) => key.startsWith(".archflow/constitution/custom/") ? 2 : key.startsWith(".archflow/constitution/default/") ? 1 : 0;
const byCodeUnit = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

async function loadConstitution(root: string, assets: string): Promise<LocalConfigReport["constitution"]> {
  const { files, source, locate } = await loadConstitutionFiles(root, assets);
  let registry;
  try { registry = parseConstitutionRuleFiles(files); }
  catch (error) { throw new ConfigFailure("constitution-invalid", describeValidationIssues(error) ?? ["constitution rules are invalid"]); }
  // Flat, then default, then custom: a later layer's path replaces the earlier one for the same id.
  const winners = new Map<string, string>();
  for (const key of Object.keys(files).sort((a, b) => layerRank(a) - layerRank(b) || byCodeUnit(a, b))) {
    winners.set(parseConstitutionRuleMarkdown(files[key]!, key).id, locate(key));
  }
  const active = [...registry.values()].filter((rule) => rule.status === "active")
    .map((rule) => ({ id: rule.id, version: rule.version, path: winners.get(rule.id)!, ...(rule.review_trigger === undefined ? {} : { review_trigger: rule.review_trigger }) }))
    .sort((a, b) => byCodeUnit(a.path, b.path));
  return { source, files: active.map((rule) => rule.path), active_rules: active };
}

async function bundledRubric(assets: string, name: string): Promise<string> {
  const path = join(assets, "rubrics", name);
  const stat = await lstat(path).catch(() => undefined);
  if (stat === undefined || !stat.isFile()) throw new ConfigFailure("rubric-missing", [`bundled rubric ${name} is missing; reinstall ArchFlow`]);
  return path;
}

async function changedPaths(input: LocalConfigInput, subject: WorkflowSubject): Promise<string[]> {
  const paths = new Set<string>();
  for (const path of input.changed_paths ?? []) {
    try { paths.add(parseRepositoryPathClaim(path)); }
    catch { throw new ConfigArgumentError(`--changed-path must be a repository-relative path; got ${JSON.stringify(path.slice(0, 120))}`); }
  }
  if (input.worktree !== undefined) {
    let dirty: string;
    let untracked: string;
    try {
      // Both commands run at the top level so every path shares one base; --no-renames reports both sides of a rename.
      const top = withoutNewline(await git(input.worktree, ["rev-parse", "--show-toplevel"], input.signal));
      dirty = await git(top, ["diff", "--name-only", "--no-renames", "-z", "HEAD", "--"], input.signal);
      untracked = await git(top, ["ls-files", "--others", "--exclude-standard", "-z"], input.signal);
    } catch {
      throw new ConfigArgumentError(`--worktree ${input.worktree} is not a readable git worktree with a HEAD commit`);
    }
    for (const path of [...dirty.split("\0"), ...untracked.split("\0")]) {
      // A trailing slash marks a nested repository, never this worktree's bytes.
      if (path === "" || path.endsWith("/")) continue;
      if (subject === "phase-impl" && path.startsWith(".archflow/runs/")) continue;
      if (subject === "phase-design" && /^\.archflow\/runs\/[^/]+\/reviews\//u.test(path)) continue;
      paths.add(path);
    }
  }
  return [...paths].sort(byCodeUnit);
}

/**
 * Read-only resolver behind `archflow-local config`: the effective orchestrated-run routing, what counts as live, the
 * active constitution and rubric paths, and (with a subject) the approval-rule verdict. It never
 * reads stdin and never writes. An existing config or constitution that is invalid fails closed
 * instead of falling back to the shipped defaults.
 */
export async function runLocalConfig(input: LocalConfigInput): Promise<ProjectResult<LocalConfigReport>> {
  if (input.subject !== undefined && !(CONFIG_SUBJECTS as readonly string[]).includes(input.subject)) {
    throw new ConfigArgumentError("--subject must be phase-design or phase-impl");
  }
  if (input.subject === undefined && (input.worktree !== undefined || (input.changed_paths ?? []).length > 0)) {
    throw new ConfigArgumentError("--worktree and --changed-path require --subject");
  }
  try {
    const assets = await assetRoot();
    const root = await repositoryRoot(input.working_directory, input.signal);
    const template = parseConfig(await regular(assets, "config.template.yaml"), "config.template.yaml");
    const templateRun = templateRunOf(template);
    const templateLive = templateLiveOf(template);

    let repo: ConfigV1 | undefined;
    try { repo = parseConfig(await regular(root, ".archflow/config.yaml"), ".archflow/config.yaml"); }
    catch (error) {
      if (error instanceof ConfigFailure) throw error;
      if (!absent(error)) throw new ConfigFailure("config-unreadable", [".archflow/config.yaml is not a readable regular file (symlinks are refused)"]);
    }
    const effective = repo ?? template;
    const run = repo?.run !== undefined ? mergeRun(templateRun, repo.run) : templateRun;
    const run_source = repo?.run === undefined ? "template-default" as const : "repo" as const;
    const live = repo?.live ?? templateLive;
    const familyIssues = reviewerFamilyIssues(run.roles);
    if (familyIssues.length > 0) throw new ConfigFailure("run-reviewer-family-invalid", familyIssues.slice(0, 5));

    const constitution = await loadConstitution(root, assets);
    const rubrics = { implementation: await bundledRubric(assets, "implementation.yaml"), plan: await bundledRubric(assets, "simple-plan.yaml") };

    let approval_triggers: LocalConfigReport["approval_triggers"] = null;
    if (input.subject !== undefined) {
      const subject = input.subject as WorkflowSubject;
      const evaluated_paths = await changedPaths(input, subject);
      const conclusion = evaluateApprovalRules(effective, subject, evaluated_paths);
      approval_triggers = {
        subject, wait: conclusion.wait, match: conclusion.match === null ? null : structuredClone(conclusion.match),
        summary: conclusion.match === null ? null : approvalRuleMatchSummary(conclusion.match), evaluated_paths,
        subject_match: effective.approval_rules?.subjects.includes(subject) ?? false,
        content_matches: contentRuleMatches(effective, evaluated_paths),
      };
    }
    const report: LocalConfigReport = {
      schema_version: "1", repository_root: root, config_source: repo === undefined ? "template-default" : "repo", run_source,
      run: structuredClone(run), approval_rules: effective.approval_rules === undefined ? null : structuredClone(effective.approval_rules),
      live: { source: repo?.live === undefined ? "template-default" : "repo", ref: live.ref, prototype_paths: [...(live.prototype_paths ?? [])] },
      constitution, rubrics, approval_triggers,
    };
    return Object.freeze({ schema_version: "1" as const, ok: true as const, value: report });
  } catch (error) {
    if (error instanceof ConfigArgumentError) throw error;
    const failure = error instanceof ConfigFailure ? error
      : error instanceof PolicyFileError ? new ConfigFailure("config-unreadable", [error.message.slice(0, 256)])
      : (error as NodeJS.ErrnoException).code === "ELOOP" ? new ConfigFailure("config-unreadable", ["a configuration or constitution file is a symlink; symlinks are refused"])
      : new ConfigFailure("config-unreadable", ["ArchFlow configuration could not be read"]);
    process.stderr.write(`${failure.issues.join("\n")}\n`);
    return Object.freeze({
      schema_version: "1" as const, ok: false as const,
      error: createProjectError("CONFIG_INVALID", { issue_code: failure.issue_code, issues: failure.issues.map((issue) => issue.slice(0, 256)) }),
    });
  }
}
