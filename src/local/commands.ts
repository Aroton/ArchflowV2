import { runLocalConfig } from "./config.js";
import type { ProjectResult } from "../contracts/errors.js";
import type { PlainJsonValue } from "../contracts/plain-json.js";
import { runInit } from "../init/index.js";

/** Every command is input-free: none reads stdin, because parents commonly keep it open. */
export const LOCAL_COMMANDS = Object.freeze(["init", "config"] as const);
export type LocalCommand = typeof LOCAL_COMMANDS[number];

type CommandInput = Readonly<{
  command: LocalCommand;
  working_directory: string;
  force?: boolean;
  subject?: string;
  worktree?: string;
  changed_paths?: readonly string[];
}>;

const LOCAL_COMMAND_HANDLERS: Readonly<Record<LocalCommand, (input: CommandInput) => Promise<PlainJsonValue | ProjectResult<unknown>>>> = Object.freeze({
  init: (input) => runInit({ working_directory: input.working_directory, ...(input.force === true ? { force: true } : {}) }),
  config: (input) => runLocalConfig({
    working_directory: input.working_directory,
    ...(input.subject === undefined ? {} : { subject: input.subject }),
    ...(input.worktree === undefined ? {} : { worktree: input.worktree }),
    ...(input.changed_paths === undefined ? {} : { changed_paths: input.changed_paths }),
  }),
});

export async function runLocalCommand(input: CommandInput): Promise<PlainJsonValue | ProjectResult<unknown>> {
  if (!LOCAL_COMMANDS.includes(input.command)) throw new TypeError(`unknown local command: ${input.command}`);
  return LOCAL_COMMAND_HANDLERS[input.command](input);
}
