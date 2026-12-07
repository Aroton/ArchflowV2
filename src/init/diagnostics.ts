import { parseSafeCode } from "../contracts/evidence.js";
import { createGitRunner } from "../repository/git.js";

/**
 * What init reports beside the scaffold. Archforge launches every sub-agent CLI, so init no longer preflights them; it
 * reports only the Node version and generated files an ancestor ignore rule would hide.
 */
export type InitDiagnostics = Readonly<{
  schema_version: "1";
  node_version: string;
  ignored_generated_assets: readonly string[];
  recovery_guidance: readonly string[];
}>;

const GENERATED_ASSET_PATHS = Object.freeze([
  ".archflow/.gitignore",
  ".archflow/config.yaml",
  ".archflow/constitution/README.md",
]);

export async function diagnoseIgnoredGeneratedAssets(repository: string): Promise<readonly string[]> {
  const runner = createGitRunner({ cwd: repository });
  const ignored: string[] = [];
  for (const path of GENERATED_ASSET_PATHS) {
    try {
      const result = await runner.run({
        argv: ["check-ignore", "--quiet", "--no-index", "--", path],
        operation: parseSafeCode("init-check-generated-asset-ignore"),
        expectedAbsence: [{ code: 1, stderrIncludes: "" }],
      });
      if (!result.absent) ignored.push(path);
    } catch { /* This list is advisory. */ }
  }
  return Object.freeze(ignored);
}

export type InitDiagnosticsInput = Readonly<{ working_directory: string }>;

export async function collectInitDiagnostics(input: InitDiagnosticsInput): Promise<InitDiagnostics> {
  const ignoredAssets = await diagnoseIgnoredGeneratedAssets(input.working_directory);
  return Object.freeze({
    schema_version: "1",
    node_version: process.versions.node,
    ignored_generated_assets: ignoredAssets,
    recovery_guidance: Object.freeze([
      ...(ignoredAssets.length === 0 ? [] : [`Generated ArchFlow assets are hidden by an ancestor Git ignore rule: ${ignoredAssets.join(", ")}. Review that rule and explicitly add the intended files; init does not rewrite repository ignore policy.`]),
      "Initialization is idempotent: re-running the full command is the supported recovery path after any interrupted step.",
    ]),
  });
}
