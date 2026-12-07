import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { collectInitDiagnostics, diagnoseIgnoredGeneratedAssets } from "../../src/init/diagnostics.js";

describe("init diagnostics", () => {
  it("reports generated assets hidden by ancestor ignore rules", async () => {
    const repository = await mkdtemp(join(tmpdir(), "archflow-init-hidden-assets-"));
    try {
      execFileSync("git", ["-c", "init.defaultBranch=main", "init", "-q"], { cwd: repository });
      await writeFile(join(repository, ".gitignore"), ".archflow/\n.mcp.json\n", "utf8");
      const hidden = await diagnoseIgnoredGeneratedAssets(repository);
      expect(hidden).toEqual([".archflow/.gitignore", ".archflow/config.yaml", ".archflow/constitution/README.md"]);
    } finally {
      await rm(repository, { recursive: true, force: true });
    }
  });

  it("reports the Node version and ignored assets only, with no reviewer CLI or MCP findings", async () => {
    const repository = await mkdtemp(join(tmpdir(), "archflow-init-diagnostics-"));
    try {
      execFileSync("git", ["-c", "init.defaultBranch=main", "init", "-q"], { cwd: repository });
      await writeFile(
        join(repository, ".mcp.json"),
        `${JSON.stringify({ mcpServers: { archflow: { type: "stdio", command: "archflow-mcp", args: [], timeout: 120_000 } } }, null, 2)}\n`,
        "utf8",
      );
      await mkdir(join(repository, ".codex"), { recursive: true });
      await writeFile(join(repository, ".codex", "config.toml"), "[mcp_servers.archflow]\ncommand = \"archflow-mcp\"\nargs = []\n", "utf8");

      const result = await collectInitDiagnostics({ working_directory: repository });

      // Archforge launches every sub-agent CLI, so init no longer preflights claude or codex.
      expect(Object.keys(result).sort()).toEqual(["ignored_generated_assets", "node_version", "recovery_guidance", "schema_version"]);
      expect(result.node_version).toBe(process.versions.node);
      expect(JSON.stringify(result)).not.toMatch(/mcp|claude|codex|timeout|trust|approval/iu);
    } finally {
      await rm(repository, { recursive: true, force: true });
    }
  });
});
