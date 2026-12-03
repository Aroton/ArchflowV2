import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../../docs/calculator/index.html", import.meta.url), "utf8");
const routing = html.match(/<script id="subscription-routing">([\s\S]*?)<\/script>/u)![1];
const models = ["google", "openai", "anthropic"].map((family, i) => ({
  id: family, name: family, group: family, family, aa_score: 60, effort: "high",
  api_cost_usd: 0.9 + i / 10, sub_mult: 10, sub_mult_conservative: 10,
}));
const fixture = JSON.stringify({
  models, plans: models.map(({ family }) => ({
    id: family, family, price_usd: 10, default_mult: 10, models: { [family]: { multiple: 10 } },
  })),
  assumptions: { fix_and_hatch_scale_from_sonnet41_to_intel55: 1, full_review_share: 1 },
  workload_baseline_5_runs_daily_aa_units: {
    impl_default: 10, review_std: 5, orchestrator: 0, impl_hatch: 0, fix_default: 0,
    fix_hatch: 0, review_hatch: 0, fix_verify_std: 0, fix_verify_hard: 0,
    planning_first: 0, planning_later: 0, gates_arch: 0, gates_runtime: 0,
  },
});

function fit(plans: Record<string, number>, suggestPlans = false, days = 20) {
  return runInNewContext(`${routing}
    Object.assign(state, settings);
    const result = fitSubscriptions(getActiveModels());
    ({
      writer: result.roles.implDefault.model.family,
      reviewer: result.roles.revFull.model.family,
      plans: result.solved.planCounts,
      peak: Math.max(...Object.values(result.bundle).map(p => p.utilization)),
    });
  `, {
    structuredClone,
    settings: { plans, suggestPlans, days },
    document: { getElementById: () => ({ textContent: fixture }) },
  });
}

describe("subscription capacity routing", () => {
  it("moves high-volume writing to the larger pool and keeps the reviewer independent", () => {
    const equal = fit({ anthropic: 1, google: 1, openai: 1 });
    const larger = fit({ anthropic: 3, google: 1, openai: 1 });
    expect(equal.writer).toBe("google");
    expect(larger.writer).toBe("anthropic");
    expect(larger.reviewer).toBe("google");
    expect(larger.peak).toBeCloseTo(0.9);
  });

  it("routes all work to the sole owned provider and reports excess demand", () => {
    const result = fit({ anthropic: 3 });
    expect(result.writer).toBe("anthropic");
    expect(result.reviewer).toBe("anthropic");
    expect(result.plans).toEqual({ anthropic: 3 });
    expect(result.peak).toBeCloseTo(1.1);
  });

  it("keeps the monthly bill when two owned families already cover the workload", () => {
    const plans = { anthropic: 3, openai: 1 };
    const result = fit(plans, true, 10);
    expect(result.plans).toEqual(plans);
    expect(result.writer).not.toBe(result.reviewer);
    expect(result.peak).toBeLessThanOrEqual(0.85);
  });
});

it("applies edited role targets before capacity and selects the closest score when a target is unreachable", () => {
  const data = JSON.parse(fixture);
  const variants = [
    ["phase", 54.91, "medium", 0.4, 8],
    ["architecture", 59.82, "high", 0.8, 15],
    ["above", 61.55, "xhigh", 1.3, 24],
    ["unused", 70, "max", 0.01, 1],
    ["cheap", 41, "high", 0.11, 7],
    ["fast", 42, "high", 0.12, 2],
  ];
  data.models = variants.map(([id, aa_score, effort, api_cost_usd, time_per_task_min]) => ({
    ...models[0], id, aa_score, effort, api_cost_usd, time_per_task_min,
  }));
  const result = runInNewContext(`${routing}
    state.plans = { google: 1 };
    const active = getActiveModels();
    const base = fitSubscriptions(active).roles;
    state.targets.architecture = 99;
    state.targets.writer = 54;
    const edited = fitSubscriptions(active).roles;
    [base.planFirst.model.id, base.planDetail.model.id, base.verifyCheap.model.id,
     base.implDefault.model.id, base.revFull.model.id, edited.implDefault.model.id,
     edited.planFirst.model.id, edited.planFirst.target];
  `, {
    structuredClone,
    document: { getElementById: () => ({ textContent: JSON.stringify(data) }) },
  });
  expect(result).toEqual(["architecture", "phase", "fast", "architecture", "phase", "phase", "above", 99]);
});
