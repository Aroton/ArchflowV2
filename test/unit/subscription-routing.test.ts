import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../../docs/calculator/index.html", import.meta.url), "utf8");
const routing = html.match(/<script id="subscription-routing">([\s\S]*?)<\/script>/u)![1];
const snapshot = readFileSync(new URL("../../metrics/models.json", import.meta.url), "utf8");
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
    DATA = JSON.parse(customData);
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
    customData: fixture,
    document: { getElementById: () => ({ textContent: snapshot }) },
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
  data.models.push({ ...data.models[0], family: "openai", id: "reference", aa_score: 99 });
  const result = runInNewContext(`${routing}
    DATA = customData;
    state.plans = { google: 1 };
    const active = getActiveModels();
    const base = fitSubscriptions(active).roles;
    state.baselines.architecture = "reference";
    state.baselines.writer = "cheap";
    const edited = fitSubscriptions(active).roles;
    [base.planFirst.model.id, base.planDetail.model.id, base.verifyCheap.model.id,
     base.implDefault.model.id, base.revFull.model.id, edited.implDefault.model.id,
     edited.planFirst.model.id, edited.planFirst.target];
  `, {
    structuredClone,
    customData: data,
    document: { getElementById: () => ({ textContent: snapshot }) },
  });
  expect(result).toEqual(["architecture", "phase", "fast", "phase", "phase", "cheap", "above", 99]);
});

it("takes the writer and review minimums from the selected Opus efforts in the active snapshot", () => {
  const result = runInNewContext(`${routing}
    DATA = structuredClone(DATA);
    DATA.models.find(m => m.id === "claude-opus-5-5-high").aa_score = 52.1;
    state.plans = { "openai-chatgpt-pro-20x": 1 };
    const { roles } = fitSubscriptions(getActiveModels());
    [roles.implDefault.target, roles.revFull.target, roles.revHatch.target, roles.implDefault.model.family];
  `, { structuredClone, document: { getElementById: () => ({ textContent: snapshot }) } });
  const medium = JSON.parse(snapshot).models.find((m: { id: string }) => m.id === "claude-opus-5-5-medium");
  expect(result).toEqual([52.1, medium.aa_score, 52.1, "openai"]);
});

it("charges the runtime workload once to the orchestrator without a separate role", () => {
  const result = runInNewContext(`${routing}
    DATA = JSON.parse(customData);
    state.plans = { google: 1, anthropic: 1 };
    state.orchPolicy = "anthropic";
    const base = DATA.workload_baseline_5_runs_daily_aa_units;
    Object.keys(base).forEach(key => base[key] = 0);
    base.gates_runtime = 6.2;
    const { roles, workload } = fitSubscriptions(getActiveModels());
    [Object.hasOwn(roles, "gatesRuntime"), workload.dailyApi];
  `, {
    structuredClone, customData: fixture,
    document: { getElementById: () => ({ textContent: snapshot }) },
  });
  expect(result).toEqual([false, { anthropic: 6.2 * 1.1, google: 0, openai: 0 }]);
});

it("charges the second task review to its assigned family only when the second reviewer is available", () => {
  const result = runInNewContext(`${routing}
    DATA = JSON.parse(customData);
    DATA.workload_baseline_5_runs_daily_aa_units.impl_default = 0;
    DATA.workload_baseline_5_runs_daily_aa_units.review_hatch = 2;
    const targets = Object.fromEntries(Object.entries(roleBaselines(baselineCatalog())).map(([key, m]) => [key, m.aa_score]));
    function review(mode, plans) {
      state.reviewMode = mode;
      state.plans = plans;
      const roles = computeRoles(getActiveModels(), targets);
      return [roles.revFull.model.family, roles.inFamilyReview?.model.family,
        roles.inFamilyComplex?.model.family, computeWorkloadLoad(roles).dailyApi];
    }
    [review("counter-only", { google: 1, openai: 1 }), review("dual", { google: 1, openai: 1 }),
      review("dual", { google: 1 })];
  `, { structuredClone, customData: fixture, document: { getElementById: () => ({ textContent: snapshot }) } });
  const [single, dual, limited] = result;
  expect(single).toEqual(["openai", undefined, undefined, { anthropic: 0, google: 0, openai: 7 }]);
  expect(dual.slice(0, 3)).toEqual(["openai", "google", "google"]);
  expect(dual[3].google).toBeCloseTo(7 * 0.7 * 0.9);
  expect(dual[3].openai).toBe(7);
  expect(limited.slice(0, 3)).toEqual(["google", undefined, undefined]);
  expect(limited[3].google).toBeCloseTo(7 * 0.9);
});
