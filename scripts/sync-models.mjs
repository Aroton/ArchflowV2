#!/usr/bin/env node
/**
 * Sync live Artificial Analysis model benchmarks/costs and mypriors.com/subsidies
 * multipliers directly into `metrics/models.json`, then regenerate
 * `docs/research/model-economics.md`.
 *
 * Zero API keys required — parses the public Next.js SSR/RSC payloads directly.
 *
 * Usage:
 *   node scripts/sync-models.mjs
 *   node scripts/sync-models.mjs --no-render
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const MODELS_PATH = resolve(REPO_ROOT, "metrics/models.json");
const RENDER_SCRIPT = resolve(__dirname, "model-economics.mjs");

const EFFORT_ORDER = { low: 1, medium: 2, high: 3, xhigh: 4, max: 5 };

function extractRscPayload(html) {
  const chunks = [];
  const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    chunks.push(JSON.parse(`"${m[1]}"`));
  }
  return chunks.join("");
}

function extractBracketedJson(str, startIndex) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  const open = str[startIndex];
  const close = open === "[" ? "]" : "}";
  for (let i = startIndex; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) return str.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      "user-agent": "ArchFlow-ModelEconomics/1.0 (+https://github.com)",
      accept: "text/html,application/xhtml+xml",
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

async function fetchMypriors() {
  const html = await fetchText("https://mypriors.com/subsidies");
  const rsc = extractRscPayload(html);
  const key = '"sellers":[';
  const idx = rsc.indexOf(key);
  if (idx === -1) {
    throw new Error("Could not find sellers payload in https://mypriors.com/subsidies");
  }
  const jsonStr = extractBracketedJson(rsc, idx + key.length - 1);
  if (!jsonStr) {
    throw new Error("Could not parse bracketed sellers array from mypriors");
  }
  return JSON.parse(jsonStr);
}

async function fetchAaRelease(slug) {
  const url = `https://artificialanalysis.ai/models/${slug}`;
  const html = await fetchText(url);
  const rsc = extractRscPayload(html);
  const key = '"initialModels":[';
  const idx = rsc.indexOf(key);
  if (idx === -1) {
    throw new Error(`Could not find initialModels payload in ${url}`);
  }
  const jsonStr = extractBracketedJson(rsc, idx + key.length - 1);
  if (!jsonStr) {
    throw new Error(`Could not parse initialModels array in ${url}`);
  }
  const all = JSON.parse(jsonStr);
  // Keep only models belonging to this release slug
  return all.filter(
    (m) =>
      m.slug === slug ||
      (typeof m.slug === "string" && m.slug.startsWith(`${slug}-`)) ||
      m.release?.slug === slug
  );
}

function normalizeEffort(m) {
  const raw = (m.effort?.slug || m.suffix || "").toLowerCase();
  if (raw.includes("xhigh")) return "xhigh";
  if (raw.includes("max")) return "max";
  if (raw.includes("high")) return "high";
  if (raw.includes("medium")) return "medium";
  if (raw.includes("low")) return "low";
  if (raw.includes("non-reasoning")) return "non-reasoning";
  return raw || "default";
}

function round(n, digits = 4) {
  if (n == null || Number.isNaN(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

async function main() {
  const noRender = process.argv.includes("--no-render");
  const existing = JSON.parse(readFileSync(MODELS_PATH, "utf8"));
  const tracked = existing.tracked_releases;
  if (!Array.isArray(tracked) || tracked.length === 0) {
    throw new Error("metrics/models.json must contain a non-empty tracked_releases array");
  }
  const refPlans = existing.sync_config?.reference_plans ?? {
    anthropic: "Claude Ultra",
    openai: "ChatGPT Pro 500",
    google: "Google AI Ultra 20x",
  };
  const trackedPlans = existing.sync_config?.tracked_plans ?? [
    ["anthropic", "Claude Ultra"],
    ["anthropic", "Claude Max 5x"],
    ["anthropic", "Claude Pro"],
    ["openai", "ChatGPT Pro 500"],
    ["openai", "ChatGPT Pro 20x"],
    ["openai", "ChatGPT Pro 10x"],
    ["openai", "ChatGPT Plus"],
    ["google", "Google AI Ultra 20x"],
    ["google", "Google AI Ultra 5x"],
    ["google", "Google AI Pro"],
  ];

  console.log("Fetching https://mypriors.com/subsidies ...");
  const sellers = await fetchMypriors();
  const sellerById = new Map(sellers.map((s) => [s.id, s]));

  // Build multiplier lookup for each family's reference plan + conservative baseline
  const multLookup = new Map(); // key: `${family}:${mypriors_id}` -> { multiple, conservative, preliminary, assumed, plan }
  const planSummaries = [];

  for (const [fam, planName] of trackedPlans) {
    const seller = sellerById.get(fam);
    const plan = seller?.plans?.find((p) => p.plan === planName);
    if (!plan) continue;
    const validMults = plan.models
      .map((m) => m.multiple)
      .filter((x) => typeof x === "number" && x > 0);
    const medianMult =
      validMults.length > 0
        ? validMults.sort((a, b) => a - b)[Math.floor(validMults.length / 2)]
        : 0;
    const modelNotes = plan.models
      .filter((m) => typeof m.multiple === "number")
      .slice(0, 5)
      .map((m) => `${m.name} ${m.multiple.toFixed(1)}×${m.preliminary ? " (prelim)" : m.assumed ? " (assumed)" : ""}`)
      .join(", ");
    planSummaries.push({
      id: `${fam}-${planName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      family: fam,
      name: planName,
      price_usd: plan.feeUsd,
      default_mult: round(medianMult, 2),
      models: Object.fromEntries(
        plan.models
          .filter((m) => typeof m.multiple === "number")
          .map((m) => [
            m.id,
            {
              name: m.name,
              multiple: round(m.multiple, 2),
              preliminary: m.preliminary?.label ?? null,
              assumed: Boolean(m.assumed),
            },
          ])
      ),
      notes: modelNotes,
    });
  }

  for (const [fam, planName] of Object.entries(refPlans)) {
    const seller = sellerById.get(fam);
    const plan = seller?.plans?.find((p) => p.plan === planName);
    if (!plan) {
      throw new Error(`Reference plan "${planName}" not found for seller "${fam}" on mypriors`);
    }
    // Conservative fallback for preliminary models: lowest non-preliminary measured multiple in same plan (or median)
    const nonPrelim = plan.models
      .filter((m) => typeof m.multiple === "number" && !m.preliminary && !m.assumed)
      .map((m) => m.multiple);
    const conservativeFloor =
      nonPrelim.length > 0 ? Math.min(...nonPrelim) : Math.min(...plan.models.map((m) => m.multiple || Infinity));

    for (const m of plan.models) {
      if (typeof m.multiple !== "number") continue;
      const cons = m.preliminary ? Math.min(m.multiple, conservativeFloor) : m.multiple;
      multLookup.set(`${fam}:${m.id}`, {
        multiple: round(m.multiple, 2),
        conservative: round(cons, 2),
        preliminary: m.preliminary?.label ?? null,
        assumed: Boolean(m.assumed),
        plan: planName,
      });
    }
  }

  console.log(`Fetching ${tracked.length} model releases from Artificial Analysis in parallel ...`);
  const results = await Promise.all(
    tracked.map(async (entry) => {
      const variants = await fetchAaRelease(entry.aa_slug);
      return { entry, variants };
    })
  );

  const syncedModels = [];
  const today = new Date().toISOString().slice(0, 10);

  for (const { entry, variants } of results) {
    const subInfo = multLookup.get(`${entry.family}:${entry.mypriors_id}`);
    if (!subInfo) {
      console.warn(`Warning: no mypriors multiplier for ${entry.family}:${entry.mypriors_id}`);
    }
    const seenEfforts = new Set();
    for (const v of variants) {
      const effort = normalizeEffort(v);
      if (!(effort in EFFORT_ORDER)) continue; // skip non-reasoning variants by default
      if (seenEfforts.has(effort)) continue;
      seenEfforts.add(effort);

      const costTotal =
        typeof v.intelligenceIndexCostPerTask === "number"
          ? v.intelligenceIndexCostPerTask
          : v.intelligenceIndexCostPerTask?.cost?.total;
      if (v.intelligenceIndex == null || costTotal == null) continue;

      const cleanId = `${entry.aa_slug}-${effort}`;
      const baseName = entry.display_name || v.release?.name || v.name.replace(/\s*\([^)]*\)\s*$/, "");
      syncedModels.push({
        id: cleanId,
        aa_slug: v.slug,
        name: `${baseName} (${effort})`,
        family: entry.family,
        group: entry.aa_slug,
        effort,
        aa_score: round(v.intelligenceIndex, 2),
        aa_score_rounded: Math.round(v.intelligenceIndex),
        terminal_bench_41: v.terminalBench41 != null ? round(v.terminalBench41 * 100, 1) : null,
        frontier_code_20: v.frontierCode20 != null ? round(v.frontierCode20 * 100, 1) : null,
        api_cost_usd: round(costTotal, 4),
        cost_breakdown: v.intelligenceIndexCostPerTask?.cost
          ? {
              cache_read: round(v.intelligenceIndexCostPerTask.cost.cacheRead, 4),
              cache_write: round(v.intelligenceIndexCostPerTask.cost.cacheWrite, 4),
              reasoning: round(v.intelligenceIndexCostPerTask.cost.reasoning, 4),
              answer: round(v.intelligenceIndexCostPerTask.cost.answer, 4),
            }
          : null,
        time_per_task_min:
          v.intelligenceIndexTimePerTask != null ? round(v.intelligenceIndexTimePerTask / 60, 2) : null,
        price_1m_in: v.price1mInputTokens ?? null,
        price_1m_out: v.price1mOutputTokens ?? null,
        cache_hit_price: v.cacheHitPrice ?? null,
        sub_mult: subInfo?.multiple ?? null,
        sub_mult_conservative: subInfo?.conservative ?? null,
        sub_plan: subInfo?.plan ?? null,
        sub_preliminary: subInfo?.preliminary ?? null,
        sub_assumed: subInfo?.assumed ?? false,
        source: `aa+mypriors-${today}`,
      });
    }
  }

  // Sort deterministically by family, group, effort order
  syncedModels.sort((a, b) => {
    if (a.family !== b.family) return a.family.localeCompare(b.family);
    if (a.group !== b.group) return a.group.localeCompare(b.group);
    return (EFFORT_ORDER[a.effort] ?? 99) - (EFFORT_ORDER[b.effort] ?? 99);
  });

  existing.snapshot_date = today;
  existing.source_notes = `Live-synced on ${today} from Artificial Analysis (/models/<slug>) and https://mypriors.com/subsidies. Reference plans: Anthropic=${refPlans.anthropic}, OpenAI=${refPlans.openai}, Google=${refPlans.google}. Conservative column replaces preliminary multipliers with the same plan's lowest confirmed non-preliminary multiple.`;
  existing.models = syncedModels;
  existing.plans = planSummaries;
  delete existing.watchlist;

  writeFileSync(MODELS_PATH, `${JSON.stringify(existing, null, 2)}\n`, "utf8");
  console.log(`Synced ${syncedModels.length} model variants across ${tracked.length} releases into ${MODELS_PATH}`);

  if (!noRender) {
    execFileSync(process.execPath, [RENDER_SCRIPT], { stdio: "inherit" });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
