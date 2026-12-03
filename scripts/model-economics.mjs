#!/usr/bin/env node
/**
 * Generate a multi-provider model economics & routing analysis markdown report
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

const EFFORT_ORDER = { low: 1, medium: 2, high: 3, xhigh: 4, max: 5 };
const FAMILY_LABELS = { openai: "OpenAI", anthropic: "Anthropic", google: "Google" };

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

const fmtUsd = (n, digits = 2) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const fmtInt = (n) => Math.round(n).toLocaleString("en-US");
const formatFamily = (s) => FAMILY_LABELS[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

function effCost(model, conservative = false) {
  const mult = conservative ? model.sub_mult_conservative : model.sub_mult;
  if (!mult) return Infinity;
  return model.api_cost_usd / mult;
}

function codingComposite(m) {
  if (m.terminal_bench_41 != null && m.frontier_code_20 != null) {
    return (m.terminal_bench_41 + m.frontier_code_20) / 2;
  }
  return m.terminal_bench_41 ?? m.frontier_code_20 ?? null;
}

function computePareto(models, scoreFn, conservative = false) {
  const eligible = models.filter((m) => scoreFn(m) != null && Number.isFinite(effCost(m, conservative)));
  const sorted = [...eligible].sort((a, b) => {
    const diff = effCost(a, conservative) - effCost(b, conservative);
    if (Math.abs(diff) > 1e-9) return diff;
    return scoreFn(b) - scoreFn(a);
  });
  const frontierIds = new Set();
  let bestScore = -Infinity;
  for (const m of sorted) {
    const s = scoreFn(m);
    if (s > bestScore) {
      bestScore = s;
      frontierIds.add(m.id);
    }
  }
  return frontierIds;
}

function pickBestForFloor(
  models,
  minScore,
  { family = null, excludeFamily = null, conservative = false, maxEffCost = Infinity } = {}
) {
  const candidates = models.filter((m) => {
    if (m.aa_score < minScore) return false;
    if (family && m.family !== family) return false;
    if (excludeFamily && m.family === excludeFamily) return false;
    if (effCost(m, conservative) > maxEffCost) return false;
    return true;
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const diff = effCost(a, conservative) - effCost(b, conservative);
    if (Math.abs(diff) > 1e-9) return diff;
    return b.aa_score - a.aa_score;
  });
  return candidates[0];
}

function pickTopScore(
  models,
  { family = null, excludeFamily = null, minEffTolerance = 0.5, maxEffCost = 0.25, preferCoding = false } = {}
) {
  const candidates = models.filter((m) => {
    if (family && m.family !== family) return false;
    if (excludeFamily && m.family === excludeFamily) return false;
    return Number.isFinite(effCost(m)) && effCost(m) <= maxEffCost;
  });
  if (candidates.length === 0) return null;
  const scoreOf = (m) => (preferCoding ? (codingComposite(m) ?? m.aa_score) : m.aa_score);
  const maxS = Math.max(...candidates.map(scoreOf));
  // Among models within minEffTolerance points of top score, pick the cheapest
  const nearTop = candidates.filter((m) => scoreOf(m) >= maxS - minEffTolerance);
  nearTop.sort((a, b) => effCost(a) - effCost(b));
  return nearTop[0];
}

function simulateScenario(scenario, modelById, workload, assumptions, conservative = false) {
  const scale = scenario.apply_fix_hatch_scale
    ? assumptions.fix_and_hatch_scale_from_sonnet41_to_intel55
    : 1.0;
  const fullShare = assumptions.full_review_share;
  const lightShare = 1 - fullShare;

  const r = scenario.routing;
  const entries = [
    ["orchestrator", workload.orchestrator, r.orchestrator],
    ["impl_default", workload.impl_default, r.impl_default],
    ["impl_hatch", workload.impl_hatch * scale, r.impl_hatch],
    ["fix_default", workload.fix_default * scale, r.fix_default],
    ["fix_hatch", workload.fix_hatch * scale, r.fix_hatch],
    ["review_full", workload.review_std * fullShare, r.review_full],
    ["review_light", workload.review_std * lightShare, r.review_light],
    ["review_hatch", workload.review_hatch, r.review_hatch],
    ["fix_verify_std", workload.fix_verify_std * scale, r.fix_verify_std],
    ["fix_verify_hard", workload.fix_verify_hard * scale, r.fix_verify_hard],
    ["planning_first", workload.planning_first, r.planning_first],
    ["planning_later", workload.planning_later, r.planning_later],
    ["gates_arch", workload.gates_arch, r.gates_arch],
    ["gates_runtime", workload.gates_runtime, r.gates_runtime],
  ];

  const apiByFamily = { anthropic: 0, openai: 0, google: 0 };
  const subDayByFamily = { anthropic: 0, openai: 0, google: 0 };

  for (const [bucket, units, modelId] of entries) {
    const m = modelById.get(modelId);
    if (!m) {
      throw new Error(`Scenario "${scenario.id}" references unknown model "${modelId}" for bucket "${bucket}"`);
    }
    const dayApi = units * m.api_cost_usd;
    const mult = conservative ? m.sub_mult_conservative : m.sub_mult;
    apiByFamily[m.family] += dayApi;
    subDayByFamily[m.family] += dayApi / mult;
  }

  return {
    apiByFamily,
    subDayByFamily,
    totalDailyApi: Object.values(apiByFamily).reduce((a, b) => a + b, 0),
    totalMonthlySub20: Object.values(subDayByFamily).reduce((a, b) => a + b, 0) * assumptions.active_days_per_month,
    totalMonthlySubHeavy: Object.values(subDayByFamily).reduce((a, b) => a + b, 0) * assumptions.heavy_days_per_month,
  };
}

function renderReport(data) {
  const models = data.models.filter((m) => m.sub_mult != null && m.api_cost_usd != null);
  if (models.length === 0) {
    throw new Error("metrics/models.json has no synced models. Run `npm run model-economics:sync` first.");
  }
  const modelById = new Map(models.map((m) => [m.id, m]));
  const paretoIntel = computePareto(models, (m) => m.aa_score, false);
  const paretoIntelCons = computePareto(models, (m) => m.aa_score, true);
  const paretoCode = computePareto(models, codingComposite, false);
  const { assumptions, preferences } = data;

  const lines = [];
  lines.push("# ArchFlow Model Economics & Multi-Provider Routing Analysis");
  lines.push("");
  lines.push(
    `> **Auto-generated** from \`metrics/models.json\` by \`scripts/model-economics.mjs\` · **Snapshot:** \`${data.snapshot_date}\` · **Models analyzed:** ${models.length} variants across ${new Set(models.map((m) => m.group)).size} releases · **Goal:** [PURPOSE.md](../../PURPOSE.md) — *the best automated code for the least compute*.`
  );
  lines.push("");
  lines.push(`_${data.source_notes}_`);
  lines.push("");
  lines.push("Refresh live from Artificial Analysis + `mypriors.com/subsidies` (zero API keys needed):");
  lines.push("");
  lines.push("```bash");
  lines.push("npm run model-economics:sync    # fetch live AA + mypriors data & regenerate this file + calculator");
  lines.push("npm run model-economics         # regenerate this file + calculator from local metrics/models.json");
  lines.push("```");
  lines.push("");
  lines.push("Interactive browser / GitHub Pages calculator: [docs/calculator/index.html](../calculator/index.html)");
  lines.push("");

  // Section 1: Pareto Frontier Highlights (Overall AA Index + Coding Composite)
  lines.push("## 1. Pareto Frontiers (Intelligence & Coding per Subscription Dollar)");
  lines.push("");
  lines.push(
    "A model sits on the **Pareto frontier** when no cheaper model (by `API $/Task ÷ Subsidy Multiplier`) beats or ties its score. **Coding Composite** is `avg(Terminal-Bench 4.1, FrontierCode 2.0)`."
  );
  lines.push("");
  lines.push("### A. Overall AA Intelligence Index Pareto Frontier");
  lines.push("");
  lines.push(
    "| Model | Family | Effort | AA Index | TB 4.1 | FC 2.0 | API $/Task | Mult | **Eff Sub $/Task** | **Tasks / $100** | Min/Task | Cons. Eff $ |"
  );
  lines.push("|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");

  const paretoList = models
    .filter((m) => paretoIntel.has(m.id) || paretoIntelCons.has(m.id))
    .sort((a, b) => effCost(a) - effCost(b));
  for (const m of paretoList) {
    const e = effCost(m, false);
    const ec = effCost(m, true);
    const tag =
      paretoIntel.has(m.id) && paretoIntelCons.has(m.id)
        ? ""
        : paretoIntel.has(m.id)
          ? " *(48×)*"
          : " *(cons)*";
    lines.push(
      `| **${m.name}**${tag} | ${formatFamily(m.family)} | \`${m.effort}\` | **${m.aa_score.toFixed(1)}** | ${m.terminal_bench_41 != null ? `${m.terminal_bench_41.toFixed(1)}%` : "—"} | ${m.frontier_code_20 != null ? `${m.frontier_code_20.toFixed(1)}%` : "—"} | ${fmtUsd(m.api_cost_usd)} | ${m.sub_mult.toFixed(1)}× | **${fmtUsd(e, 4)}** | ${fmtInt(100 / e)} | ${m.time_per_task_min != null ? `${m.time_per_task_min.toFixed(1)}m` : "—"} | ${fmtUsd(ec, 4)} |`
    );
  }
  lines.push("");

  lines.push("### B. Coding Composite (`TB 4.1` + `FC 2.0`) Pareto Frontier");
  lines.push("");
  lines.push(
    "| Model | Family | Effort | **Code Avg** | TB 4.1 | FC 2.0 | AA Index | **Eff Sub $/Task** | **Tasks / $100** | Min/Task |"
  );
  lines.push("|---|---|---|---:|---:|---:|---:|---:|---:|---:|");
  const codeParetoList = models
    .filter((m) => paretoCode.has(m.id))
    .sort((a, b) => effCost(a) - effCost(b));
  for (const m of codeParetoList) {
    const e = effCost(m);
    const cc = codingComposite(m);
    lines.push(
      `| **${m.name}** | ${formatFamily(m.family)} | \`${m.effort}\` | **${cc.toFixed(1)}%** | ${m.terminal_bench_41?.toFixed(1) ?? "—"}% | ${m.frontier_code_20?.toFixed(1) ?? "—"}% | ${m.aa_score.toFixed(1)} | **${fmtUsd(e, 4)}** | ${fmtInt(100 / e)} | ${m.time_per_task_min != null ? `${m.time_per_task_min.toFixed(1)}m` : "—"} |`
    );
  }
  lines.push("");

  // Section 2: Intra-Model Effort Escalation Ladders (auto-grouped!)
  lines.push("## 2. Intra-Model Effort Escalation Ladders (`low → medium → high → xhigh → max`)");
  lines.push("");
  lines.push(
    "Automatically computed for every tracked release. **Marginal $/pt** = `Δ Eff Sub $ / Δ AA Index` — highlights where increasing thinking effort is cheap vs. a diminishing-returns cliff."
  );
  lines.push("");
  lines.push("| Model Release | Step | AA Index | Δ Intel | TB 4.1 Jump | Eff $ Jump | Multiple | **Marginal $/pt** | Latency Jump |");
  lines.push("|---|---|---|---:|---|---|---:|---:|---|");

  const groups = [...new Set(models.map((m) => m.group))];
  for (const g of groups) {
    const variants = models
      .filter((m) => m.group === g)
      .sort((a, b) => (EFFORT_ORDER[a.effort] ?? 99) - (EFFORT_ORDER[b.effort] ?? 99));
    for (let i = 1; i < variants.length; i++) {
      const a = variants[i - 1];
      const b = variants[i];
      const ea = effCost(a);
      const eb = effCost(b);
      const di = b.aa_score - a.aa_score;
      const perPt = di > 0.05 ? fmtUsd((eb - ea) / di, 4) : "flat/reg";
      const tbJump =
        a.terminal_bench_41 != null && b.terminal_bench_41 != null
          ? `${a.terminal_bench_41.toFixed(1)}% → ${b.terminal_bench_41.toFixed(1)}%`
          : "—";
      const latJump =
        a.time_per_task_min != null && b.time_per_task_min != null
          ? `${a.time_per_task_min.toFixed(1)}m → ${b.time_per_task_min.toFixed(1)}m`
          : "—";
      const baseName = a.name.replace(/\s*\([^)]*\)\s*$/, "");
      lines.push(
        `| ${baseName} | \`${a.effort}\` → \`${b.effort}\` | ${a.aa_score.toFixed(1)} → ${b.aa_score.toFixed(1)} | ${di >= 0 ? "+" : ""}${di.toFixed(1)} | ${tbJump} | ${fmtUsd(ea, 4)} → ${fmtUsd(eb, 4)} | ${(eb / ea).toFixed(2)}× | **${perPt}** | ${latJump} |`
      );
    }
  }
  lines.push("");

  // Section 3: Cross-Family Writer/Reviewer Pairing Comparison
  lines.push("## 3. Cross-Family Writer / Reviewer Pairing Comparison");
  lines.push("");
  const w = assumptions.task_weights;
  lines.push(
    `Apples-to-apples effective subscription cost per merged task assuming \`${w.impl}× impl + ${w.fix}× fix + ${w.review}× single cross-family review + ${w.verify}× fix-verify\`:`
  );
  lines.push("");
  lines.push("| Pairing | AA Index (W → R / V) | TB 4.1 (W → R) | **Eff $/Task (Primary)** | Cons. Eff $/Task | Cross-Family? |");
  lines.push("|---|---|---|---:|---:|---|");
  for (const combo of data.writer_reviewer_combos) {
    const mi = modelById.get(combo.impl);
    const mr = modelById.get(combo.review);
    const mv = modelById.get(combo.verify);
    if (!mi || !mr || !mv) continue;
    const costP =
      w.impl * effCost(mi) +
      w.fix * effCost(mi) +
      w.review * effCost(mr) +
      w.verify * effCost(mv);
    const costC =
      w.impl * effCost(mi, true) +
      w.fix * effCost(mi, true) +
      w.review * effCost(mr, true) +
      w.verify * effCost(mv, true);
    const cross = mi.family !== mr.family ? "Yes" : "NO";
    lines.push(
      `| ${combo.label} | ${mi.aa_score.toFixed(1)} → ${mr.aa_score.toFixed(1)} / ${mv.aa_score.toFixed(1)} | ${mi.terminal_bench_41?.toFixed(1) ?? "—"}% → ${mr.terminal_bench_41?.toFixed(1) ?? "—"}% | **${fmtUsd(costP, 4)}** | ${fmtUsd(costC, 4)} | ${cross} |`
    );
  }
  lines.push("");

  // Section 4: Auto-Derived Best-Case Routing Map
  const bestWriter55 = pickBestForFloor(models, 54.5);
  const bestWriterMid = pickBestForFloor(models, 57, { family: bestWriter55?.family });
  const bestWriterTop = pickTopScore(models, {
    family: bestWriter55?.family,
    minEffTolerance: 0.7,
    preferCoding: true,
  });
  const bestReviewer55 = pickBestForFloor(models, 54.5, { excludeFamily: bestWriter55?.family });
  const bestReviewer60 = pickBestForFloor(models, 59.5, { excludeFamily: bestWriter55?.family });
  const bestReviewerTop = pickTopScore(models, {
    excludeFamily: bestWriter55?.family,
    minEffTolerance: 0.7,
    preferCoding: true,
  });
  const bestPlannerTop =
    pickTopScore(models, { family: preferences.planning_preferred_family, minEffTolerance: 0.5 }) ||
    pickTopScore(models);
  const bestPlannerDetail =
    pickBestForFloor(models, 59.5, { family: bestPlannerTop?.family }) || bestPlannerTop;
  const bestPlanCounterReviewer = pickTopScore(models, {
    excludeFamily: bestPlannerTop?.family,
    minEffTolerance: 0.7,
    preferCoding: true,
  });
  const bestCheapVerifier = pickBestForFloor(models, 48);
  const bestHardVerifier = pickBestForFloor(models, 54.5, {
    excludeFamily: bestWriter55?.family,
  });
  const orchModel = modelById.get(preferences.orchestrator_model);
  const orchFallback = modelById.get(preferences.orchestrator_fallback);

  lines.push("## 4. Auto-Derived Best-Case Routing & Escalation Map");
  lines.push("");
  lines.push(
    `Derived from \`metrics/models.json\` honoring: Claude Code orchestrator (\`${preferences.orchestrator_model}\`), preferred planning family (\`${preferences.planning_preferred_family}\`), single cross-family counter-review (\`reviewer_family != writer_family\`, \`reviewer_intel >= writer_intel\`), and cheapest Pareto model per floor.`
  );
  lines.push("");
  lines.push("| Role | Default | Escalation Path | Eff $ (Default → Max) | Rationale |");
  lines.push("|---|---|---|---|---|");
  if (orchModel && orchFallback) {
    lines.push(
      `| **Orchestrator** | **${orchModel.name}** (${orchModel.aa_score.toFixed(1)}) | → ${orchFallback.name} (${orchFallback.aa_score.toFixed(1)}) if discipline slips | ${fmtUsd(effCost(orchModel), 4)} → ${fmtUsd(effCost(orchFallback), 4)} | Claude Code baseline; enforce ≤300k context handoff. |`
    );
  }
  lines.push(
    `| **Exploration** | **Claude Haiku 5.5 (xhigh)** | — | Near-free (47.2×) | Code mapping & repo lookup inside Claude Code. |`
  );
  if (bestPlannerTop) {
    lines.push(
      `| **First Plan & Arch Revisions** | **${bestPlannerTop.name}** (${bestPlannerTop.aa_score.toFixed(1)}) | — | ${fmtUsd(effCost(bestPlannerTop), 4)} | Top \`${bestPlannerTop.family}\` intelligence (${bestPlannerTop.aa_score.toFixed(1)}) matching preferred planning style. |`
    );
  }
  if (bestPlannerDetail && bestPlannerTop) {
    lines.push(
      `| **Milestone Detailing** | **${bestPlannerDetail.name}** (${bestPlannerDetail.aa_score.toFixed(1)}) | → ${bestPlannerTop.name} (${bestPlannerTop.aa_score.toFixed(1)}) on arch/invariant change | ${fmtUsd(effCost(bestPlannerDetail), 4)} → ${fmtUsd(effCost(bestPlannerTop), 4)} | Same planning family one effort rung down. |`
    );
  }
  if (bestPlanCounterReviewer && bestPlannerTop) {
    lines.push(
      `| **Plan Counter-Review & Arch Gates** | **${bestPlanCounterReviewer.name}** (${bestPlanCounterReviewer.aa_score.toFixed(1)}) | — | ${fmtUsd(effCost(bestPlanCounterReviewer), 4)} | Opposite-family frontier (${bestPlanCounterReviewer.aa_score.toFixed(1)}) auditing ${formatFamily(bestPlannerTop.family)}'s plans. |`
    );
  }
  if (bestWriter55 && bestWriterTop) {
    const midStr =
      bestWriterMid && bestWriterMid.id !== bestWriter55.id && bestWriterMid.id !== bestWriterTop.id
        ? `→ **${bestWriterMid.name}** (${bestWriterMid.aa_score.toFixed(1)}, ${fmtUsd(effCost(bestWriterMid), 4)}) `
        : "";
    lines.push(
      `| **Implement & Fix** | **${bestWriter55.name}** (${bestWriter55.aa_score.toFixed(1)}) | ${midStr}→ **${bestWriterTop.name}** (${bestWriterTop.aa_score.toFixed(1)}) | ${fmtUsd(effCost(bestWriter55), 4)} → ${fmtUsd(effCost(bestWriterTop), 4)} | Cheapest ≥55-intel Pareto coder; intra-model step available before jumping to frontier. |`
    );
  }
  if (bestReviewer55 && bestReviewer60 && bestReviewerTop) {
    lines.push(
      `| **Counter-Reviewer (\`light\` / \`full\` / hatch)** | **${bestReviewer60.name}** (${bestReviewer60.aa_score.toFixed(1)}) *(\`light\`: ${bestReviewer55.name})* | → **${bestReviewerTop.name}** (${bestReviewerTop.aa_score.toFixed(1)}) for silent-failure / hatch tasks | ${fmtUsd(effCost(bestReviewer55), 4)} → ${fmtUsd(effCost(bestReviewer60), 4)} → ${fmtUsd(effCost(bestReviewerTop), 4)} | Single cross-family review replacing in-workflow review; clean effort ladder. |`
    );
  }
  if (bestCheapVerifier) {
    lines.push(
      `| **Verifier (test/reference-backed)** | **${bestCheapVerifier.name}** (${bestCheapVerifier.aa_score.toFixed(1)}) | — | ${fmtUsd(effCost(bestCheapVerifier), 4)} | Failing→passing test is the independent oracle; cheapest ≥48-intel check. |`
    );
  }
  if (bestHardVerifier && bestReviewer60) {
    lines.push(
      `| **Verifier (reading-only / rework / derived logic)** | **${bestHardVerifier.name}** (${bestHardVerifier.aa_score.toFixed(1)}) | → **${bestReviewer60.name}** (${bestReviewer60.aa_score.toFixed(1)}) for critical/rework | ${fmtUsd(effCost(bestHardVerifier), 4)} → ${fmtUsd(effCost(bestReviewer60), 4)} | Matches **reviewer family** (opposite fixer) to avoid shared blind spots; replaces separate delta review. |`
    );
  }
  lines.push("");

  // Section 5: Subscription Load & Scenario Comparison
  lines.push("## 5. Subscription Capacity & Scenario Comparison (5 Concurrent Runs)");
  lines.push("");
  const d20 = assumptions.active_days_per_month;
  const d25 = assumptions.heavy_days_per_month;
  lines.push(
    `Scaled from the 24-hour empirical 5-concurrent-run Claude audit (\`$1,674/day\` baseline). Scenarios with \`apply_fix_hatch_scale: true\` assume a \`${Math.round((1 - assumptions.fix_and_hatch_scale_from_sonnet41_to_intel55) * 100)}%\` reduction in fix/hatch volume when upgrading default coding from Sonnet (41) to Intel ≥55. Monthly subscription need shown at **${d20} active days/mo** (and **${d25} heavy days/mo**).`
  );
  lines.push("");
  lines.push(
    `| Scenario | Daily API $ | Anthropic Sub (${d20}d / ${d25}d) | OpenAI Sub (${d20}d / ${d25}d) | Google Sub (${d20}d / ${d25}d) | **Total Sub @ ${d20}d** | Cons. Google @ ${d20}d |`
  );
  lines.push("|---|---:|---:|---:|---:|---:|---:|");

  for (const sc of data.scenarios) {
    const p = simulateScenario(sc, modelById, data.workload_baseline_5_runs_daily_aa_units, assumptions, false);
    const c = simulateScenario(sc, modelById, data.workload_baseline_5_runs_daily_aa_units, assumptions, true);
    const fmtPair = (fam) =>
      `${fmtUsd(p.subDayByFamily[fam] * d20, 0)} / ${fmtUsd(p.subDayByFamily[fam] * d25, 0)}`;
    lines.push(
      `| **${sc.name}** | ${fmtUsd(p.totalDailyApi, 0)}/d | ${fmtPair("anthropic")} | ${fmtPair("openai")} | ${fmtPair("google")} | **${fmtUsd(p.totalMonthlySub20, 0)}/mo** | ${fmtUsd(c.subDayByFamily.google * d20, 0)}/mo |`
    );
  }
  lines.push("");

  // Subscription plan efficiency reference (from mypriors live!)
  if (data.plans?.length) {
    lines.push("### Live Subscription Plan Multipliers (`mypriors.com/subsidies`)");
    lines.push("");
    lines.push("| Plan | Family | Price/mo | Median Mult | Est. Monthly API Equiv | Key Model Multipliers |");
    lines.push("|---|---|---:|---:|---:|---|");
    for (const plan of data.plans) {
      lines.push(
        `| **${plan.name}** | ${formatFamily(plan.family)} | ${fmtUsd(plan.price_usd)} | ${plan.default_mult}× | ${fmtUsd(plan.price_usd * plan.default_mult, 0)} | ${plan.notes} |`
      );
    }
    lines.push("");
  }

  // Section 6: Full Model Catalog (sorted by Eff Sub $/Task)
  lines.push("## 6. Complete Normalized Model Catalog");
  lines.push("");
  lines.push(
    "| Model | Family | Effort | AA Index | TB 4.1 | FC 2.0 | API $/Task | Mult | **Eff Sub $/Task** | Tasks/$100 | Min/Task | Frontier |"
  );
  lines.push("|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|");

  const byEffCost = [...models].sort((a, b) => effCost(a) - effCost(b));
  for (const m of byEffCost) {
    const e = effCost(m);
    const flags = [];
    if (paretoIntel.has(m.id)) flags.push("Intel");
    if (paretoCode.has(m.id)) flags.push("Code");
    const multLabel =
      m.sub_mult !== m.sub_mult_conservative
        ? `${m.sub_mult.toFixed(1)}× *(${m.sub_mult_conservative.toFixed(1)}×)*`
        : `${m.sub_mult.toFixed(1)}×`;
    lines.push(
      `| ${flags.length ? `**${m.name}**` : m.name} | ${formatFamily(m.family)} | \`${m.effort}\` | ${m.aa_score.toFixed(1)} | ${m.terminal_bench_41 != null ? `${m.terminal_bench_41.toFixed(1)}%` : "—"} | ${m.frontier_code_20 != null ? `${m.frontier_code_20.toFixed(1)}%` : "—"} | ${fmtUsd(m.api_cost_usd)} | ${multLabel} | **${fmtUsd(e, 4)}** | ${fmtInt(100 / e)} | ${m.time_per_task_min != null ? `${m.time_per_task_min.toFixed(1)}m` : "—"} | ${flags.length ? `**${flags.join(" + ")}**` : "—"} |`
    );
  }
  lines.push("");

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
