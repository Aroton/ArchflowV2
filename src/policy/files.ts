import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";

import { CONSTITUTION_RULE_NAME } from "../contracts/constitution.js";

const BYTE_CAP = 25 * 1024 * 1024;

/** A policy file that is present but cannot be read safely: a symlink, a non-directory parent, or an oversized file. */
export class PolicyFileError extends Error {}

const absent = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Refuse symlink parents before opening repository policy material. */
async function safeParents(root: string, path: string): Promise<void> {
  let parent = root;
  for (const part of path.split("/").slice(0, -1)) {
    parent = join(parent, part);
    try {
      const stat = await lstat(parent);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new PolicyFileError("Policy paths must not traverse symlinks or non-directories.");
    } catch (error) { if (absent(error)) return; throw error; }
  }
}

/** Read a bounded regular UTF-8 file under `root`, refusing symlinks anywhere on the way. */
export async function regular(root: string, path: string): Promise<string> {
  await safeParents(root, path);
  const handle = await open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > BYTE_CAP) throw new PolicyFileError("A policy file must be a bounded regular file.");
    return new TextDecoder("utf-8", { fatal: true }).decode(await handle.readFile());
  } finally { await handle.close(); }
}

/**
 * Walk the constitution layers (flat, default, custom) once. The repository's `.archflow/constitution` wins; when it is
 * absent the shipped copy is read. Keys are repository-style paths under `.archflow/constitution/`; `locate` maps a key
 * to the file's absolute path.
 */
export async function loadConstitutionFiles(root: string, assets: string) {
  let policyRoot = root;
  let prefix = ".archflow/constitution";
  let source: "repo" | "template-default" = "repo";
  try {
    await safeParents(root, `${prefix}/placeholder`);
    const directory = await lstat(join(root, prefix));
    if (!directory.isDirectory() || directory.isSymbolicLink()) throw new PolicyFileError("Constitution must be a regular directory.");
  } catch (error) { if (!absent(error)) throw error; policyRoot = assets; prefix = "constitution"; source = "template-default"; }
  const files: Record<string, string> = {};
  for (const layer of ["", "default", "custom"]) {
    const relative = layer === "" ? prefix : `${prefix}/${layer}`;
    let entries;
    try { await safeParents(policyRoot, `${relative}/placeholder`); entries = await readdir(join(policyRoot, relative)); }
    catch (error) { if (absent(error)) continue; throw error; }
    for (const name of entries.filter((name) => CONSTITUTION_RULE_NAME.test(name)).sort()) {
      files[`.archflow/constitution/${layer === "" ? "" : `${layer}/`}${name}`] = await regular(policyRoot, `${relative}/${name}`);
    }
  }
  const locate = (key: string) => join(policyRoot, prefix, key.slice(".archflow/constitution/".length));
  return { files, source, locate };
}
