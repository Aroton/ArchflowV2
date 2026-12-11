import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { FORGE_RUN_ROLES } from "../../src/contracts/config.js";
import { PROJECT_ERROR_DEFINITIONS } from "../../src/contracts/errors.js";
import { LOCAL_COMMANDS } from "../../src/local/commands.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const skillNames = [
  "archflow-init",
  "archflow-explore",
  "archflow-constitution",
  "archflow-counter-review",
  "archflow-compact",
  "archflow-run-forge",
] as const;
function skill(name: typeof skillNames[number]): string {
  return readFileSync(resolve(root, "skills", name, "SKILL.md"), "utf8");
}

/**
 * The `prepare-spawn.mjs` calls a run-skill document names that the helper would reject. A command line is an inline
 * code span, or a line of a fenced block with its `\` continuations joined. `resolve …` and `--role …` spans are
 * resolve calls; any other span that starts with a flag names a flag of some command. Flags are whole tokens, and a
 * concrete role (not a `<…>` placeholder), as `--role x` or `--role=x`, is one the configuration defines.
 */
function prepareSpawnProblems(source: string, commands: Record<string, Record<string, unknown>>): string[] {
  let fenced = false;
  const codeLines: string[] = [];
  for (const line of source.split("\n")) {
    const text = line.trim();
    if (text.startsWith("```")) fenced = !fenced;
    else if (fenced && codeLines.at(-1)?.endsWith("\\")) codeLines.push(`${codeLines.pop()!.slice(0, -1)} ${text}`);
    else if (fenced) codeLines.push(text);
    else codeLines.push(...[...line.matchAll(/`([^`]+)`/gu)].map((match) => match[1]!.trim()));
  }
  const anyFlag = new Set(Object.values(commands).flatMap((flags) => Object.keys(flags)));
  const problems: string[] = [];
  for (const text of codeLines) {
    const call = /prepare-spawn\.mjs\s+([a-z-]+)/u.exec(text);
    const command = call?.[1] ?? (/^(?:resolve\s|--role[\s=])/u.test(text) ? "resolve" : undefined);
    if (command === undefined && !text.startsWith("--")) continue;
    if (command !== undefined && !(command in commands)) problems.push(`command ${command}: ${text}`);
    const flags = command === undefined ? anyFlag : new Set(Object.keys(commands[command] ?? {}));
    for (const [, flag] of text.matchAll(/(?<![\w-])--([\w-]+)/gu)) {
      if (!flags.has(flag!)) problems.push(`flag --${flag}: ${text}`);
    }
    for (const [, role] of text.matchAll(/(?<![\w-])--role(?:=|\s+)([^\s`]+)/gu)) {
      if (!role!.includes("<") && !(FORGE_RUN_ROLES as readonly string[]).includes(role!)) problems.push(`role ${role}: ${text}`);
    }
  }
  return problems;
}

/**
 * The allow-lists are the global enforcement: any skill naming a retired tool or a retired helper
 * command fails the contract, no cohort carve-outs.
 */
const retiredHelperChoreography = [
  "archflow-local build-request",
  "archflow-local envelope",
  "archflow-local decide",
  "archflow-local gate-preview",
  "archflow-local commit",
  "archflow-local status",
  "archflow-local review",
  "staged.reference",
] as const;

function frontmatter(source: string): Readonly<Record<string, string>> {
  const match = /^---\n([\s\S]*?)\n---\n/u.exec(source);
  if (match?.[1] === undefined) throw new TypeError("skill frontmatter is missing");
  return Object.fromEntries(match[1].split("\n").map((line) => {
    const separator = line.indexOf(":");
    if (separator < 1) throw new TypeError("skill frontmatter line is invalid");
    return [line.slice(0, separator), line.slice(separator + 1).trim()];
  }));
}

