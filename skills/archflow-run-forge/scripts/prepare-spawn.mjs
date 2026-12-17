#!/usr/bin/env node
// Prepares what the /archflow-run-forge orchestrator passes to Archforge's spawn_agent, and the checks around it.
// Zero dependencies (Node 24 built-ins). Configuration comes from `archflow-local config`, never parsed here.
//
//   node prepare-spawn.mjs resolve --role <role> [--run <name>] [--domain <d>] [--task <id>] [--worktree <abs-path>]
//        [--writer-cli <claude|codex|antigravity>]... [--subject <phase-design|phase-impl>] [--changed-path <path>]...
//        [--escalation <n>] [--seat <n>] [--stage <plan|implementation>] [--extra-file <path>]... [--repo <path>]
//     --writer-cli names who wrote the work: the implementer or fixer for reviewer-1/2, the planner for plan-review, and
//     for the adjudicator each CLI that wrote the work it judges (repeat the flag once per CLI).
//     --extra-file paths are relative to the repository root (--repo) unless absolute.
//     --seat picks a panel role's seat (1 is the first; each seat is on its own CLI family) and applies to no other role.
//   node prepare-spawn.mjs check-approval --subject <phase-design|phase-impl> [--worktree <abs-path>] [--changed-path <path>]... [--repo <path>]
//   node prepare-spawn.mjs packet --run <name> --milestone <M<n>> --task <id> [--repo <path>]
//   node prepare-spawn.mjs check-compaction --used <tokens|null> [--window <tokens|null>] [--percent <percent_used|null>] [--model <id|null>] [--repo <path>]
//     A known token count and max_tokens decide the result. --percent supplies a fallback when the ratio is unknown.
//     --model is what get_context_usage reports; a launch alias (opus) naming the orchestrator route's model takes its threshold.
//   node prepare-spawn.mjs --help
//
// Each prints one JSON document on stdout and exits 0, or prints `prepare-spawn: <reason>` on stderr and exits 1.
// ARCHFLOW_LOCAL overrides the command, e.g. ARCHFLOW_LOCAL="node /path/to/dist/archflow-local.mjs". This script never
// reads stdin, and neither does the `archflow-local config` it runs (its stdin is closed).
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** Archforge refuses a spawn_agent call naming more files than this (TooManyFiles). */
export const MAX_SPAWN_FILES = 16;
export const CLI_PROVIDERS = ["claude", "codex", "antigravity"];

/**
 * Panel roles: a list of routes, one seat per CLI family, for independent answers. Each runs before the plan exists
 * and reads the instruction file named here, from this skill directory, instead of a run persona.
 */
const PANEL_FILES = {
  "solution-research": "planning-agents/solution-researcher.md",
  "alternative-design": "planning-agents/alternative-designer.md",
};
/** Roles that get no run persona: the orchestrators are never spawned, and the planners work from the plan alone. */
const NO_PERSONA = new Set(["orchestrator", "plan-orchestrator", "first-plan", "milestone-detail", "plan-review", ...Object.keys(PANEL_FILES)]);
/** Roles that do not read BRIEF.md: everyone else reviews, verifies or judges, and the brief is what they check against. */
const NO_BRIEF = new Set(["orchestrator", "plan-orchestrator", "first-plan", "milestone-detail", "implementer", ...Object.keys(PANEL_FILES)]);
/** The bundled rubric each reviewing role reads by default; `--stage` picks the other one. */
const RUBRIC_STAGE = { "plan-review": "plan", "reviewer-1": "implementation", "reviewer-2": "implementation" };
const OTHER_REVIEWER = { "reviewer-1": "reviewer-2", "reviewer-2": "reviewer-1" };
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

function fail(message) {
  throw new Error(message);
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** Splits a command line into words the way a shell would for plain quoting, with no expansion of any kind. */
export function splitCommand(text) {
  const words = [];
  let word = "";
  let started = false;
  let quote = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote === "'") {
      if (char === "'") quote = null;
      else word += char;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else if (char === "\\" && (text[index + 1] === '"' || text[index + 1] === "\\")) word += text[++index];
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (char === "\\" && index + 1 < text.length) {
      word += text[++index];
      started = true;
    } else if (/\s/u.test(char)) {
      if (started) words.push(word);
      word = "";
      started = false;
    } else {
      word += char;
      started = true;
    }
  }
  if (quote !== null) fail(`ARCHFLOW_LOCAL has an unclosed ${quote} quote`);
  if (started) words.push(word);
  if (words.length === 0) fail("ARCHFLOW_LOCAL is empty");
  return words;
}

