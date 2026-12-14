# ArchFlow Model Economics & Multi-Provider Routing (`COST.md`)

**Snapshot date:** `2026-11-30` · **Applies to:** T3 Code multi-provider orchestration (`$archflow-plan-t3`) & `/archflow-run` cost modeling · **Goal:** [PURPOSE.md](PURPOSE.md) — *the best automated code for the least compute*.

This document records the benchmark data, empirical transcript audit, subscription math, and final model routing we settled on when moving from Anthropic-only runs to mix-and-match T3 Code orchestration. It is written for two readers:

1. **Humans** auditing why each role uses a specific model and subscription tier.
2. **LLMs** recalculating routing and subscription ratios in the future when new models, prices, or rate limits ship (see [Section 6: LLM Recalculation Playbook](#6-llm-recalculation-playbook)).

---

## 1. Model Benchmark & Cost Baseline (`2026-11-30`)

Benchmark source: **Artificial Analysis** (Intelligence Index & weighted Cost per Intelligence Index Task, all models evaluated at `high` effort).

| Model | Provider | Intelligence Index | Cost / Task (USD) | Intel / Dollar | Tier Role |
|---|---|---:|---:|---:|---|
| **Claude Fable 5.2 (high)** | Anthropic | **62** | $9.08 | 6.8 | Frontier architecture & silent-failure review |
| **GPT-6.2 Astra (high)** | OpenAI | **60** | $2.07 | 29.0 | Frontier workhorse (gates, detailing, hatches, `full` 2nd review) |
| **Gemini 4 Neon (high)** | Google | **60** | $3.74 | 16.0 | Frontier Google (high-context audits if Google sub upgraded) |
| **GPT-6.2 Sol (high)** | OpenAI | **55** | **$0.56** | **98.2** | Primary workhorse (coding, orchestration, major verifies) |
| **Claude Opus 5.5 (high)** | Anthropic | **52** | $3.46 | 15.0 | Independent cross-family reviewer & orchestrator fallback |
| **Gemini 4 Hydrogen (high)** | Google | **51** | $1.87 | 27.3 | 3rd-family constitution adjudicator |
| **GPT-6.1 Terra (high)** | OpenAI | **43** | **$0.26** | **165.4** | High-volume mechanical checks (test review, minor fix-verify) |
| **Claude Sonnet 5.5 (high)** | Anthropic | **41** | $1.64 | 25.0 | Anthropic-only coding default (dominated once GPT is available) |

### Intelligence Index vs. Cost per Task

```mermaid
xychart-beta
    title "Intelligence Index by Model (high effort)"
    x-axis ["Fable 5.2", "Astra 6.2", "Neon 4", "Sol 6.2", "Opus 5.5", "Hydrogen 4", "Terra 6.1", "Sonnet 5.5"]
    y-axis "Intelligence Index" 0 --> 70
    bar [62, 60, 60, 55, 52, 51, 43, 41]
```

```mermaid
xychart-beta
    title "Cost per Intelligence Index Task (USD, lower is better)"
    x-axis ["Terra 6.1", "Sol 6.2", "Sonnet 5.5", "Hydrogen 4", "Astra 6.2", "Opus 5.5", "Neon 4", "Fable 5.2"]
    y-axis "USD / task" 0 --> 10
    bar [0.26, 0.56, 1.64, 1.87, 2.07, 3.46, 3.74, 9.08]
```

### Token List Rates (from `scripts/measure-run.mjs`)

Used when parsing session JSONL transcripts into API-equivalent dollars (USD per 1M tokens):

| Model ID | Input | Cache Read | Cache Write (5m / 1h) | Output | Long-Context Cliff |
|---|---:|---:|---:|---:|---|
| `claude-haiku-5-5` | $0.10 | $0.01 | $0.125 / $0.20 | $0.50 | `5.0×` above **100k** |
| `claude-sonnet-5-5` | $2.00 | $0.10 | $2.50 / $4.00 | $10.00 | — |
| `claude-opus-5-5` | $4.00 | $0.20 | $5.00 / $8.00 | $20.00 | — |
| `claude-fable-5-2` | $8.00 | $0.40 | $10.00 / $16.00 | $40.00 | — |
| `gpt-6.2-sol` | $2.00 | $0.10 | $2.50 / $5.00 | $10.00 | `2.0×` above **272k** |
| `gpt-6.3-astra` | $8.00 | $0.40 | $10.00 / $16.00 | $40.00 | — |
| `gpt-6.2-astra` | $10.00 | $1.00 | $12.50 / $20.00 | $40.00 | — |

### Why Anthropic-Only Pays a "Middle-Tier Tax"

- **GPT-6.2 Sol (55 @ $0.56)** is **3 points smarter than Opus 5.5 (52 @ $3.46)** at **6.2× lower cost**, and **14 points smarter than Sonnet 5.5 (41 @ $1.64)** at **2.9× lower cost**.
- **GPT-6.2 Astra (60 @ $2.07)** is nearly tied with **Fable 5.2 (62 @ $9.08)** at **4.4× lower cost**, and cheaper than Opus while being 8 points smarter.
- **GPT-6.1 Terra (43 @ $0.26)** beats **Sonnet 5.5 (41 @ $1.64)** at **6.3× lower cost**.

---

## 2. Empirical Baseline: 24-Hour Claude-Only Audit (`2026-11-29..30`)

Before redesigning routing, we audited all `~/.claude/projects/` transcripts over a 24-hour window covering **5 concurrent `/archflow-run` projects** (`agent-sdk`, `3d-model-tool`, `engine-improvements`, `ui-extraction`, `ai-animation-filter`):

- **Volume:** 22 top-level sessions, 674 sub-agents, **4.92B tokens** (~97% cached input), **$1,674.18 API-equivalent** (usage tracker: $1,623.99 / 4.90B tokens).
- **By model:** `claude-opus-5-5` **$1,055.04 (63.0%)** · `claude-sonnet-5-5` **$416.13 (24.9%)** · `claude-fable-5-2` **$203.50 (12.2%)** · `claude-haiku-5-5` **$0.02 (<0.1%)**.

### Where the $1,055/day Opus Spend Actually Went

```mermaid
xychart-beta
    title "24h Opus 5.5 Spend Breakdown by Role (USD, Total $1,055)"
    x-axis ["Orchestrator", "Task Review", "Impl Hatch", "Fix-Verify", "Fix Hatch", "Other"]
    y-axis "USD" 0 --> 350
    bar [317.28, 300.63, 161.38, 123.23, 79.83, 72.70]
```

| Role | Opus Spend | % of Opus | Spawns | Avg / Spawn | Key Finding |
|---|---:|---:|---:|---:|---|
| **Orchestrator sessions** | $317.28 | 30.1% | 20 | $15.86 | 64% cache reads; **44% ($139.70) spent above 300k ctx**; one runaway 801-turn / 663k-ctx session cost **$72.76** alone |
| **Task reviews** | $300.63 | 28.5% | 150 | $2.00 | Largest sub-agent bucket (combined with fix-verify = **40.2%** of Opus) |
| **Implementer escape hatches** | $161.38 | 15.3% | 22 | $7.34 | Only 14% of impl spawns (22/156), yet **36% of impl spend** (100–210 turn oversized tasks) |
| **Fix-verify** | $123.23 | 11.7% | 101 | $1.22 | 5× costlier per spawn than Sonnet fix-verify (53 spawns = $12.60 total, $0.24 avg) |
| **Fixer escape hatches** | $79.83 | 7.6% | 24 | $3.33 | Combined with impl hatches, **writing/fixing code ate 22.9% ($241) of Opus** |
| **Gates, planning, diagnostics** | $72.70 | 6.9% | 18 | $4.04 | Gate lenses ($21.30), milestone detail ($15.80), 2× diagnose ($15.55), revisions ($9.76), deferrals ($5.91), research ($4.38) |

**Other major leak spotted:** `Fable 5.2` spent **$112.80 (55% of all Fable spend)** on 13 milestone gate lenses auditing Fable's own plans — same family, huge quota drain.

---

## 3. Apples-to-Apples Subscription Economics (Late 2026)

> **Important caveat:** None of Anthropic, OpenAI, or Google publish exact numeric token/dollar caps; all use dynamic weekly compute pools. Monthly API-equivalent values below combine late-2026 community tracking with our own [PURPOSE.md](PURPOSE.md) empirical baseline ($813 Claude API spend = 55% of one weekly cap → ~$1,480/week at high cache hit rates).

### Per-$200/mo Subscription Comparison

| Metric (per **$200/mo** sub) | **Claude Ultra ($200)** *(formerly Max 20x)* | **GPT Pro / Codex ($200)** | **Google AI Ultra 20x ($200)** |
|---|---|---|---|
| **Limit structure** | Weekly cap (5h cap removed for verified); tighter sub-cap on Fable | Weekly cap (no 5h block); Sol/Astra metering tightened ~25–40% | 5h rolling quota **+** tight weekly cap |
| **Included API credits** | $200/mo | $200/mo | $100/mo |
| **Est. Monthly API-Equiv Value** | **~$4,000/mo** *(range $2.5k–$5.5k; cached runs up to ~$5.9k)* | **~$1,800/mo** *(range $1.2k–$2.5k)* | **~$600/mo** *(range $500–$800; ~$120–$150/wk)* |
| **Raw API-$ Generosity Ratio** | **1.00×** *(most generous in raw $)* | ~0.45× | ~0.15× *(tightest)* |
| **Workhorse Model (Intel 50+)** | `Opus 5.5` (52) @ $3.46 | `Sol 6.2` (55) @ $0.56 | `Hydrogen 4` (51) @ $1.87 |
| **Frontier Model (Intel 60+)** | `Fable 5.2` (62) @ $9.08 | `Astra 6.2` (60) @ $2.07 | `Neon 4` (60) @ $3.74 |
| **Est. Intel-50+ Tasks / $200 Sub** | **~1,150 tasks/mo** *(or ~2,440 on Sonnet 41)* | **~3,200 tasks/mo** | **~320 tasks/mo** |
| **Est. Intel-60+ Tasks / $200 Sub** | **~440 tasks/mo** *(less w/ Fable sub-cap)* | **~870 tasks/mo** | **~160 tasks/mo** |
| **Workhorse Output Ratio (Claude = 1.0)** | **1.0×** | **~2.8×** *(clear winner)* | **~0.28×** *(worst value)* |
| **Extra tasks from included API credits** | ~58 Opus or ~22 Fable | ~357 Sol or ~97 Astra | ~53 Hydrogen or ~27 Neon |

```mermaid
xychart-beta
    title "Estimated Effective Tasks per $200/mo Subscription"
    x-axis ["GPT Sol (55)", "Claude Opus (52)", "Google Hydrogen (51)", "GPT Astra (60)", "Claude Fable (62)", "Google Neon (60)"]
    y-axis "Tasks / month" 0 --> 3500
    bar [3200, 1150, 320, 870, 440, 160]
```

### Why We Chose **ChatGPT Pro 500 ($500) + 1× Claude Ultra ($200) + Gemini Pro ($20)**

1. **Claude wins raw API dollars (~2.2× GPT), but GPT wins completed Intel-50+ work by ~2.8× per dollar** because Sol ($0.56) is 6.2× cheaper per task than Opus ($3.46).
2. **Optimal $200-unit ratio is `1 Claude : 2 GPT : $20 Gemini`**, which scales directly into **ChatGPT Pro 500 ($500/mo)** + **1× Claude Ultra ($200/mo)** + **Gemini Pro ($20/mo)** = **$720/mo**:
   - **ChatGPT Pro 500 ($500/mo):** 25× Plus allowance (~$4,500+/mo API-equiv → **~8,000+ Sol tasks/mo** or ~2,170 Astra tasks/mo), **Ultrafast mode** on Sol/Astra, plus **$500/mo matching API credits** (~890 extra Sol tasks for overflow).
   - **Claude Ultra ($200/mo):** Drops from $1,674/day → ~$325/day (~80% cut), focusing strictly on Fable architecture plans, independent Opus cross-family reviews, and Haiku exploration.
   - **Gemini Pro ($20/mo):** **Do not upgrade to $100 or $200.** At ~0.28× Claude's work-per-dollar (~1/10th GPT's), Google Ultra is poor ROI for heavy automated loops right now. Keep $20/mo purely for low-volume 3rd-family constitution adjudication.

---

## 4. Settled Routing Architecture

> **Scope:** the tables below route sub-agents across providers, which only T3 Code (`$archflow-plan-t3`) can do. `/archflow-run` spawned Claude sub-agents only; its sole GPT path was the cross-model counter-review (the since-removed `archflow-local review` command), which had no fix-verify mode. In `/archflow-run`, fix-verifies therefore stayed in the Claude family and are routed by how the fix can be checked (see "Model routing" in `skills/archflow-run/PROTOCOL.md`): `sonnet` at `high` for every test- or reference-backed fix whatever its severity, and for minor fixes checked by reading; `opus` at `high` only for reworks, `opus`/`fable` fixes, and critical or major fixes with no independent test. Measured over 415 fix-verify rounds in three runs (2026-11), that moves roughly 81% of rounds to Sonnet, against 27% under the earlier severity-based rule.

### A. Target Steady-State Stack (`$500 GPT Pro 500` + `$200 Claude Ultra` + `$20 Gemini Pro`)

Single recommendation per role — **every task gets cross-family review**, and intelligence increases across almost every category:

| Category | Model | Effort | Intel | Sub Pool | Rationale |
|---|---|---|---:|---|---|
| **First plan & arch revisions** | **Claude Fable 5.2** | `high` | 62 | Claude ($200) | #1 intelligence for upfront architecture; bounded spend (~$55/day). |
| **Milestone detailing & plan revisions** | **GPT-6.2 Astra** | `high` | 60 | GPT ($500) | +8 intel over Opus, 40% cheaper, cross-family refinement of Fable's plan. |
| **Gate lenses (Fidelity & Architecture)** | **GPT-6.2 Astra** | `high` | 60 | GPT ($500) | True cross-family audit of Fable's plan; saves ~$113/day of Fable. |
| **Gate lenses (Dogfood & Runtime)** | **GPT-6.2 Sol** | `high` | 55 | GPT ($500) | +3 intel over Opus, 6× cheaper, Ultrafast iteration. |
| **Orchestrator** | **GPT-6.2 Sol** *(handoff ≤250k)* | `high` | 55 | GPT ($500) | +3 intel over Opus at 6× lower cost; ≤250k cap avoids Sol's 272k 2× cliff. |
| **Default Implementer & Fixer** | **GPT-6.2 Sol** | `high` | 55 | GPT ($500) | **+14 intel jump over Sonnet (41 → 55)** at 1/3 cost + Ultrafast; cuts fix rounds. |
| **Hard-to-write Escape Hatch** *(impl & critical fix)* | **GPT-6.2 Astra** | `high` | 60 | GPT ($500) | +8 intel over Opus; far fewer hatches needed once Sol (55) is default writer. |
| **Primary Task Review** *(every task)* | **Claude Opus 5.5** | `high` | 52 | Claude ($200) | **100% cross-family review** (Claude auditing GPT); easily fits 1× Claude $200. |
| **Second-Opinion Review** *(`full` tasks)* | **GPT-6.2 Astra** | `high` | 60 | GPT ($500) | Pairs an Intel-60 reviewer with Opus (52) on `full` tasks without taxing Claude. |
| **Hard-to-check Review Hatch** | **Claude Fable 5.2** | `high` | 62 | Claude ($200) | Silent-failure tasks (security, billing, data migrations), paired with Astra (60). |
| **Test Reviewer** | **GPT-6.1 Terra** | `high` | 43 | GPT ($500) | Ultra-cheap ($0.26/task) dedicated test verification. |
| **Fix-Verify (minor / test-backed)** | **GPT-6.1 Terra** | `high` | 43 | GPT ($500) | Smarter than Sonnet (41) at 1/6th the cost. |
| **Fix-Verify (major / critical / reading)** | **GPT-6.2 Sol** | `high` | 55 | GPT ($500) | Replaces $123/day of Opus fix-verifies with a stronger model at 6× lower cost. |
| **Constitution Adjudicator** *(plan & gates)* | **Gemini 4 Hydrogen** | `high` | 51 | Gemini ($20) | True 3rd-family policy judge at low volume; fits inside $20/mo. |
| **Explore / Code mapping** | **Claude Haiku 5.5** | `xhigh` | — | Claude ($200) | Essentially free; already optimal. |

#### Cross-Family Execution & Review Flow

```mermaid
flowchart LR
    Plan["First Plan: Claude Fable 5.2 (62)"] --> Gate["Plan & Milestone Gates: GPT-6.2 Astra (60) + Gemini 4 Hydrogen (51)"]
    Gate --> Orch["Orchestrator (≤250k ctx): GPT-6.2 Sol (55)"]
    Orch --> Impl["Implement & Fix: GPT-6.2 Sol (55) / Hatch: GPT-6.2 Astra (60)"]
    Impl --> Rev1["Primary Review (all tasks): Claude Opus 5.5 (52)"]
    Impl --> Rev2["2nd Opinion (full tasks): GPT-6.2 Astra (60) / Hatch: Claude Fable (62)"]
    Impl --> TestRev["Test Review: GPT-6.1 Terra (43)"]
    Rev1 --> Verify["Fix-Verify: Minor Terra (43) / Major Sol (55)"]
    Rev2 --> Verify
    Verify --> Merge["Squash Merge"]
```

#### Expected Daily Load vs. Subscription Headroom (at 5-Parallel-Run Pace)

| Subscription | Monthly Cost | Est. Daily API-Equiv Load | Est. Weekly Load (5 active days) | Status |
|---|---:|---:|---:|---|
| **GPT Pro 500** | $500 | ~$430/day | ~$2,150/wk *(cap ~$1,000–$1,200/wk per $200 equiv → ~$2,500+/wk + $500 API credits)* | Comfortable + Ultrafast headroom |
| **Claude Ultra (1×)** | $200 | ~$325/day *(down 80% from $1,674)* | ~$1,625/wk *(fits 1× cached cap + $200 API credits)* | Healthy (drop 2nd Claude sub) |
| **Gemini Pro (1×)** | $20 | <$5/day *(adjudicator only)* | <$25/wk | Healthy (no upgrade needed) |

> **Orchestrator Discipline Safety Valve:** Validate `GPT-6.2 Sol (high)` as orchestrator on one run first (checking STOP adherence, `PROGRESS.md` hygiene, and decision quality via `npm run metrics`). If you prefer Claude's orchestration discipline, swap only two rows: move **Orchestrator → `Claude Opus 5.5 (high)` (handoff ≤300k)** and move **`light`-task Primary Reviews → `GPT-6.2 Astra (high)`** (keeping `Opus 5.5` on `full`-task reviews).

---

### B. Transition Bridge Stack (Current Month: `2× $200 Claude` + `1× $200 GPT` + `$20 Gemini`)

Use this until the extra Claude subscription rolls off and GPT upgrades to Pro 500:

| Role Group | Bridge Assignment | Sub Pool |
|---|---|---|
| First plan & hard-to-check hatches | `Claude Fable 5.2 (high)` | Claude ($400) |
| Orchestrator (handoff ≤300k), `full`-task 2nd opinion, Astra-hatch review, dogfood/runtime gates | `Claude Opus 5.5 (high)` | Claude ($400) |
| Default Implementer & Fixer | `Claude Sonnet 5.5 (high)` | Claude ($400) |
| Explore | `Claude Haiku 5.5 (xhigh)` | Claude ($400) |
| Primary Task Review (all tasks) & major Fix-Verify | `GPT-6.2 Sol (high)` | GPT ($200) |
| Hard-to-write hatches, milestone detailing, Fidelity/Arch gate lenses | `GPT-6.2 Astra (high)` | GPT ($200) |
| Test Reviewer & minor Fix-Verify | `GPT-6.1 Terra (high)` | GPT ($200) |
| Constitution Adjudicator (plan & gates) | `Gemini 4 Hydrogen (high)` | Gemini ($20) |

---

## 5. Design Invariants (Keep Across Any Future Recalculation)

These rules govern every routing table regardless of which models lead next quarter:

1. **Cross-family review on 100% of tasks:** Primary reviewer must come from a different model family than the task implementer.
2. **Reviewer strength floor:** Reviewer intelligence should be ≥ writer intelligence (or within ~3 points when paired with a frontier 2nd reviewer on `full` tasks). Never review a 55-intel writer with a 41-intel reviewer alone.
3. **First plan gets the strongest architecture model:** Front-load the highest intelligence on the one bounded spawn whose mistakes multiply across every downstream task.
4. **Enforce context handoff caps:** Hand off orchestrators at **≤250k** on `Sol` (to avoid the 272k `2×` long-context multiplier) and **≤300k** on `Opus` (where 44% of orchestrator spend previously accrued in cache-read bloat).
5. **Split oversized tasks before escalating:** A 150-turn task on a frontier implementer is a task-decomposition bug, not a model-strength gap.
6. **Verify behavioral fit empirically:** Artificial Analysis measures reasoning/coding intelligence, not long-horizon workflow compliance. Always test any orchestrator or primary-reviewer change on one run using `npm run metrics -- --run <dir> --since <date> --compare <before> <after>`.

---

## 6. LLM Recalculation Playbook

When new models, API prices, or subscription tiers release, a future LLM can recalculate the optimal subscription ratio and routing table using the exact data block and formulas below.

### Structured Input Snapshot (`2026-11-30`)

```json
{
  "snapshot_date": "2026-11-30",
  "models": {
    "claude-fable-5-2":   { "provider": "anthropic", "intel": 62, "cost_per_task_usd": 9.08, "cliff_tokens": null,   "cliff_mult": 1.0 },
    "gpt-6.2-astra":      { "provider": "openai",    "intel": 60, "cost_per_task_usd": 2.07, "cliff_tokens": null,   "cliff_mult": 1.0 },
    "gemini-4-neon":      { "provider": "google",    "intel": 60, "cost_per_task_usd": 3.74, "cliff_tokens": null,   "cliff_mult": 1.0 },
    "gpt-6.2-sol":        { "provider": "openai",    "intel": 55, "cost_per_task_usd": 0.56, "cliff_tokens": 272000, "cliff_mult": 2.0 },
    "claude-opus-5-5":    { "provider": "anthropic", "intel": 52, "cost_per_task_usd": 3.46, "cliff_tokens": null,   "cliff_mult": 1.0 },
    "gemini-4-hydrogen":  { "provider": "google",    "intel": 51, "cost_per_task_usd": 1.87, "cliff_tokens": null,   "cliff_mult": 1.0 },
    "gpt-6.1-terra":      { "provider": "openai",    "intel": 43, "cost_per_task_usd": 0.26, "cliff_tokens": null,   "cliff_mult": 1.0 },
    "claude-sonnet-5-5":  { "provider": "anthropic", "intel": 41, "cost_per_task_usd": 1.64, "cliff_tokens": null,   "cliff_mult": 1.0 }
  },
  "subscriptions": {
    "claude_ultra_200":   { "provider": "anthropic", "price_usd": 200, "est_monthly_api_equiv_usd": 4000, "api_credits_usd": 200 },
    "gpt_pro_200":        { "provider": "openai",    "price_usd": 200, "est_monthly_api_equiv_usd": 1800, "api_credits_usd": 200 },
    "gpt_pro_500":        { "provider": "openai",    "price_usd": 500, "est_monthly_api_equiv_usd": 4500, "api_credits_usd": 500 },
    "google_ultra_200":   { "provider": "google",    "price_usd": 200, "est_monthly_api_equiv_usd": 600,  "api_credits_usd": 100 },
    "google_pro_20":      { "provider": "google",    "price_usd": 20,  "est_monthly_api_equiv_usd": 60,   "api_credits_usd": 0 }
  },
  "baseline_daily_workload_5_runs": {
    "orchestrator_sessions": 20,
    "implement_spawns": 156,
    "fix_spawns": 165,
    "task_review_spawns": 155,
    "fix_verify_spawns": 154,
    "gate_lens_spawns": 18,
    "planning_spawns": 16,
    "baseline_claude_only_usd_per_day": 1674.18
  }
}
```

### Formulas

```text
1. effective_tasks_per_sub(sub, model)
     = sub.est_monthly_api_equiv_usd / model.cost_per_task_usd

2. effective_tasks_per_dollar(sub, model)
     = effective_tasks_per_sub(sub, model) / sub.price_usd

3. relative_cost_scale(new_model, baseline_model)
     = new_model.cost_per_task_usd / baseline_model.cost_per_task_usd

4. est_role_daily_usd(role, new_model)
     = baseline_role_daily_usd * relative_cost_scale(new_model, baseline_model)

5. weekly_sub_utilization(provider)
     = (sum(est_role_daily_usd for roles on provider) * active_days_per_week)
       / (sum(sub.est_monthly_api_equiv_usd for subs on provider) / 4.33)
```

### Step-by-Step Recalculation Procedure

1. **Refresh `models`:** Pull updated Intelligence Index and Cost per Intelligence Index Task (at `high` effort) from Artificial Analysis, plus any new long-context pricing cliffs.
2. **Refresh `subscriptions`:** Update `est_monthly_api_equiv_usd` from actual local transcript measurements (`npm run metrics` / weekly cap % hit) rather than marketing claims.
3. **Rank workhorse (`intel >= 50`) and frontier (`intel >= 60`) winners** by `effective_tasks_per_dollar`.
4. **Assign roles under Section 5 invariants:**
   - Put the highest `effective_tasks_per_dollar` workhorse on **Default Implementer, Fixer, Orchestrator, and Major Fix-Verify**.
   - Put the strongest **opposite-family** model (≥50 intel, within sub budget) on **Primary Task Review**.
   - Put the #1 architecture model on **First Plan**, and the best **opposite-family** frontier model (≥60 intel) on **Gate Lenses, Milestone Detailing, Hard Hatches, and `full`-task 2nd Opinion**.
   - Put the cheapest ≥42-intel model on **Test Review** and **Minor Fix-Verify**.
   - Put the 3rd family on **Constitution Adjudicator** (low volume, keeps a $20 sub sufficient).
5. **Check `weekly_sub_utilization(provider)`:** Target `<= 0.80` per provider on active sprint weeks (keeping included API credits as burst buffer). Rebalance subscriptions if any provider exceeds `0.85` while another sits below `0.40`.
6. **Verify in production:** Run one real milestone and check `npm run metrics -- --compare` against `METRICS.md` to confirm `Cost / task` dropped without hurting `Serious defects caught`, `Gate escapes`, or `Signal %`.