describe("canonical skill contracts", () => {
  it("names only shipped local commands and project errors, and no MCP tool", () => {
    for (const name of skillNames) {
      const source = skill(name);
      const commands = [...source.matchAll(/\barchflow-local\s+([a-z][a-z-]*)/gu)].map((match) => match[1]!);
      const namedErrors = [...source.matchAll(/\b[A-Z][A-Z_]+\b/gu)]
        .map((match) => match[0])
        .filter((error) => error.includes("_") && error !== "SKILL");
      for (const command of commands) expect(LOCAL_COMMANDS, `${name} names ${command}`).toContain(command);
      expect(source, `${name} names an MCP tool`).not.toMatch(/\barchflow_[a-z_]+\b/u);
      for (const error of namedErrors) expect(PROJECT_ERROR_DEFINITIONS, `${name} names ${error}`).toHaveProperty(error);
    }
  });

  it("names no retired tool or helper choreography in any skill", () => {
    for (const name of skillNames) {
      const source = skill(name);
      for (const banned of retiredHelperChoreography) {
        expect(source, `${name} names ${banned}`).not.toContain(banned);
      }
      expect(source, `${name} names a retired MCP tool`).not.toMatch(/\barchflow_[a-z_]+\b/u);
    }
  });

  it("keeps exact frontmatter on every skill", () => {
    for (const name of skillNames) {
      const fields = frontmatter(skill(name));
      expect(Object.keys(fields).sort()).toEqual(["description", "name"]);
      expect(fields.name).toBe(name);
      expect(fields.description).not.toBe("");
    }
  });

  it("keeps constitution maintenance within repository policy and preserves evolution", () => {
    const source = skill("archflow-constitution");
    expect(source).toContain("`.archflow/constitution/`");
    expect(source).toContain("increment");
    expect(source).toContain("never delete an ID");
    expect(source).toContain("takes effect for the next review that reads the repository");
    expect(source).toContain("never claim it changed a review that already ran");
    expect(source).not.toContain("archflow_");
  });

  it("completes requested maintenance without repeat approval while preserving real boundaries", () => {
    const explore = skill("archflow-explore");
    expect(explore).toContain("invocation authorizes routine page updates and their commit");
    expect(explore).not.toContain("stop for confirmation");
    expect(explore).not.toContain("until the user explicitly approves");
    expect(explore).toContain("preserve unrelated");
    const init = skill("archflow-init");
    expect(init).toContain("without another approval");
    expect(init).toContain("only when the human chooses it");
    expect(init).toContain("host's human approval/trust boundary");
    const constitution = skill("archflow-constitution");
    expect(constitution).toContain("scoped edits and their commit without another approval");
    expect(constitution).toContain("An explanation or inspection request authorizes no edits");
    expect(constitution).toContain("Preserve custom rules and triggers");
    const compact = skill("archflow-compact");
    expect(compact).toContain("host-agnostic");
    expect(compact).toContain("shared/COMPACT.md");
    expect(compact).toContain(".archflow/runs/");
    expect(compact).toContain("authorizes scoped in-place compaction");
    expect(compact).toContain("without another approval");
    expect(compact).toContain("shared/scripts/cleanup.sh");
    expect(compact).toContain("--ship");
    expect(compact).toContain("explicit human confirmation");
    expect(compact).toContain("preserve all unrelated");
    expect(compact).toContain("in-flight");
    expect(compact).toMatch(/\bgit\b/i);
  });

  it("keeps init output relayed conversationally and drops retired review vocabulary", () => {
    const all = skillNames.map(skill).join("\n");
    expect(skill("archflow-init")).toContain("Do not relay raw output");
    expect(all).not.toContain("archflow-local gate-counter");
    expect(all).not.toContain("SUPPLEMENTAL_REVIEW_REQUIRED");
    expect(all).not.toContain("supplemental_outcome");
  });

  it("gates the Archforge run skill on its sub-agent tools and keeps the run's human gates", () => {
    const source = skill("archflow-run-forge");
    // The entry gate is one paragraph: it names each required tool in its condition, then says to stop.
    const gate = source.split("\n").find((line) => line.startsWith("**Check for those tools before anything else"));
    expect(gate).toBeDefined();
    const [condition, stop] = gate!.split("this is not an Archforge daemon session");
    expect(stop).toBeDefined();
    for (const tool of ["spawn_agent", "get_context_usage", "compact_session"]) {
      expect(condition, tool).toContain(`\`${tool}\``);
    }
    // The inventory names the six parent tools; waiting is event-driven, so no document names a wait tool.
    const inventory = source.split("\n").find((line) => line.includes("`archforge_subagents` MCP tools"));
    expect(inventory).toBeDefined();
    for (const tool of ["spawn_agent", "message_agent", "list_agents", "stop_agent", "get_context_usage", "compact_session"]) {
      expect(inventory, tool).toContain(`\`${tool}\``);
    }
    const protocol = readFileSync(resolve(root, "skills", "archflow-run-forge", "PROTOCOL.md"), "utf8");
    for (const [file, text] of [["SKILL.md", source], ["PROTOCOL.md", protocol], ["archflow-counter-review/SKILL.md", skill("archflow-counter-review")]] as const) {
      expect(text, file).not.toContain("wait_agents");
    }
    expect(stop).toContain("Do no run work, read nothing of the run, and stop with one message");
    expect(source).toContain("When the chat is in Archforge's Plan mode, the run cannot work");
    expect(source).toContain("the lookups run on this host's own sub-agents on a cheap model; the two panels, solution research and alternative designs, are `spawn_agent` spawns");
    expect(source).toContain("Resolve `--role first-plan");
    expect(source).toContain("`--role plan-review --run <name> --writer-cli <planner CLI> --subject phase-design --worktree <repository root>`");
    expect(source).toContain("the resolve refuses a `plan-review` route on that same CLI");
    expect(source).toContain("`--changed-path <path>`");
    expect(source).toContain("`--role adjudicator");
    expect(source).toContain("check-approval --subject phase-impl --worktree <task worktree>");
    // The approved tree is the merged tree: one staged index is checked, hashed, committed and squash-merged.
    const approval = source.split("\n").find((line) => line.includes("check-approval --subject phase-impl --worktree <task worktree>"))!;
    expect(approval).toContain("`git write-tree`");
    expect(approval).toContain("The scratch commit is made from that same index");
    // HEAD goes back to the task's base before staging, so an agent's commit stays in the check; nothing resets after.
    const [beforeStaging, fromStaging] = approval.split("stage the whole task in its worktree");
    expect(beforeStaging).toContain("`git reset --soft <base sha>`");
    expect(fromStaging).not.toContain("git reset");
    expect(approval).toContain("`subject_match`");
    expect(approval).toContain("`content_matches`");
    // Per-task approval halts come from the final implementation check alone, never from a plan-stage match.
    expect(source).not.toContain("Each of those tasks still halts before it merges");
    expect(source).toContain("a task halts before it merges only when its final implementation check answers `halt`");
    expect(source).toContain("The only exemption is the human's approval of that task's exact final tree");
    // A task never merges on a check run under a review policy it changed: changing the policy halts for the human.
    expect(approval).toContain("neither does a task whose diff changes anything in `.archflow/config.yaml` or `.archflow/constitution/`, whatever the check answers");
    expect(source).toContain("Approving the plan at STOP 0 never counts");
    expect(source).toContain("explicitly approves the plan at STOP 0");
    expect(source).toContain("Honor every STOP the plan declares");
    expect(source).toContain("a `light` task gets Reviewer 1, from another model family than the writer's");
    expect(source).toContain("a `full` task gets Reviewer 1 and also Reviewer 2, from the writer's family");
    expect(source).toContain("never substitute self-review");
    expect(readlinkSync(resolve(root, "skills", "archflow-run-forge", "shared"))).toBe("../../skill-resources/arch-plan");
  });

  it("names only real prepare-spawn commands, flags and links in the Archforge run skill", async () => {
    const skillDir = resolve(root, "skills", "archflow-run-forge");
    const { COMMANDS } = (await import(pathToFileURL(resolve(skillDir, "scripts", "prepare-spawn.mjs")).href)) as
      { COMMANDS: Record<string, Record<string, unknown>> };
    for (const file of ["SKILL.md", "PLANNING.md", "PROTOCOL.md"]) {
      const source = readFileSync(resolve(skillDir, file), "utf8");
      expect(source, `${file} names an MCP tool`).not.toMatch(/\barchflow_[a-z_]+\b/u);
      for (const [, command] of source.matchAll(/\barchflow-local\s+([a-z][a-z-]*)/gu)) {
        expect(LOCAL_COMMANDS, `${file} names archflow-local ${command}`).toContain(command);
      }
      expect(prepareSpawnProblems(source, COMMANDS), file).toEqual([]);
      for (const [, target] of source.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/gu)) {
        if (/^[a-z]+:/u.test(target!)) continue;
        expect(existsSync(resolve(skillDir, target!)), `${file} links ${target}`).toBe(true);
      }
    }
    // The audit itself catches each way a call can go wrong.
    const valid = "`resolve --role reviewer-1 --run <name> --writer-cli <writer CLI>`";
    expect(prepareSpawnProblems(valid, COMMANDS)).toEqual([]);
    for (const broken of [
      "`resolve --role reviewer-1 --run <name> --writer-cli2 <writer CLI>`",
      "`resolve --role reviewer_1 --run <name>`",
      "`--role=reviewer_1 --run <name>`",
      "`node <skill dir>/scripts/prepare-spawn.mjs resolve --role=typo --run <name>`",
      "```bash\nnode <skill dir>/scripts/prepare-spawn.mjs check-approval --subject phase-impl \\\n    --writer-cli claude\n```",
      "```bash\n    --writer-cli2 claude\n```",
      "`node <skill dir>/scripts/prepare-spawn.mjs resolv --role implementer`",
    ]) {
      expect(prepareSpawnProblems(broken, COMMANDS), broken).not.toEqual([]);
    }
  });

  it("keeps the Archforge run protocol's edit scopes, reviewer families, approval check and reload", () => {
    const protocol = readFileSync(resolve(root, "skills", "archflow-run-forge", "PROTOCOL.md"), "utf8");
    // Only implementers and fixers run in the task worktree; reviewers are resolved against the writer's CLI.
    expect(protocol).toContain("`--role implementer --run <name> --domain <domain> --task <id> --worktree <worktree>`");
    expect(protocol).toContain("`--role reviewer-1 --run <name> --domain <domain> --task <id> --writer-cli <writer CLI> --subject phase-impl --worktree <worktree>`");
    expect(protocol).toContain("`--role reviewer-2 --run <name> --domain <domain> --task <id> --writer-cli <writer CLI>`");
    expect(protocol).toContain("check-approval --subject phase-impl --worktree <worktree> --repo <repository root>");
    // The policy-file halt is detected on both sides of the squash, and the integrated result's id leaves out the
    // run's files, so committing the halt entry does not change what the human approved.
    expect(protocol).toContain("git -C <worktree> diff --cached --name-only <base sha> -- .archflow/config.yaml .archflow/constitution");
    expect(protocol).toContain("git diff --cached --name-only HEAD -- .archflow/config.yaml .archflow/constitution");
    expect(protocol).toContain("git ls-files -s -- ':!.archflow/runs' | git hash-object --stdin");
    // Approval policy always comes from the parent checkout, never from the task's own `.archflow/config.yaml`.
    for (const [file, source] of [["SKILL.md", skill("archflow-run-forge")], ["PROTOCOL.md", protocol]] as const) {
      for (const line of source.split("\n").filter((text) => text.includes("check-approval --"))) {
        expect(line, file).toContain("--repo <repository root>");
      }
      expect(source, file).not.toMatch(/(?:^|[\s`])cd <(?:task )?worktree>/mu);
    }
    // The post-compaction session rebuilds its state from the run's files, not from a summary.
    const reload = /The reload message, with every `<…>` filled in:\n\n```\n([\s\S]*?)\n```/u.exec(protocol)?.[1];
    expect(reload).toBeDefined();
    for (const read of ["<skill dir>/SKILL.md", "<skill dir>/PROTOCOL.md", "<run dir>/PROGRESS.md", "<run dir>/milestones/M<n>.md",
      "awk '/^## /{shared = / \\(shared\\)$/} shared' <run dir>/PLAN.md", "grep -n -A1 '^## ADR' <run dir>/DECISIONS.md", "git worktree list"]) {
      expect(reload, read).toContain(read);
    }
  });

  it("spawns every run review and adjudication through Archforge, never the standalone counter-review", () => {
    const forge = resolve(root, "skills", "archflow-run-forge");
    const shared = resolve(root, "skill-resources", "arch-plan");
    const read = (path: string) => readFileSync(path, "utf8");
    for (const path of [
      ...["SKILL.md", "PLANNING.md", "PROTOCOL.md"].map((file) => resolve(forge, file)),
      resolve(forge, "scripts", "prepare-spawn.mjs"),
      ...["REVIEW.md", "COMPACT.md", "WORKTREES.md", "templates/PLAN.md", "templates/agents/reviewer.md"].map((file) => resolve(shared, file)),
    ]) {
      const source = read(path);
      for (const retired of ["counter-review.sh", "archflow-local review", "verification.txt", "review.XXXXXX", "scratch review worktree", "human_review_reasons"]) {
        expect(source, `${path} names ${retired}`).not.toContain(retired);
      }
    }
    expect(skill("archflow-run-forge")).toContain("check that `archflow-local --help` lists the `config` command.");

    const protocol = read(resolve(forge, "PROTOCOL.md"));
    // The delta review reads the fixer's trees in the task worktree with git -C, beside the fix verify.
    expect(protocol).toContain("prepare-spawn.mjs resolve --role reviewer-1 --run <name> --domain <domain> --task <id> --writer-cli <fixer CLI>");
    expect(protocol).toContain("`git -C <worktree> diff --stat <pre-tree> <post-tree>` and then `git -C <worktree> diff <pre-tree> <post-tree> -- <file>`");
    // The whole-milestone review and the adjudicator judge the same range, leaving the ledger and each roster agent out.
    expect(protocol).toContain("git diff --stat <milestone start sha> HEAD -- . ':!.archflow/runs' ':!.claude/agents/<agent>.md'");
    expect(protocol).toContain("`--role reviewer-1 --run <name> --writer-cli <producer CLI> --extra-file <run dir>/PLAN.md --extra-file <run dir>/milestones/M<n>.md`");
    expect(protocol).toContain("`--role adjudicator --run <name> --extra-file <run dir>/PLAN.md --extra-file <run dir>/milestones/M<n>.md` with one `--writer-cli` for each CLI that wrote any of the milestone's code");
    // An adjudication that skipped a rule does not pass the gate; its judged rows stay, and a re-run covers the rest in its own file.
    expect(protocol).toContain("a rule missing from `RULES:`, or at another version, means that rule was not judged, so the adjudication is incomplete and the gate cannot pass on it");
    expect(protocol).toContain("Spawn one fresh adjudicator for the missing rules alone, named in its prompt, writing the same file's stem with `-r2` (`reviews/gate-M<n>-constitution-r2.md`)");
    // The gate's verdict comes from both files' findings, so a PASS in the re-run never erases the first file's violation or trigger.
    expect(protocol).toContain("Triage the findings tables of both files and take the adjudication's verdict from their combined findings: a violation or human-review trigger in the first file stands whatever the `-r2` file returns.");
    expect(protocol).toContain("(except an adjudication's judged rules, above, whose `-r2` spawn is its one re-run)");
    // The gate adjudicates the final integrated milestone, and counts the orchestrator's own edits among its writers.
    expect(protocol).toContain("Skip the adjudicator only when the repository has no active rules");
    expect(protocol).toContain("add your own CLI to its route");
    expect(protocol).toContain("its task log's routes, fixers and your own fixups and conflict resolutions included");
    // A resumed run brings its reviewer personas up to the current template before they are spawned.
    expect(protocol).toContain("Before the first spawn, refresh any of the run's reviewer personas older than [the reviewer template](shared/templates/agents/reviewer.md)");
    // The refresh comes before the Resume step that sends interrupted work to a reviewer.
    const refreshStep = protocol.indexOf("2. Before the first spawn, refresh any of the run's reviewer personas");
    const recoveryStep = protocol.indexOf("3. Run `git status`");
    expect(refreshStep).toBeGreaterThan(-1);
    expect(recoveryStep).toBeGreaterThan(refreshStep);
    expect(protocol.slice(recoveryStep)).toContain("Send the work to a reviewer before spawning new work");
    expect(read(resolve(shared, "COMPACT.md"))).toContain("Refresh a reviewer that lacks a mode the template defines, or its `RULES:` return line, from the template, keeping the persona's own `Domain guidance` section");
    // A writer in the base family gets each reviewer at its own hatch; a cross-family writer escalation moves both to the step startup validated.
    expect(protocol).toContain("`--escalation <n>` for that reviewer alone when the row carries its hatch, so a `reviewer-2` hatch leaves Reviewer 1 at its base");
    expect(protocol).toContain("with the `--escalation` \"Which reviewer step\" gives Reviewer 2: Reviewer 1's only when the writer changed CLI family");
    expect(protocol).toContain("When an implementer or fixer escalation step `m` moved the writer to another CLI family, pass `--escalation <m>` to `reviewer-1` and `reviewer-2` alike, and to the delta review of that fixer's work");

    const reviewer = read(resolve(shared, "templates", "agents", "reviewer.md"));
    expect(reviewer).toContain("Spawned only by the {{run}} orchestrator");
    expect(reviewer).not.toMatch(/(?:^|[\s`])cd <worktree>/mu);
    expect(reviewer).toContain("a probe of the task's code runs on the worktree's bytes: build it in your scratch directory");
    for (const mode of ["delta-review", "milestone-review", "adjudicator"]) expect(reviewer).toContain(`- **${mode}.**`);
    expect(reviewer).toContain("`git -C <worktree> diff <pre-tree> <post-tree> -- <file>`");
    expect(reviewer).toContain("`<run dir>/reviews/<id>-cr<k>.md`");
    expect(reviewer).toContain("`<run dir>/reviews/gate-M<n>-cr.md`");
    expect(reviewer).toContain("':!.archflow/runs' ':!.claude/agents/<agent>.md'");
    // Compliance with every rule and the human-review trigger are separate judgments, and every rule is accounted for.
    expect(reviewer).toContain("judge the subject against the body of **every** active rule, whether or not it has a `review_trigger`");
    expect(reviewer).toContain("for each active rule with a `review_trigger`, decide whether the subject matches it");
    expect(reviewer).toContain("`<id>@<version> <ok | violation | trigger>`");
    expect(reviewer).toContain("RULES: <adjudicator only");

    // Both rosters give each reviewer the modes it takes.
    const planning = read(resolve(forge, "PLANNING.md"));
    expect(planning).toMatch(/^\| `<name>-<domain>-reviewer` \|.*delta-review/mu);
    expect(planning).toMatch(/^\| `<name>-reviewer` \|.*milestone-review/mu);
    const planTemplate = read(resolve(shared, "templates", "PLAN.md"));
    expect(planTemplate).toMatch(/^\| `<name>-<domain>-reviewer` \|.*delta-review/mu);
    expect(planTemplate).toMatch(/^\| `<name>-reviewer` \| reviews of those tasks;.*milestone-review/mu);
  });

  it("ships no retired forge scripts and carries no legacy adoption clauses in the compaction guide", () => {
    expect(existsSync(resolve(root, "skills", "archflow-run-forge", "scripts", "counter-review.sh"))).toBe(false);
    expect(existsSync(resolve(root, "skills", "archflow-run-forge", "scripts", "wait.sh"))).toBe(false);
    expect(readdirSync(resolve(root, "skills", "archflow-run-forge", "scripts")).sort()).toEqual(["prepare-spawn.mjs"]);
    const compact = readFileSync(resolve(root, "skill-resources", "arch-plan", "COMPACT.md"), "utf8");
    for (const legacy of ["Claude-Code-only `model`", "packets/<id>-cr*/", "rewrite the `Resume:` line", "rewriting the `/archflow-run`"]) {
      expect(compact, legacy).not.toContain(legacy);
    }
  });

  it("keeps the client instruction files byte-identical", () => {
    expect(readFileSync(resolve(root, "CLAUDE.md")))
      .toEqual(readFileSync(resolve(root, "AGENTS.md")));
  });
});