/**
 * Runs `archflow-local config` in `repo` with stdin closed and returns its report (`value`).
 *
 * The child writes to temporary files, not pipes. Node gives a child its pipes as Unix socket pairs, and under Codex's
 * Linux sandbox the child's Node cannot identify a socket (its seccomp filter refuses getsockname/getsockopt), so it
 * treats stdout and stderr as unknown handles, discards everything written to them and still exits 0. Regular files
 * work in every sandbox.
 */
export function readConfig(repo, args = []) {
  const [command, ...prefix] = splitCommand(process.env.ARCHFLOW_LOCAL || "archflow-local");
  const dir = mkdtempSync(join(tmpdir(), "prepare-spawn-"));
  let result, stdout, stderr;
  try {
    const outFd = openSync(join(dir, "stdout"), "w");
    const errFd = openSync(join(dir, "stderr"), "w");
    try {
      result = spawnSync(command, [...prefix, "config", ...args], { cwd: repo, stdio: ["ignore", outFd, errFd], timeout: 120_000 });
    } finally {
      closeSync(outFd);
      closeSync(errFd);
    }
    stdout = readFileSync(join(dir, "stdout"), "utf8");
    stderr = readFileSync(join(dir, "stderr"), "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (result.error !== undefined) {
    fail(`could not run ${command} (${result.error.code ?? result.error.message}); install ArchFlow or set ARCHFLOW_LOCAL`);
  }
  let document;
  try {
    document = JSON.parse(stdout);
  } catch {
    fail(`archflow-local config exited ${result.status} without a JSON result: ${stderr.trim().slice(0, 1000)}`);
  }
  if (document?.ok !== true) {
    const error = document?.error ?? {};
    const issues = error.diagnostic?.parameters?.issues ?? [];
    fail(`archflow-local config failed (${error.code ?? "unknown error"}): ${issues.join("; ") || stderr.trim().slice(0, 1000)}`);
  }
  return document.value;
}

/** The step of `route` at escalation `n` (0 is the route itself), or undefined when the chain is shorter. */
const stepAt = (route, n) => (n === 0 ? route : route.escalate?.[n - 1]);

/** A panel role's seat `seat` (1-based); every seat is on a CLI family no other seat of the panel uses. */
function panelStep(roles, role, seat) {
  const seats = roles[role];
  if (seat < 1 || seat > seats.length) {
    fail(`--seat ${seat} is outside run.roles.${role}, which has ${seats.length} seat${seats.length === 1 ? "" : "s"}`);
  }
  return seats[seat - 1];
}

function stepOf(roles, role, n) {
  const step = stepAt(roles[role], n);
  if (step !== undefined) return step;
  const length = roles[role].escalate?.length ?? 0;
  return fail(length === 0
    ? `run.roles.${role} has no escalate chain, so --escalation ${n} cannot apply`
    : `--escalation ${n} is past the end of run.roles.${role}.escalate (${length} step${length === 1 ? "" : "s"})`);
}

/**
 * The constitution is judged from a family none of the work's writers used: the adjudicator's step at `n` when it fits,
 * else its first later escalate step that does. A route that does not fit is never returned.
 */
function adjudicatorStep(roles, n, writers) {
  stepOf(roles, "adjudicator", n);
  const chain = [roles.adjudicator, ...(roles.adjudicator.escalate ?? [])];
  const index = chain.findIndex((step, at) => at >= n && !writers.includes(step.cli));
  if (index !== -1) return index === n ? { step: chain[index] } : { step: chain[index], escalation: index };
  const given = chain.slice(n).map((step) => `"${step.cli}"`).join(", ");
  return fail(`no configured route fits adjudicator for writer CLI${writers.length === 1 ? "" : "s"} ${writers.map((cli) => `"${cli}"`).join(", ")}: `
    + `the adjudicator must use a CLI family none of the writers used, but run.roles.adjudicator${n === 0 ? " and its escalate steps give" : ` from escalation ${n} gives`} ${given}. `
    + "Add an adjudicator route or escalate step on another CLI under run.roles in .archflow/config.yaml, or ask the human how to cover the constitution review.");
}

/**
 * Reviewer-family policy for the writer that actually produced the work: Reviewer 1 comes from another CLI family
 * than the writer, Reviewer 2 from the writer's own. When an escalation moved the writer to another family, the
 * configured pair can be the wrong way round; the other reviewer role's step at the same escalation is used if it
 * fits. A route that does not fit is never returned.
 */
function reviewerStep(roles, role, n, writerCli) {
  const fits = (step) => (role === "reviewer-1" ? step.cli !== writerCli : step.cli === writerCli);
  const own = stepAt(roles[role], n);
  if (own !== undefined && fits(own)) return { step: own };
  const other = OTHER_REVIEWER[role];
  const swapped = roles[other] === undefined ? undefined : stepAt(roles[other], n);
  if (swapped !== undefined && fits(swapped)) return { step: swapped, derived_from: other };
  const rule = role === "reviewer-1" ? "a different CLI family than the writer" : "the same CLI family as the writer";
  const gives = (name, step) => {
    if (step !== undefined) return `run.roles.${name} gives "${step.cli}"`;
    const length = roles[name]?.escalate?.length ?? 0;
    return `run.roles.${name} has no step at escalation ${n} (${length} escalate step${length === 1 ? "" : "s"})`;
  };
  return fail(`no configured route fits ${role} for writer CLI "${writerCli}": ${role} must use ${rule}, but ${gives(role, own)} `
    + `and ${gives(other, swapped)}. Add a fitting ${role} route under run.roles in .archflow/config.yaml, or ask the human how to cover this review.`);
}

/** An absolute path with no `.` or `..` segment, checked on the text as Archforge checks a spawn cwd. */
export function checkedWorktree(path, flag = "--worktree") {
  if (typeof path !== "string" || !isAbsolute(path)) fail(`${flag} must be an absolute path`);
  if (path.split("/").some((segment) => segment === "." || segment === "..")) fail(`${flag} must not contain . or .. segments`);
  if (/[\0\r\n]/u.test(path)) fail(`${flag} must not contain a NUL or line break`);
  return path;
}

function personaFor(root, role, run, domain, exists) {
  if (run === undefined || NO_PERSONA.has(role)) return null;
  const kind = role === "implementer" ? "implementer" : "reviewer";
  // The adjudicator is the run's general reviewer; a domain without its own agent falls back to the general one.
  const stems = domain !== undefined && role !== "adjudicator" ? [`${run}-${domain}-${kind}`, `${run}-${kind}`] : [`${run}-${kind}`];
  return stems.find((stem) => exists(join(root, ".claude", "agents", `${stem}.md`))) ?? null;
}

/**
 * Resolves one spawn from the `archflow-local config` report: route, persona, cwd and the files the child reads.
 * `options`: { role, run?, domain?, task?, worktree?, writerCli?, escalation?, seat?, stage?, extraFiles?, baseDir? }; `writerCli`
 * is one CLI, or for the adjudicator a list of every CLI that wrote the work.
 */
export function resolveSpawn(report, options, exists = existsSync) {
  const { role, run, domain, task } = options;
  const roles = report.run.roles;
  if (typeof role !== "string" || !Object.hasOwn(roles, role)) {
    fail(`unknown role ${JSON.stringify(role)}; expected one of: ${Object.keys(roles).join(", ")}`);
  }
  for (const [flag, value] of [["--run", run], ["--domain", domain], ["--task", task]]) {
    if (value !== undefined && !SLUG.test(value)) fail(`${flag} must be a simple name (letters, digits, . _ -)`);
  }
  const writers = [options.writerCli ?? []].flat();
  if (writers.some((cli) => !CLI_PROVIDERS.includes(cli))) fail(`--writer-cli must be one of ${CLI_PROVIDERS.join(", ")}`);
  if (writers.length > 1 && role !== "adjudicator") fail("--writer-cli is repeated only for the adjudicator, which judges work of several writers");
  const n = options.escalation ?? 0;
  const panel = Object.hasOwn(PANEL_FILES, role);
  if (options.seat !== undefined && !panel) fail(`--seat applies only to a panel role (${Object.keys(PANEL_FILES).join(", ")})`);
  if (panel && (options.escalation !== undefined || writers.length > 0)) fail(`${role} is a panel: pick a seat with --seat, not --escalation or --writer-cli`);
  const { step, derived_from, escalation } = panel ? { step: panelStep(roles, role, options.seat ?? 1) } : role in OTHER_REVIEWER
    ? reviewerStep(roles, role, n, writers[0] ?? roles.implementer.cli)
    : role === "adjudicator" && writers.length > 0 ? adjudicatorStep(roles, n, writers) : { step: stepOf(roles, role, n) };
  // The plan is reviewed by another family than the one that wrote it (ADR-016); --writer-cli names the planner.
  const planner = role === "plan-review" ? writers[0] ?? roles["first-plan"].cli : undefined;
  if (planner !== undefined && step.cli === planner) {
    fail(`plan-review must use a different CLI family than the planner ("${planner}"), but run.roles.plan-review gives "${step.cli}". `
      + "Set a plan-review route on another CLI under run.roles in .archflow/config.yaml, or ask the human how to cover this review.");
  }

  // RootsEditScope: only the implementer (and its fixer spawns) edits, inside its worktree; everyone else runs at the
  // parent's repository root, reads the worktree by path and writes its artifacts under .archflow/runs/<name>/.
  const cwd = role === "implementer"
    ? checkedWorktree(options.worktree ?? fail("the implementer needs --worktree <absolute worktree path>"))
    : null;

  const root = report.repository_root;
  // This checkout's agents choose the persona. Archforge finds it from the spawn's cwd: a worktree with its own
  // `.claude/agents/` reads only that checked-out copy, and one without it reads the main checkout's.
  const persona = personaFor(root, role, run, domain, exists);
  const worktreeAgents = cwd === null ? null : join(cwd, ".claude", "agents");
  if (persona !== null && worktreeAgents !== null && exists(worktreeAgents) && !exists(join(worktreeAgents, `${persona}.md`))) {
    fail(`persona ${persona}, chosen from this checkout's .claude/agents/, is not in the worktree's checked-out .claude/agents/, `
      + "the copy Archforge reads for a spawn there. Create task worktrees after committing agent changes on the run branch; "
      + "for a fixer in an older worktree, resolve with a --domain whose agent the worktree holds, or none, and put the new guidance in its prompt.");
  }
  const runDir = run === undefined ? undefined : join(root, ".archflow", "runs", run);
  const wanted = [];
  if (runDir !== undefined && task !== undefined) wanted.push(join(runDir, "packets", `${task}.md`));
  if (runDir !== undefined && !NO_BRIEF.has(role)) wanted.push(join(runDir, "BRIEF.md"));
  const candidates = wanted.filter((path) => exists(path));
  if (role in RUBRIC_STAGE) candidates.push(report.rubrics[options.stage ?? RUBRIC_STAGE[role]]);
  if (role === "adjudicator") candidates.push(...report.constitution.files);
  if (panel) candidates.push(fileURLToPath(new URL(`../${PANEL_FILES[role]}`, import.meta.url)));
  candidates.push(...(options.extraFiles ?? []).map((path) => resolve(options.baseDir ?? process.cwd(), path)));
  const ordered = [...new Set(candidates)];
  for (const path of ordered) {
    if (typeof path !== "string" || path.trim() === "" || /[\0\r\n]/u.test(path)) fail(`spawn file ${JSON.stringify(path)} is blank or holds a NUL or line break`);
  }

  return {
    provider: step.cli,
    model: step.model ?? null,
    effort: step.effort ?? null,
    persona,
    cwd,
    files: ordered.slice(0, MAX_SPAWN_FILES),
    overflow_files: ordered.slice(MAX_SPAWN_FILES),
    approval_triggers: report.approval_triggers ?? null,
    run_source: report.run_source,
    ...(derived_from === undefined ? {} : { derived_from }),
    ...(escalation === undefined ? {} : { escalation }),
    // The rules an adjudication must account for, one by one: its report is incomplete when one is missing.
    ...(role === "adjudicator" ? { active_rules: report.constitution.active_rules.map(({ id, version }) => ({ id, version })) } : {}),
  };
}

/** The approval-rule verdict from a report requested with `--subject`. */
export function checkApproval(report) {
  const triggers = report.approval_triggers ?? fail("archflow-local config returned no approval verdict; pass --subject");
  return {
    action: triggers.wait ? "halt" : "proceed",
    subject: triggers.subject,
    wait: triggers.wait,
    match: triggers.match,
    summary: triggers.summary,
    evaluated_paths: triggers.evaluated_paths,
    // A subject match fills `match` alone; these two say separately what each kind of rule matched.
    subject_match: triggers.subject_match,
    content_matches: triggers.content_matches,
  };
}

/** Table cells of one markdown row; a `|` inside a code span or escaped as `\|` stays in its cell. */
function cells(line) {
  const out = [];
  let cell = "";
  let code = false;
  const body = line.trim().replace(/^\|/u, "");
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char === "\\" && body[index + 1] === "|") {
      cell += "\\|";
      index += 1;
    } else if (char === "|" && !code) {
      out.push(cell.trim());
      cell = "";
    } else {
      if (char === "`") code = !code;
      cell += char;
    }
  }
  if (cell.trim() !== "") out.push(cell.trim());
  return out;
}

