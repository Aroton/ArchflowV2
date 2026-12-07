import process from "node:process";
import { parseArgs } from "node:util";

import { canonicalJsonBytes } from "../contracts/canonical.js";
import { createProjectError, type ProjectResult } from "../contracts/errors.js";
import { assertPlainJson, type PlainJsonValue } from "../contracts/plain-json.js";
import { LOCAL_COMMANDS, runLocalCommand, type LocalCommand } from "./commands.js";

function usageText(): string {
  return [
    "usage: archflow-local <command> [options]",
    "commands (neither reads stdin):",
    "  init [--force]                 scaffolds .archflow/config.yaml and the constitution; --force refreshes shipped defaults and other",
    "                                 scaffold files (including config.yaml), preserves custom/, and migrates flat constitution rules",
    "  config [--subject <phase-design|phase-impl> [--worktree <path>] [--changed-path <path>]...]",
    "                                 reports effective run routing, constitution and rubric paths, and approval-rule triggers",
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const parsed = parseArgs({
    args: process.argv.slice(2), allowPositionals: true, strict: true,
    options: {
      force: { type: "boolean" },
      subject: { type: "string" }, worktree: { type: "string" }, "changed-path": { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
  });
  if (parsed.values.help || parsed.positionals.length === 0) {
    process.stdout.write(usageText());
    return;
  }
  if (parsed.positionals.length !== 1 || !LOCAL_COMMANDS.includes(parsed.positionals[0] as LocalCommand)) {
    throw new TypeError(`unknown archflow-local command "${parsed.positionals.join(" ")}"; run archflow-local --help for the command list`);
  }
  const command = parsed.positionals[0] as LocalCommand;
  if (parsed.values.force === true && command !== "init") {
    throw new TypeError(`--force is supported only by init`);
  }
  if (command !== "config" && (parsed.values.subject !== undefined || parsed.values.worktree !== undefined || parsed.values["changed-path"] !== undefined)) {
    throw new TypeError("--subject, --worktree and --changed-path are supported only by config");
  }
  if (command === "config" && parsed.values.subject === undefined && (parsed.values.worktree !== undefined || parsed.values["changed-path"] !== undefined)) {
    throw new TypeError("--worktree and --changed-path require --subject");
  }
  const result = await runLocalCommand({ command, working_directory: process.cwd(),
    ...(parsed.values.subject === undefined ? {} : { subject: parsed.values.subject }),
    ...(parsed.values.worktree === undefined ? {} : { worktree: parsed.values.worktree }),
    ...(parsed.values["changed-path"] === undefined ? {} : { changed_paths: parsed.values["changed-path"] }),
    ...(parsed.values.force === true ? { force: true } : {}) });
  assertPlainJson(result, "local command result");
  if (result !== null && typeof result === "object" && !Array.isArray(result) && (result as Record<string, unknown>).ok === false) {
    process.exitCode = 1;
    const error = (result as Record<string, unknown>).error;
    const code = error !== null && typeof error === "object" && !Array.isArray(error) && typeof (error as Record<string, unknown>).code === "string"
      ? (error as Record<string, unknown>).code
      : "PROJECT_ERROR";
    process.stderr.write(`${command} failed: ${code}\n`);
  }
  process.stdout.write(canonicalJsonBytes(result as PlainJsonValue));
}

function failureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim() === "" ? "local command failed" : message;
}

function commandFailure(error: unknown): ProjectResult<never> {
  const message = failureMessage(error);
  return Object.freeze({
    schema_version: "1" as const,
    ok: false as const,
    error: createProjectError("CONTRACT_INVALID", {
      issue_code: "local-command-invalid",
      issues: [message.slice(0, 256)],
    }),
  });
}

main().catch((error) => {
  const message = failureMessage(error);
  process.stdout.write(canonicalJsonBytes(commandFailure(error) as unknown as PlainJsonValue));
  process.stderr.write(`${message.replace(/\s+/gu, " ").slice(0, 512)}\n`);
  process.exitCode = 1;
});
