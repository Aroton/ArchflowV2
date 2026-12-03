#!/usr/bin/env node
/**
 * Generate intelligence rankings and subscription capacity charts
 * from `metrics/models.json`.
 *
 * Usage:
 *   node scripts/model-economics.mjs
 *   node scripts/model-economics.mjs --input metrics/models.json --out docs/research/model-economics.md
 *   node scripts/model-economics.mjs --stdout
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

function parseArgs(argv) {
  const opts = {
    input: resolve(REPO_ROOT, "metrics/models.json"),
    out: resolve(REPO_ROOT, "docs/research/model-economics.md"),
    calcHtml: resolve(REPO_ROOT, "docs/calculator/index.html"),
    stdout: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--input" && argv[i + 1]) {
      opts.input = resolve(argv[++i]);
    } else if (arg === "--out" && argv[i + 1]) {
      opts.out = resolve(argv[++i]);
    } else if (arg === "--stdout") {
      opts.stdout = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/model-economics.mjs [--input <json>] [--out <md>] [--stdout]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

const dollars = (n, digits = 2) => `$${n.toFixed(digits)}`;
const tasks = (budget, cost) => Math.floor(budget / cost).toLocaleString("en-US");

function barChart(labels, values, axis) {
  if (!values.length) return "";
  return [
    "```mermaid",
    "xychart-beta horizontal",
    `    x-axis [${labels.map((label) => JSON.stringify(label)).join(", ")}]`,
    `    y-axis "${axis}" 0 --> ${Math.ceil(Math.max(...values)) || 1}`,
    `    bar [${values.join(", ")}]`,
    "```",
  ].join("\n");
}

function renderReport(data) {
  const ranked = data.models.filter((m) => m.effort !== "max" && Number.isFinite(m.aa_score))
    .sort((a, b) => b.aa_score - a.aa_score || a.name.localeCompare(b.name));
  if (!ranked.length) throw new Error("No scored models in the snapshot.");
  const releases = new Map(data.tracked_releases.map((r) => [r.aa_slug, r]));
  const comparisonPlans = data.plans.filter((plan) => Math.round(plan.price_usd) === 200);
  const estimates = [];
  for (const plan of comparisonPlans) {
    for (const model of ranked) {
      if (model.family !== plan.family || !(model.api_cost_usd > 0)) continue;
      const subsidy = plan.models[releases.get(model.group)?.mypriors_id];
      if (subsidy?.multiple > 0) {
        estimates.push({ plan, model, subsidy, cost: model.api_cost_usd / subsidy.multiple });
      }
    }
  }
  estimates.sort((a, b) => a.cost - b.cost);
  const peaks = new Map();
  for (const model of ranked) {
    if (!peaks.has(model.group)) peaks.set(model.group, model);
  }

  const leaders = [...peaks.values()];
  const lines = [
    "# Model intelligence and subscription value",
    "",
    `Snapshot **${data.snapshot_date}** · ${ranked.length} effort settings · ${leaders.length} model releases`,
    "",
    "## Intelligence ranking",
    "",
    "Each bar shows the highest Artificial Analysis (AA) Intelligence Index score for a release across low through xhigh effort.",
    "",
    barChart(leaders.map((m) => m.name), leaders.map((m) => Number(m.aa_score.toFixed(1))), "AA Intelligence Index"),
    "",
    "## Best subscription value by intelligence tier",
    "",
    "Each row shows the lowest estimated cost per AA benchmark task in that score band across the $200/month plans. Monthly capacity uses the plan’s listed fee.",
    "",
    "| AA score band | Settings | Lowest-cost setting | AA score | Subscription | Cost/task | Tasks/month |",
    "|---|---:|---|---:|---|---:|---:|",
  ];
  const tiers = [[60, Infinity, "60+"], [55, 60, "55–<60"], [50, 55, "50–<55"], [40, 50, "40–<50"], [-Infinity, 40, "Below 40"]];
  for (const [low, high, label] of tiers) {
    const band = ranked.filter((m) => m.aa_score >= low && m.aa_score < high);
    if (!band.length) continue;
    const best = estimates.find(({ model }) => model.aa_score >= low && model.aa_score < high);
    const qualifier = best?.subsidy.preliminary ? " (preliminary)" : best?.subsidy.assumed ? " (assumed)" : "";
    const cells = best
      ? `${best.model.name} | ${best.model.aa_score.toFixed(2)} | ${best.plan.name}${qualifier} | ${dollars(best.cost, 4)} | ${tasks(best.plan.price_usd, best.cost)}`
      : "— | — | — | — | —";
    lines.push(`| ${label} | ${band.length} | ${cells} |`);
  }

  const scoreFloor = 55;
  const plans = comparisonPlans.map((plan) => ({
    plan,
    best: estimates.find((entry) => entry.plan === plan && entry.model.aa_score >= scoreFloor),
  })).sort((a, b) => (a.best?.cost ?? Infinity) - (b.best?.cost ?? Infinity));
  const pricedPlans = plans.filter(({ best }) => best);
  lines.push(
    "",
    `## How many tasks can a $200 plan cover at AA ${scoreFloor}+?`,
    "",
    `For each plan, we took the least expensive setting scoring at least ${scoreFloor} with a recorded multiplier for that plan. The chart estimates how many whole benchmark tasks one monthly subscription covers if you use that setting exclusively.`,
    "",
    barChart(pricedPlans.map(({ plan }) => plan.name), pricedPlans.map(({ plan, best }) => Math.floor(plan.price_usd / best.cost)), "Estimated tasks per month"),
    "",
    "| Subscription | Monthly fee | Model and effort | Multiplier | Cost/task | Tasks/month |",
    "|---|---:|---|---:|---:|---:|",
  );
  for (const { plan, best } of plans) {
    const cells = best
      ? `${best.model.name} | ${best.subsidy.multiple}×${best.subsidy.preliminary ? " (preliminary)" : best.subsidy.assumed ? " (assumed)" : ""} | ${dollars(best.cost, 4)} | ${tasks(plan.price_usd, best.cost)}`
      : "No eligible estimate | — | — | —";
    lines.push(`| ${plan.name} | ${dollars(plan.price_usd)} | ${cells} |`);
  }
  lines.push(
    "",
    "Effective cost per task equals AA’s API cost per benchmark task divided by the model’s plan multiplier. Monthly capacity equals the fee divided by that unrounded cost. Actual usage depends on workload and quota windows. For observed cost per merged ArchFlow task, see [workflow metrics](../../METRICS.md).",
    "",
    "[Artificial Analysis](https://artificialanalysis.ai/) · [Subsidy estimates](https://mypriors.com/subsidies) · [Snapshot data](../../metrics/models.json) · [Interactive calculator](https://aroton.github.io/ArchflowV2/calculator/)",
    "",
    "Regenerate from the saved snapshot with `npm run model-economics`. Refresh the data and both views with `npm run model-economics:sync`.",
    "",
  );
  return lines.join("\n");
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const data = JSON.parse(readFileSync(opts.input, "utf8"));
  const markdown = renderReport(data);

  if (opts.stdout) {
    process.stdout.write(markdown);
    return;
  }

  mkdirSync(dirname(opts.out), { recursive: true });
  writeFileSync(opts.out, markdown, "utf8");
  console.log(`Wrote ${opts.out} (${markdown.split("\n").length} lines)`);

  if (existsSync(opts.calcHtml)) {
    const html = readFileSync(opts.calcHtml, "utf8");
    const calcPayload = {
      snapshot_date: data.snapshot_date,
      source_notes: data.source_notes,
      assumptions: data.assumptions,
      tracked_releases: data.tracked_releases,
      workload_baseline_5_runs_daily_aa_units: data.workload_baseline_5_runs_daily_aa_units,
      plans: data.plans,
      models: data.models,
    };
    const jsonBlock = JSON.stringify(calcPayload).replace(/<\/script/gi, "<\\/script");
    const tagRe = /(<script id="archflow-model-data" type="application\/json">)[\s\S]*?(<\/script>)/u;
    if (!tagRe.test(html)) {
      throw new Error(`Could not find #archflow-model-data script tag in ${opts.calcHtml}`);
    }
    const updated = html.replace(tagRe, `$1\n${jsonBlock}\n  $2`);
    writeFileSync(opts.calcHtml, updated, "utf8");
    console.log(`Updated embedded data in ${opts.calcHtml}`);
  }
}

main();