/** The row whose first cell is `id`, with the header and separator lines of its table. */
function findRow(text, id) {
  const lines = text.split("\n");
  const pattern = new RegExp(`^\\|\\s*${escapeRegExp(id)}\\s*\\|`, "u");
  const at = lines.findIndex((line) => pattern.test(line));
  if (at === -1) return undefined;
  let top = at;
  while (top > 0 && lines[top - 1].startsWith("|")) top -= 1;
  return { row: lines[at], header: lines[top], separator: lines[top + 1] ?? "" };
}

/** The lines from the heading at `startIndex` up to the next heading of `level` or higher, skipping fenced code. */
function sectionFrom(lines, startIndex, level) {
  const heading = new RegExp(`^#{1,${level}} `, "u");
  let fenced = false;
  let end = lines.length;
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    if (/^\s*(```|~~~)/u.test(lines[index])) fenced = !fenced;
    else if (!fenced && heading.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(startIndex, end).join("\n").trimEnd();
}

/**
 * Builds a task packet from its milestone file: the task row, the rows of the tasks it directly depends on, the design
 * subsections the row cites (the whole design when it cites none) and the deferred findings carried to the task.
 */
export function assemblePacket({ milestone, taskId, milestoneText, deferredText = "", otherMilestoneTexts = [] }) {
  const own = findRow(milestoneText, taskId) ?? fail(`milestones/${milestone}.md has no task row for ${taskId}`);
  const header = cells(own.header);
  const dependsColumn = header.findIndex((name) => name.toLowerCase() === "depends on");
  // Count the column from the right: the columns after it are short, while goal and files may hold stray pipes.
  const rowCells = cells(own.row);
  const dependsCell = dependsColumn === -1 ? "" : (rowCells[rowCells.length - (header.length - dependsColumn)] ?? "");
  const dependencyIds = [...new Set(dependsCell.replace(/\(soft\)/giu, " ").replaceAll("`", "").split(/[\s,;]+/u)
    .filter((token) => SLUG.test(token) && /\d/u.test(token) && token !== taskId))];
  const dependencyRows = [];
  const missing = [];
  for (const id of dependencyIds) {
    const found = [milestoneText, ...otherMilestoneTexts].map((text) => findRow(text, id)).find(Boolean);
    if (found === undefined) missing.push(id);
    else dependencyRows.push({ id, ...found });
  }

  const lines = milestoneText.split("\n");
  const designAt = lines.findIndex((line) => /^## Design\b/u.test(line));
  const design = designAt === -1 ? [] : sectionFrom(lines, designAt, 2).split("\n");
  const cited = [];
  design.forEach((line, index) => {
    const id = /^### (M\d+\.\d+)\b/u.exec(line)?.[1];
    if (id !== undefined && new RegExp(`(?<![\\w.])${escapeRegExp(id)}(?!\\d)`, "u").test(own.row)) cited.push({ id, text: sectionFrom(design, index, 3) });
  });

  const arrow = new RegExp(`→\\s*${escapeRegExp(taskId)}(?![\\w-])`, "u");
  const deferred = deferredText.split("\n").filter((line) => /^\s*- /u.test(line) && arrow.test(line));

  // Older milestones can have extra columns. Keep each row under its source header in dependency order.
  const table = (rows) => rows.map(({ header, separator, row }, index) => {
    if (index > 0 && rows[index - 1].header === header) return row;
    return (index > 0 ? "\n" : "") + [header, separator, row].join("\n");
  }).join("\n");
  const parts = [`# Packet ${taskId} (${milestone})`, "## Task row", table([own]), "## Dependency rows"];
  parts.push(dependencyRows.length === 0 ? "None." : table(dependencyRows));
  if (missing.length > 0) parts.push(missing.map((id) => `- ${id}: no row in the milestone files (its milestone may be compacted).`).join("\n"));
  if (cited.length > 0) {
    parts.push(`## Design (${cited.map((section) => section.id).join(", ")})`, ...cited.map((section) => section.text));
  } else {
    parts.push("## Design (whole section; the row cites no subsection)", design.slice(1).join("\n").trim() || "None.");
  }
  parts.push("## Carried deferred findings", deferred.length === 0 ? "None." : deferred.join("\n"));

  return {
    text: `${parts.join("\n\n")}\n`,
    dependency_rows: dependencyRows.map((dependency) => dependency.id),
    missing_dependency_rows: missing,
    design_sections: cited.length > 0 ? cited.map((section) => section.id) : ["Design"],
    carried_deferred: deferred.length,
  };
}

/** A token count from the command line: missing, empty, `null` and non-positive values all mean "unknown". */
export function parseCount(text, flag) {
  if (text === undefined || text === "" || text === "null") return null;
  if (!/^-?\d+$/u.test(text)) fail(`${flag} must be a whole number or null`);
  return Number(text);
}

function parsePercent(text) {
  if (text === undefined || text === "" || text === "null") return null;
  if (!/^\d+(?:\.\d+)?$/u.test(text) || Number(text) > 100) fail("--percent must be a number from 0 to 100 or null");
  return Number(text);
}

/** Launch aliases `get_context_usage` can report instead of a model id; they name no threshold of their own. */
const MODEL_ALIASES = new Set(["opus", "sonnet", "haiku", "fable"]);

/**
 * Whether the orchestrator should compact now. An exact `run.compaction.models` key wins. A launch alias that names
 * the orchestrator route's model (`opus` names `claude-opus-5-5`), as the session's route check matches it, takes that
 * model's key; any other alias, and an unknown or missing model, uses `default`. A key spelled like an alias is never
 * read. A positive count and a token cap take precedence over the percentage, even when the window is unknown.
 */
export function evaluateCompaction({ used, window, percent: reportedPercent, model }, compaction, routeModel) {
  const name = model === undefined || model === "" || model === "null" ? null : model;
  const named = typeof routeModel === "string" && routeModel.split("-").includes(name) ? routeModel : null;
  const keyed = name !== null && MODEL_ALIASES.has(name) ? named : name;
  const thresholdModel = keyed !== null && Object.hasOwn(compaction.models ?? {}, keyed) ? keyed : null;
  const threshold = thresholdModel === null ? compaction.default : compaction.models[thresholdModel];
  const usedTokens = used ?? null;
  const contextWindow = window ?? null;
  const answer = (action, reason, percent = null) => ({
    action, used_tokens: usedTokens, context_window: contextWindow, percent_used: percent, model: name,
    threshold_source: thresholdModel === null ? "default" : "model", threshold_model: thresholdModel, threshold, reason,
  });
  // Codex reports zero just after compaction. Wait for a fresh reading before considering another reset.
  if (usedTokens !== null && usedTokens <= 0) return answer("continue", "usage-unknown");
  const percent = usedTokens !== null && contextWindow > 0
    ? Math.round((usedTokens / contextWindow) * 10_000) / 100
    : reportedPercent ?? null;
  if (usedTokens !== null && threshold.max_tokens !== undefined) {
    return usedTokens >= threshold.max_tokens
      ? answer("compact", "max-tokens", percent)
      : answer("continue", "below-threshold", percent);
  }
  if (percent !== null && threshold.max_percent !== undefined) {
    return percent >= threshold.max_percent
      ? answer("compact", "max-percent", percent)
      : answer("continue", "below-threshold", percent);
  }
  return answer("continue", usedTokens === null ? "usage-unknown" : "window-unknown");
}

const one = { type: "string" };
const many = { type: "string", multiple: true };
/** Each command and the flags it takes; the run skill's documents are checked against this. */
export const COMMANDS = {
  resolve: {
    role: one, run: one, domain: one, task: one, worktree: one, "writer-cli": many, subject: one,
    "changed-path": many, escalation: one, seat: one, stage: one, "extra-file": many, repo: one,
  },
  "check-approval": { subject: one, worktree: one, "changed-path": many, repo: one },
  packet: { run: one, milestone: one, task: one, repo: one },
  "check-compaction": { used: one, window: one, percent: one, model: one, repo: one },
};

const required = (values, name) => values[name] ?? fail(`--${name} is required`);

/** The `--subject`/`--worktree`/`--changed-path` arguments `archflow-local config` takes for an approval verdict. */
function approvalArgs(values) {
  const changed = values["changed-path"] ?? [];
  if (values.subject === undefined) {
    if (changed.length > 0) fail("--changed-path needs --subject");
    // The implementer's --worktree is its cwd; for every other role it is only meaningful to an approval check.
    if (values.worktree !== undefined && values.role !== "implementer") fail("--worktree needs --subject");
    return [];
  }
  return [
    "--subject", values.subject,
    ...(values.worktree === undefined ? [] : ["--worktree", values.worktree]),
    ...changed.flatMap((path) => ["--changed-path", path]),
  ];
}

/** The usage block of this file's header comment: everything after its first blank comment line. */
export function usage() {
  const lines = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1);
  const header = lines.slice(0, lines.findIndex((line) => !line.startsWith("//"))).map((line) => line.replace(/^\/\/ ?/u, ""));
  return `Usage:\n${header.slice(header.indexOf("") + 1).join("\n")}\n`;
}

