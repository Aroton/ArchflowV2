import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const scriptPath = join(root, "skills", "archflow-run", "scripts", "counter-review.sh");
const temporaryRoots: string[] = [];

function git(cwd: string, ...argv: string[]): void {
  const result = spawnSync("git", argv, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_AUTHOR_NAME: "ArchFlow Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "ArchFlow Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
  expect(result.status, result.stderr).toBe(0);
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("counter-review.sh", () => {
  it("writes the markdown review directly to md-out and saves a slim metadata-only result.json without summary.json", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archflow-cr-script-"));
    temporaryRoots.push(dir);
    const repo = join(dir, "repo");
    const out = join(dir, "packets", "M1-T1-cr1");
    const mdOut = join(dir, "reviews", "M1-T1-cr1.md");
    await mkdir(repo, { recursive: true });
    await mkdir(out, { recursive: true });
    git(repo, "init", "-q");
    await writeFile(join(repo, "app.ts"), "export const v = 1;\n");
    git(repo, "add", "app.ts");
    git(repo, "commit", "-q", "-m", "initial");
    await writeFile(join(repo, "app.ts"), "export const v = 2;\n");

    await writeFile(join(out, "ask.txt"), "Update v to 2\n");
    await writeFile(join(out, "plan.txt"), "Change app.ts\n");
    await writeFile(join(out, "verification.txt"), "npm test: passed in 1s\n");

    const fakeCli = join(dir, "fake-archflow-local.sh");
    await writeFile(
      fakeCli,
      `#!/usr/bin/env bash
cat <<'JSON'
{
  "schema_version": "1",
  "ok": true,
  "value": {
    "reports": [
      {
        "role": "counter-reviewer",
        "route": { "model": "gpt-6.2-sol", "effort": "high" },
        "outcome": "issues_found",
        "feedback": "app.ts:1 — v changed without updating tests.",
        "usage": { "input_tokens": 1200, "output_tokens": 150 }
      }
    ],
    "human_review_reasons": ["Declared path matches **/*.sql"],
    "failures": []
  }
}
JSON
`,
    );
    await chmod(fakeCli, 0o755);

    const run = spawnSync("bash", [scriptPath, repo, out, "claude", "implementation", "counter-reviewer", mdOut], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, ARCHFLOW_LOCAL: fakeCli },
    });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain(`wrote ${mdOut}`);

    // Markdown lives once at mdOut; no summary.json, no leftover raw file, no duplicate summary.md.
    expect(existsSync(join(out, "summary.json"))).toBe(false);
    expect(existsSync(join(out, "summary.md"))).toBe(false);
    expect(existsSync(join(out, "result.raw.json"))).toBe(false);

    const reviewMd = await readFile(mdOut, "utf8");
    expect(reviewMd).toContain("# Counter-review (implementation, counter-reviewer)");
    expect(reviewMd).toContain("**OK:** true · **Exit:** 0 · **Human-review reasons:** 1 · **Failed roles:** 0");
    expect(reviewMd).toContain("## counter-reviewer (`gpt-6.2-sol` / `high`) — `issues_found`");
    expect(reviewMd).toContain("app.ts:1 — v changed without updating tests.");
    expect(reviewMd).toContain("## Human-review reasons\n- Declared path matches **/*.sql");
    expect(reviewMd).not.toContain("## Failures");

    const resultJson = JSON.parse(await readFile(join(out, "result.json"), "utf8")) as {
      ok: boolean;
      exit: number;
      review_md: string;
      human_review_reasons: string[];
      failures: unknown[];
      reports: Array<Record<string, unknown>>;
    };
    expect(resultJson).toEqual({
      ok: true,
      exit: 0,
      review_md: mdOut,
      error: null,
      failures: [],
      human_review_reasons: ["Declared path matches **/*.sql"],
      reports: [
        {
          role: "counter-reviewer",
          route: { model: "gpt-6.2-sol", effort: "high" },
          outcome: "issues_found",
          usage: { input_tokens: 1200, output_tokens: 150 },
        },
      ],
    });
    expect(resultJson.reports[0]).not.toHaveProperty("feedback");
    expect(resultJson.reports[0]).not.toHaveProperty("report");
  });

  it("writes summary.md in out-dir and links result.json to it when md-out is omitted", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archflow-cr-script-default-"));
    temporaryRoots.push(dir);
    const repo = join(dir, "repo");
    const out = join(dir, "packets", "M1-T2-cr1");
    await mkdir(repo, { recursive: true });
    await mkdir(out, { recursive: true });
    git(repo, "init", "-q");
    await writeFile(join(repo, "a.ts"), "1\n");
    git(repo, "add", "a.ts");
    git(repo, "commit", "-q", "-m", "initial");
    await writeFile(join(repo, "a.ts"), "2\n");
    await writeFile(join(out, "ask.txt"), "Ask\n");
    await writeFile(join(out, "plan.txt"), "Plan\n");

    const fakeCli = join(dir, "fake-clean.sh");
    await writeFile(
      fakeCli,
      `#!/usr/bin/env bash
echo '{"schema_version":"1","ok":true,"value":{"reports":[{"role":"counter-reviewer","route":{"model":"gpt-6.2-sol","effort":"high"},"outcome":"no_issues_found","feedback":"No blocking issues."}],"human_review_reasons":[],"failures":[]}}'
`,
    );
    await chmod(fakeCli, 0o755);

    const run = spawnSync("bash", [scriptPath, repo, out, "claude", "implementation", "counter-reviewer"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, ARCHFLOW_LOCAL: fakeCli },
    });
    expect(run.status, run.stderr).toBe(0);
    const summaryMdPath = join(out, "summary.md");
    expect(await readFile(summaryMdPath, "utf8")).toContain("No blocking issues.");
    const resultJson = JSON.parse(await readFile(join(out, "result.json"), "utf8")) as { review_md: string };
    expect(resultJson.review_md).toBe(summaryMdPath);
  });

  it("writes a fallback failure markdown document when the CLI exits without valid JSON", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archflow-cr-script-fail-"));
    temporaryRoots.push(dir);
    const repo = join(dir, "repo");
    const out = join(dir, "packets", "plan-cr1");
    const mdOut = join(dir, "reviews", "plan-cr1.md");
    await mkdir(repo, { recursive: true });
    await mkdir(out, { recursive: true });
    git(repo, "init", "-q");
    await writeFile(join(repo, "README.md"), "hi\n");
    git(repo, "add", "README.md");
    git(repo, "commit", "-q", "-m", "initial");

    await writeFile(join(out, "ask.txt"), "Plan ask\n");
    await writeFile(join(out, "plan.txt"), "Plan body\n");

    const fakeCli = join(dir, "fake-fail.sh");
    await writeFile(fakeCli, "#!/usr/bin/env bash\nexit 1\n");
    await chmod(fakeCli, 0o755);

    const run = spawnSync("bash", [scriptPath, repo, out, "claude", "plan", "", mdOut], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, ARCHFLOW_LOCAL: fakeCli },
    });
    expect(run.status).toBe(1);
    const reviewMd = await readFile(mdOut, "utf8");
    expect(reviewMd).toContain("**OK:** false · **Exit:** 1");
    expect(reviewMd).toContain("No parseable review output was produced");
    const resultJson = JSON.parse(await readFile(join(out, "result.json"), "utf8")) as { ok: boolean; review_md: string };
    expect(resultJson.ok).toBe(false);
    expect(resultJson.review_md).toBe(mdOut);
  });

  it("excludes prior run review files from plan-stage paths.json and renders ProjectError diagnostic issues", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archflow-cr-script-plan-"));
    temporaryRoots.push(dir);
    const repo = join(dir, "repo");
    const out = join(dir, "packets", "plan-cr2");
    const mdOut = join(repo, ".archflow", "runs", "demo", "reviews", "plan-cr2.md");
    await mkdir(join(repo, ".archflow", "runs", "demo", "reviews"), { recursive: true });
    await mkdir(out, { recursive: true });
    git(repo, "init", "-q");
    await writeFile(join(repo, "README.md"), "hi\n");
    git(repo, "add", "README.md");
    git(repo, "commit", "-q", "-m", "initial");

    await writeFile(join(repo, ".archflow", "runs", "demo", "PLAN.md"), "# Plan\n");
    await writeFile(join(repo, ".archflow", "runs", "demo", "reviews", "plan-cr1.md"), "# Prior review\n");
    await writeFile(join(out, "ask.txt"), "Plan ask\n");
    await writeFile(join(out, "plan.txt"), "# Plan\n");

    const fakeCli = join(dir, "fake-contract-invalid.sh");
    await writeFile(
      fakeCli,
      `#!/usr/bin/env bash
cat <<'JSON'
{
  "schema_version": "1",
  "ok": false,
  "error": {
    "code": "CONTRACT_INVALID",
    "diagnostic": {
      "parameters": {
        "issues": ["payload.paths must not be empty"]
      }
    }
  }
}
JSON
exit 1
`,
    );
    await chmod(fakeCli, 0o755);

    const run = spawnSync("bash", [scriptPath, repo, out, "claude", "plan", "", mdOut], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, ARCHFLOW_LOCAL: fakeCli },
    });
    expect(run.status).toBe(1);

    const paths = JSON.parse(await readFile(join(out, "paths.json"), "utf8")) as string[];
    expect(paths).toContain(".archflow/runs/demo/PLAN.md");
    expect(paths).not.toContain(".archflow/runs/demo/reviews/plan-cr1.md");

    const reviewMd = await readFile(mdOut, "utf8");
    expect(reviewMd).toContain("**Error:** `CONTRACT_INVALID` — payload.paths must not be empty");
  });

  it("exits nonzero when md-out cannot be written", async () => {
    const dir = await mkdtemp(join(tmpdir(), "archflow-cr-script-mderr-"));
    temporaryRoots.push(dir);
    const repo = join(dir, "repo");
    const out = join(dir, "packets", "M1-T1-cr1");
    const mdOutDir = join(dir, "existing-dir");
    await mkdir(repo, { recursive: true });
    await mkdir(out, { recursive: true });
    await mkdir(mdOutDir, { recursive: true });
    git(repo, "init", "-q");
    await writeFile(join(repo, "a.ts"), "1\n");
    git(repo, "add", "a.ts");
    git(repo, "commit", "-q", "-m", "initial");
    await writeFile(join(repo, "a.ts"), "2\n");
    await writeFile(join(out, "ask.txt"), "Ask\n");
    await writeFile(join(out, "plan.txt"), "Plan\n");

    const fakeCli = join(dir, "fake-ok.sh");
    await writeFile(
      fakeCli,
      `#!/usr/bin/env bash
echo '{"schema_version":"1","ok":true,"value":{"reports":[],"human_review_reasons":[],"failures":[]}}'
`,
    );
    await chmod(fakeCli, 0o755);

    const run = spawnSync("bash", [scriptPath, repo, out, "claude", "implementation", "counter-reviewer", mdOutDir], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, ARCHFLOW_LOCAL: fakeCli },
    });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain(`counter-review: cannot write ${mdOutDir}`);
  });
});