export function main(argv) {
  const [command, ...rest] = argv;
  const options = Object.hasOwn(COMMANDS, command ?? "") ? COMMANDS[command]
    : fail(`expected a command: ${Object.keys(COMMANDS).join(", ")}\n\n${usage()}`);
  const { values } = parseArgs({ args: rest, options, strict: true, allowPositionals: false });
  const repo = resolve(values.repo ?? process.cwd());
  if (values.worktree !== undefined) checkedWorktree(values.worktree);

  if (command === "resolve") {
    if (values.escalation !== undefined && !/^\d+$/u.test(values.escalation)) fail("--escalation must be a whole number");
    if (values.seat !== undefined && !/^\d+$/u.test(values.seat)) fail("--seat must be a whole number");
    if (values.stage !== undefined && !["plan", "implementation"].includes(values.stage)) fail("--stage must be plan or implementation");
    const report = readConfig(repo, approvalArgs(values));
    return resolveSpawn(report, {
      role: required(values, "role"), run: values.run, domain: values.domain, task: values.task, worktree: values.worktree,
      writerCli: values["writer-cli"], escalation: values.escalation === undefined ? undefined : Number(values.escalation),
      seat: values.seat === undefined ? undefined : Number(values.seat),
      stage: values.stage, extraFiles: values["extra-file"] ?? [], baseDir: repo,
    });
  }
  if (command === "check-approval") {
    required(values, "subject");
    return checkApproval(readConfig(repo, approvalArgs(values)));
  }
  if (command === "check-compaction") {
    const reported = {
      used: parseCount(values.used, "--used"), window: parseCount(values.window, "--window"),
      percent: parsePercent(values.percent), model: values.model,
    };
    const { run } = readConfig(repo);
    return evaluateCompaction(reported, run.compaction, run.roles.orchestrator?.model);
  }

  const run = required(values, "run");
  const milestone = required(values, "milestone");
  const taskId = required(values, "task");
  if (!SLUG.test(run) || !SLUG.test(taskId)) fail("--run and --task must be simple names (letters, digits, . _ -)");
  if (!/^M\d+$/u.test(milestone)) fail("--milestone must look like M<n>");
  const runDir = join(repo, ".archflow", "runs", run);
  const milestones = join(runDir, "milestones");
  const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);
  const milestoneText = read(join(milestones, `${milestone}.md`)) ?? fail(`${join(milestones, `${milestone}.md`)} does not exist`);
  const otherMilestoneTexts = readdirSync(milestones).filter((name) => name.endsWith(".md") && name !== `${milestone}.md`)
    .sort().map((name) => readFileSync(join(milestones, name), "utf8"));
  const packet = assemblePacket({ milestone, taskId, milestoneText, deferredText: read(join(runDir, "DEFERRED.md")) ?? "", otherMilestoneTexts });
  const packetPath = join(runDir, "packets", `${taskId}.md`);
  mkdirSync(join(runDir, "packets"), { recursive: true });
  writeFileSync(packetPath, packet.text);
  const { text: written, ...summary } = packet;
  return { packet_path: packetPath, bytes: Buffer.byteLength(written), ...summary };
}

function invokedDirectly() {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly() && ["--help", "-h"].includes(process.argv[2] ?? "")) {
  process.stdout.write(usage());
} else if (invokedDirectly()) {
  try {
    process.stdout.write(`${JSON.stringify(main(process.argv.slice(2)), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`prepare-spawn: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
