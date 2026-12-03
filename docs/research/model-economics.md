# ArchFlow Model Economics & Multi-Provider Routing Analysis

> **Auto-generated** from `metrics/models.json` by `scripts/model-economics.mjs` · **Snapshot:** `2026-12-03` · **Models analyzed:** 53 variants across 12 releases · **Goal:** [PURPOSE.md](../../PURPOSE.md) — *the best automated code for the least compute*.

_Live-synced on 2026-12-03 from Artificial Analysis (/models/<slug>) and https://mypriors.com/subsidies. Reference plans: Anthropic=Claude Ultra, OpenAI=ChatGPT Pro 500, Google=Google AI Ultra 20x. Conservative column replaces preliminary multipliers with the same plan's lowest confirmed non-preliminary multiple._

Refresh live from Artificial Analysis + `mypriors.com/subsidies` (zero API keys needed):

```bash
npm run model-economics:sync    # fetch live AA + mypriors data & regenerate this file + calculator
npm run model-economics         # regenerate this file + calculator from local metrics/models.json
```

Interactive browser / GitHub Pages calculator: [docs/calculator/index.html](../calculator/index.html)

## 1. Pareto Frontiers (Intelligence & Coding per Subscription Dollar)

A model sits on the **Pareto frontier** when no cheaper model (by `API $/Task ÷ Subsidy Multiplier`) beats or ties its score. **Coding Composite** is `avg(Terminal-Bench 4.1, FrontierCode 2.0)`.

### A. Overall AA Intelligence Index Pareto Frontier

| Model | Family | Effort | AA Index | TB 4.1 | FC 2.0 | API $/Task | Mult | **Eff Sub $/Task** | **Tasks / $100** | Min/Task | Cons. Eff $ |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **GPT-6 Luna (low)** | OpenAI | `low` | **9.7** | 0.0% | 2.2% | $0.01 | 13.5× | **$0.0004** | 265,294 | 0.5m | $0.0004 |
| **Claude Haiku 5.5 (low)** | Anthropic | `low` | **18.6** | 12.6% | 8.0% | $0.04 | 47.2× | **$0.0009** | 107,740 | 2.2m | $0.0009 |
| **Claude Haiku 5.5 (medium)** | Anthropic | `medium` | **24.6** | 15.2% | 16.1% | $0.09 | 47.2× | **$0.0019** | 51,405 | 4.1m | $0.0019 |
| **GPT-6.1 Terra (low)** | OpenAI | `low` | **29.4** | 15.2% | 24.5% | $0.07 | 21.2× | **$0.0034** | 29,762 | 1.4m | $0.0034 |
| **Claude Haiku 5.5 (high)** | Anthropic | `high` | **30.0** | 22.7% | 23.2% | $0.16 | 47.2× | **$0.0034** | 29,754 | 6.8m | $0.0034 |
| **Claude Haiku 5.5 (xhigh)** | Anthropic | `xhigh` | **34.6** | 28.8% | 29.9% | $0.25 | 47.2× | **$0.0053** | 18,998 | 9.9m | $0.0053 |
| **GPT-6.1 Terra (medium)** | OpenAI | `medium` | **38.1** | 31.8% | 34.5% | $0.17 | 21.2× | **$0.0080** | 12,571 | 3.2m | $0.0080 |
| **GPT-6.2 Sol (low)** | OpenAI | `low` | **40.5** | 37.9% | 31.4% | $0.18 | 19.4× | **$0.0095** | 10,577 | 1.8m | $0.0095 |
| **GPT-6.1 Terra (high)** | OpenAI | `high` | **42.5** | 42.9% | 37.5% | $0.26 | 21.2× | **$0.0122** | 8,184 | 5.1m | $0.0122 |
| **Gemini 4 Neon (low)** *(48×)* | Google | `low` | **44.1** | 32.8% | 26.9% | $0.88 | 48.0× | **$0.0184** | 5,447 | 3.8m | $0.0255 |
| **GPT-6.1 Terra (xhigh)** | OpenAI | `xhigh` | **45.3** | 46.5% | 36.9% | $0.40 | 21.2× | **$0.0189** | 5,296 | 7.7m | $0.0189 |
| **GPT-6.2 Sol (medium)** | OpenAI | `medium` | **52.4** | 53.5% | 41.4% | $0.41 | 19.4× | **$0.0209** | 4,782 | 3.9m | $0.0209 |
| **GPT-6.2 Sol (high)** | OpenAI | `high` | **54.8** | 58.1% | 40.2% | $0.56 | 19.4× | **$0.0290** | 3,446 | 6.0m | $0.0290 |
| **GPT-6.2 Sol (xhigh)** | OpenAI | `xhigh` | **55.6** | 55.1% | 42.8% | $0.65 | 19.4× | **$0.0334** | 2,997 | 6.9m | $0.0334 |
| **GPT-6.2 Sol (max)** | OpenAI | `max` | **57.3** | 60.1% | 44.4% | $1.01 | 19.4× | **$0.0522** | 1,914 | 11.2m | $0.0522 |
| **Gemini 4 Neon (high)** | Google | `high` | **59.8** | 63.6% | 43.3% | $3.74 | 48.0× | **$0.0779** | 1,284 | 15.2m | $0.1083 |
| **Claude Opus 5.5 (xhigh)** *(cons)* | Anthropic | `xhigh` | **57.5** | 59.6% | 44.2% | $6.05 | 66.1× | **$0.0915** | 1,093 | 15.9m | $0.0915 |
| **Gemini 4 Neon (xhigh)** *(48×)* | Google | `xhigh` | **61.5** | 65.2% | 44.4% | $6.44 | 48.0× | **$0.1342** | 745 | 24.4m | $0.1865 |
| **GPT-6.2 Astra (high)** *(cons)* | OpenAI | `high` | **60.3** | 62.1% | 47.1% | $2.07 | 15.3× | **$0.1355** | 738 | 7.9m | $0.1355 |
| **GPT-6.2 Astra (xhigh)** | OpenAI | `xhigh` | **61.8** | 66.2% | 49.0% | $2.52 | 15.3× | **$0.1647** | 607 | 10.0m | $0.1647 |
| **GPT-6.2 Astra (max)** | OpenAI | `max` | **62.2** | 64.6% | 45.4% | $4.00 | 15.3× | **$0.2611** | 383 | 17.8m | $0.2611 |
| **Claude Fable 5.2 (xhigh)** | Anthropic | `xhigh` | **62.2** | 61.6% | 47.6% | $14.83 | 27.2× | **$0.5446** | 184 | 25.1m | $0.5446 |
| **Claude Fable 5.2 (max)** | Anthropic | `max` | **64.8** | 61.6% | 48.8% | $26.54 | 27.2× | **$0.9746** | 103 | 41.5m | $0.9746 |

### B. Coding Composite (`TB 4.1` + `FC 2.0`) Pareto Frontier

| Model | Family | Effort | **Code Avg** | TB 4.1 | FC 2.0 | AA Index | **Eff Sub $/Task** | **Tasks / $100** | Min/Task |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| **GPT-6 Luna (low)** | OpenAI | `low` | **1.1%** | 0.0% | 2.2% | 9.7 | **$0.0004** | 265,294 | 0.5m |
| **Claude Haiku 5.5 (low)** | Anthropic | `low` | **10.3%** | 12.6% | 8.0% | 18.6 | **$0.0009** | 107,740 | 2.2m |
| **Claude Haiku 5.5 (medium)** | Anthropic | `medium` | **15.7%** | 15.2% | 16.1% | 24.6 | **$0.0019** | 51,405 | 4.1m |
| **GPT-6.1 Terra (low)** | OpenAI | `low` | **19.9%** | 15.2% | 24.5% | 29.4 | **$0.0034** | 29,762 | 1.4m |
| **Claude Haiku 5.5 (high)** | Anthropic | `high` | **22.9%** | 22.7% | 23.2% | 30.0 | **$0.0034** | 29,754 | 6.8m |
| **Claude Haiku 5.5 (xhigh)** | Anthropic | `xhigh` | **29.4%** | 28.8% | 29.9% | 34.6 | **$0.0053** | 18,998 | 9.9m |
| **GPT-6.1 Terra (medium)** | OpenAI | `medium` | **33.1%** | 31.8% | 34.5% | 38.1 | **$0.0080** | 12,571 | 3.2m |
| **Claude Haiku 5.5 (max)** | Anthropic | `max` | **34.1%** | 33.3% | 34.9% | 36.5 | **$0.0087** | 11,482 | 15.1m |
| **GPT-6.2 Sol (low)** | OpenAI | `low` | **34.6%** | 37.9% | 31.4% | 40.5 | **$0.0095** | 10,577 | 1.8m |
| **GPT-6.1 Terra (high)** | OpenAI | `high` | **40.2%** | 42.9% | 37.5% | 42.5 | **$0.0122** | 8,184 | 5.1m |
| **GPT-6.1 Terra (xhigh)** | OpenAI | `xhigh` | **41.7%** | 46.5% | 36.9% | 45.3 | **$0.0189** | 5,296 | 7.7m |
| **GPT-6.2 Sol (medium)** | OpenAI | `medium` | **47.5%** | 53.5% | 41.4% | 52.4 | **$0.0209** | 4,782 | 3.9m |
| **GPT-6.2 Sol (high)** | OpenAI | `high` | **49.2%** | 58.1% | 40.2% | 54.8 | **$0.0290** | 3,446 | 6.0m |
| **GPT-6.1 Terra (max)** | OpenAI | `max` | **49.4%** | 56.6% | 42.1% | 51.4 | **$0.0453** | 2,208 | 17.5m |
| **GPT-6.2 Sol (max)** | OpenAI | `max` | **52.3%** | 60.1% | 44.4% | 57.3 | **$0.0522** | 1,914 | 11.2m |
| **Gemini 4 Neon (high)** | Google | `high` | **53.5%** | 63.6% | 43.3% | 59.8 | **$0.0779** | 1,284 | 15.2m |
| **Gemini 4 Neon (xhigh)** | Google | `xhigh` | **54.8%** | 65.2% | 44.4% | 61.5 | **$0.1342** | 745 | 24.4m |
| **GPT-6.2 Astra (xhigh)** | OpenAI | `xhigh` | **57.6%** | 66.2% | 49.0% | 61.8 | **$0.1647** | 607 | 10.0m |

## 2. Intra-Model Effort Escalation Ladders (`low → medium → high → xhigh → max`)

Automatically computed for every tracked release. **Marginal $/pt** = `Δ Eff Sub $ / Δ AA Index` — highlights where increasing thinking effort is cheap vs. a diminishing-returns cliff.

| Model Release | Step | AA Index | Δ Intel | TB 4.1 Jump | Eff $ Jump | Multiple | **Marginal $/pt** | Latency Jump |
|---|---|---|---:|---|---|---:|---:|---|
| Claude Fable 5.2 | `low` → `medium` | 53.9 → 56.3 | +2.4 | 54.5% → 54.5% | $0.1137 → $0.1396 | 1.23× | **$0.0107** | 5.5m → 6.6m |
| Claude Fable 5.2 | `medium` → `high` | 56.3 → 61.9 | +5.5 | 54.5% → 60.1% | $0.1396 → $0.3334 | 2.39× | **$0.0349** | 6.6m → 14.9m |
| Claude Fable 5.2 | `high` → `xhigh` | 61.9 → 62.2 | +0.4 | 60.1% → 61.6% | $0.3334 → $0.5446 | 1.63× | **$0.6033** | 14.9m → 25.1m |
| Claude Fable 5.2 | `xhigh` → `max` | 62.2 → 64.8 | +2.5 | 61.6% → 61.6% | $0.5446 → $0.9746 | 1.79× | **$0.1686** | 25.1m → 41.5m |
| Claude Haiku 5.5 | `low` → `medium` | 18.6 → 24.6 | +6.0 | 12.6% → 15.2% | $0.0009 → $0.0019 | 2.10× | **$0.0002** | 2.2m → 4.1m |
| Claude Haiku 5.5 | `medium` → `high` | 24.6 → 30.0 | +5.4 | 15.2% → 22.7% | $0.0019 → $0.0034 | 1.73× | **$0.0003** | 4.1m → 6.8m |
| Claude Haiku 5.5 | `high` → `xhigh` | 30.0 → 34.6 | +4.6 | 22.7% → 28.8% | $0.0034 → $0.0053 | 1.57× | **$0.0004** | 6.8m → 9.9m |
| Claude Haiku 5.5 | `xhigh` → `max` | 34.6 → 36.5 | +1.9 | 28.8% → 33.3% | $0.0053 → $0.0087 | 1.65× | **$0.0018** | 9.9m → 15.1m |
| Claude Opus 5.5 | `low` → `medium` | 34.8 → 48.3 | +13.5 | 31.3% → 53.0% | $0.0148 → $0.0371 | 2.51× | **$0.0017** | 3.0m → 6.9m |
| Claude Opus 5.5 | `medium` → `high` | 48.3 → 51.8 | +3.5 | 53.0% → 56.1% | $0.0371 → $0.0524 | 1.41× | **$0.0043** | 6.9m → 9.5m |
| Claude Opus 5.5 | `high` → `xhigh` | 51.8 → 57.5 | +5.7 | 56.1% → 59.6% | $0.0524 → $0.0915 | 1.75× | **$0.0068** | 9.5m → 15.9m |
| Claude Opus 5.5 | `xhigh` → `max` | 57.5 → 59.1 | +1.6 | 59.6% → 59.1% | $0.0915 → $0.1519 | 1.66× | **$0.0377** | 15.9m → 25.2m |
| Claude Sonnet 5.5 | `low` → `medium` | 25.6 → 30.9 | +5.3 | 20.2% → 30.3% | $0.0077 → $0.0118 | 1.53× | **$0.0008** | 2.6m → 3.7m |
| Claude Sonnet 5.5 | `medium` → `high` | 30.9 → 41.5 | +10.6 | 30.3% → 43.9% | $0.0118 → $0.0248 | 2.10× | **$0.0012** | 3.7m → 7.1m |
| Claude Sonnet 5.5 | `high` → `xhigh` | 41.5 → 49.9 | +8.4 | 43.9% → 56.6% | $0.0248 → $0.0619 | 2.50× | **$0.0044** | 7.1m → 14.4m |
| Claude Sonnet 5.5 | `xhigh` → `max` | 49.9 → 54.7 | +4.9 | 56.6% → 65.2% | $0.0619 → $0.1517 | 2.45× | **$0.0185** | 14.4m → 31.4m |
| Gemini 4 Argon | `medium` → `high` | 47.7 → 50.5 | +2.8 | 56.1% → 58.1% | $0.2498 → $0.2044 | 0.82× | **$-0.0162** | 22.8m → 24.8m |
| Gemini 4 Carbon | `low` → `medium` | 54.2 → 58.4 | +4.2 | 62.1% → 61.6% | $0.2080 → $0.1906 | 0.92× | **$-0.0042** | 29.5m → 29.3m |
| Gemini 4 Carbon | `medium` → `high` | 58.4 → 60.1 | +1.8 | 61.6% → 66.2% | $0.1906 → $0.2245 | 1.18× | **$0.0191** | 29.3m → 35.5m |
| Gemini 4 Hydrogen | `low` → `medium` | 26.9 → 41.1 | +14.2 | 6.6% → 28.3% | $0.0106 → $0.0231 | 2.17× | **$0.0009** | 1.5m → 4.1m |
| Gemini 4 Hydrogen | `medium` → `high` | 41.1 → 51.0 | +9.9 | 28.3% → 56.1% | $0.0231 → $0.0542 | 2.35× | **$0.0032** | 4.1m → 8.5m |
| Gemini 4 Hydrogen | `high` → `xhigh` | 51.0 → 54.1 | +3.1 | 56.1% → 55.1% | $0.0542 → $0.0915 | 1.69× | **$0.0121** | 8.5m → 15.7m |
| Gemini 4 Neon | `low` → `medium` | 44.1 → 54.9 | +10.8 | 32.8% → 55.1% | $0.0184 → $0.0396 | 2.16× | **$0.0020** | 3.8m → 8.6m |
| Gemini 4 Neon | `medium` → `high` | 54.9 → 59.8 | +4.9 | 55.1% → 63.6% | $0.0396 → $0.0779 | 1.97× | **$0.0078** | 8.6m → 15.2m |
| Gemini 4 Neon | `high` → `xhigh` | 59.8 → 61.5 | +1.7 | 63.6% → 65.2% | $0.0779 → $0.1342 | 1.72× | **$0.0325** | 15.2m → 24.4m |
| GPT-6.1 Terra | `low` → `medium` | 29.4 → 38.1 | +8.7 | 15.2% → 31.8% | $0.0034 → $0.0080 | 2.37× | **$0.0005** | 1.4m → 3.2m |
| GPT-6.1 Terra | `medium` → `high` | 38.1 → 42.5 | +4.4 | 31.8% → 42.9% | $0.0080 → $0.0122 | 1.54× | **$0.0010** | 3.2m → 5.1m |
| GPT-6.1 Terra | `high` → `xhigh` | 42.5 → 45.3 | +2.7 | 42.9% → 46.5% | $0.0122 → $0.0189 | 1.55× | **$0.0025** | 5.1m → 7.7m |
| GPT-6.1 Terra | `xhigh` → `max` | 45.3 → 51.4 | +6.1 | 46.5% → 56.6% | $0.0189 → $0.0453 | 2.40× | **$0.0043** | 7.7m → 17.5m |
| GPT-6.2 Astra | `low` → `medium` | 45.6 → 57.0 | +11.4 | 51.0% → 59.1% | $0.0432 → $0.1057 | 2.44× | **$0.0055** | 2.4m → 5.5m |
| GPT-6.2 Astra | `medium` → `high` | 57.0 → 60.3 | +3.2 | 59.1% → 62.1% | $0.1057 → $0.1355 | 1.28× | **$0.0092** | 5.5m → 7.9m |
| GPT-6.2 Astra | `high` → `xhigh` | 60.3 → 61.8 | +1.5 | 62.1% → 66.2% | $0.1355 → $0.1647 | 1.22× | **$0.0199** | 7.9m → 10.0m |
| GPT-6.2 Astra | `xhigh` → `max` | 61.8 → 62.2 | +0.4 | 66.2% → 64.6% | $0.1647 → $0.2611 | 1.59× | **$0.2243** | 10.0m → 17.8m |
| GPT-6.2 Sol | `low` → `medium` | 40.5 → 52.4 | +11.9 | 37.9% → 53.5% | $0.0095 → $0.0209 | 2.21× | **$0.0010** | 1.8m → 3.9m |
| GPT-6.2 Sol | `medium` → `high` | 52.4 → 54.8 | +2.4 | 53.5% → 58.1% | $0.0209 → $0.0290 | 1.39× | **$0.0034** | 3.9m → 6.0m |
| GPT-6.2 Sol | `high` → `xhigh` | 54.8 → 55.6 | +0.8 | 58.1% → 55.1% | $0.0290 → $0.0334 | 1.15× | **$0.0055** | 6.0m → 6.9m |
| GPT-6.2 Sol | `xhigh` → `max` | 55.6 → 57.3 | +1.6 | 55.1% → 60.1% | $0.0334 → $0.0522 | 1.57× | **$0.0116** | 6.9m → 11.2m |
| GPT-6 Luna | `low` → `medium` | 9.7 → 18.4 | +8.8 | 0.0% → 2.5% | $0.0004 → $0.0031 | 8.27× | **$0.0003** | 0.5m → 2.6m |
| GPT-6 Luna | `medium` → `high` | 18.4 → 21.5 | +3.0 | 2.5% → 5.1% | $0.0031 → $0.0054 | 1.73× | **$0.0007** | 2.6m → 4.4m |
| GPT-6 Luna | `high` → `xhigh` | 21.5 → 23.4 | +2.0 | 5.1% → 8.1% | $0.0054 → $0.0077 | 1.43× | **$0.0012** | 4.4m → 5.6m |
| GPT-6 Luna | `xhigh` → `max` | 23.4 → 27.9 | +4.4 | 8.1% → 12.6% | $0.0077 → $0.0112 | 1.46× | **$0.0008** | 5.6m → 8.8m |

## 3. Cross-Family Writer / Reviewer Pairing Comparison

Apples-to-apples effective subscription cost per merged task assuming `1× impl + 0.4× fix + 0.55× single cross-family review + 0.25× fix-verify`:

| Pairing | AA Index (W → R / V) | TB 4.1 (W → R) | **Eff $/Task (Primary)** | Cons. Eff $/Task | Cross-Family? |
|---|---|---|---:|---:|---|
| GPT Sol (high) -> Neon (high) [default full] | 54.8 → 59.8 / 52.4 | 58.1% → 63.6% | **$0.0887** | $0.1054 | Yes |
| GPT Sol (xhigh) -> Neon (high) [elevated Sol full] | 55.6 → 59.8 / 52.4 | 55.1% → 63.6% | **$0.0948** | $0.1115 | Yes |
| Neon (medium) -> Astra (high) [reversed full] | 54.9 → 60.3 / 52.4 | 55.1% → 62.1% | **$0.1352** | $0.1569 | Yes |
| GPT Sol (high) -> Neon (medium) [default light] | 54.8 → 54.9 / 52.4 | 58.1% → 55.1% | **$0.0677** | $0.0762 | Yes |
| Neon (medium) -> Sol (high) [reversed light] | 54.9 → 54.8 / 52.4 | 55.1% → 58.1% | **$0.0767** | $0.0984 | Yes |
| Neon (high) hatch -> Astra (xhigh) [tier-2 hatch] | 59.8 → 61.8 / 54.9 | 63.6% → 66.2% | **$0.2096** | $0.2560 | Yes |
| Astra (xhigh) hatch -> Neon (xhigh) [tier-3 hatch] | 61.8 → 61.5 / 54.9 | 66.2% → 65.2% | **$0.3142** | $0.3469 | Yes |

## 4. Auto-Derived Best-Case Routing & Escalation Map

Derived from `metrics/models.json` honoring: Claude Code orchestrator (`claude-opus-5-5-medium`), preferred planning family (`google`), single cross-family counter-review (`reviewer_family != writer_family`, `reviewer_intel >= writer_intel`), and cheapest Pareto model per floor.

| Role | Default | Escalation Path | Eff $ (Default → Max) | Rationale |
|---|---|---|---|---|
| **Orchestrator** | **Claude Opus 5.5 (medium)** (48.3) | → Claude Opus 5.5 (high) (51.8) if discipline slips | $0.0371 → $0.0524 | Claude Code baseline; enforce ≤300k context handoff. |
| **Exploration** | **Claude Haiku 5.5 (xhigh)** | — | Near-free (47.2×) | Code mapping & repo lookup inside Claude Code. |
| **First Plan & Arch Revisions** | **Gemini 4 Neon (xhigh)** (61.5) | — | $0.1342 | Top `google` intelligence (61.5) matching preferred planning style. |
| **Milestone Detailing** | **Gemini 4 Neon (high)** (59.8) | → Gemini 4 Neon (xhigh) (61.5) on arch/invariant change | $0.0779 → $0.1342 | Same planning family one effort rung down. |
| **Plan Counter-Review & Arch Gates** | **GPT-6.2 Astra (xhigh)** (61.8) | — | $0.1647 | Opposite-family frontier (61.8) auditing Google's plans. |
| **Implement & Fix** | **GPT-6.2 Sol (high)** (54.8) | → **GPT-6.2 Sol (max)** (57.3, $0.0522) → **GPT-6.2 Astra (xhigh)** (61.8) | $0.0290 → $0.1647 | Cheapest ≥55-intel Pareto coder; intra-model step available before jumping to frontier. |
| **Counter-Reviewer (`light` / `full` / hatch)** | **Gemini 4 Neon (high)** (59.8) *(`light`: Gemini 4 Neon (medium))* | → **Gemini 4 Neon (xhigh)** (61.5) for silent-failure / hatch tasks | $0.0396 → $0.0779 → $0.1342 | Single cross-family review replacing in-workflow review; clean effort ladder. |
| **Verifier (test/reference-backed)** | **GPT-6.2 Sol (medium)** (52.4) | — | $0.0209 | Failing→passing test is the independent oracle; cheapest ≥48-intel check. |
| **Verifier (reading-only / rework / derived logic)** | **Gemini 4 Neon (medium)** (54.9) | → **Gemini 4 Neon (high)** (59.8) for critical/rework | $0.0396 → $0.0779 | Matches **reviewer family** (opposite fixer) to avoid shared blind spots; replaces separate delta review. |

## 5. Subscription Capacity & Scenario Comparison (5 Concurrent Runs)

Scaled from the 24-hour empirical 5-concurrent-run Claude audit (`$1,674/day` baseline). Scenarios with `apply_fix_hatch_scale: true` assume a `35%` reduction in fix/hatch volume when upgrading default coding from Sonnet (41) to Intel ≥55. Monthly subscription need shown at **20 active days/mo** (and **25 heavy days/mo**).

| Scenario | Daily API $ | Anthropic Sub (20d / 25d) | OpenAI Sub (20d / 25d) | Google Sub (20d / 25d) | **Total Sub @ 20d** | Cons. Google @ 20d |
|---|---:|---:|---:|---:|---:|---:|
| **Recommended: Sol Impl / Neon Review & Plan / Opus-med Orch** | $884/d | $68 / $85 | $325 / $406 | $159 / $199 | **$552/mo** | $221/mo |
| **Variant A: Same stack with Opus (high) Orchestrator** | $977/d | $96 / $120 | $325 / $406 | $159 / $199 | **$580/mo** | $221/mo |
| **Variant B: 3-Rung Impl Hatch (Sol high -> Neon high -> Astra xhigh)** | $922/d | $68 / $85 | $190 / $238 | $218 / $273 | **$476/mo** | $303/mo |
| **Variant C: Neon Default Coder (Neon med -> high) + GPT Reviews** | $1,060/d | $68 / $85 | $234 / $293 | $270 / $337 | **$572/mo** | $375/mo |
| **Variant D: Intra-Model Sol Escalation (Sol high -> Sol max) + Neon Review** | $815/d | $68 / $85 | $223 / $279 | $159 / $199 | **$450/mo** | $221/mo |

### Live Subscription Plan Multipliers (`mypriors.com/subsidies`)

| Plan | Family | Price/mo | Median Mult | Est. Monthly API Equiv | Key Model Multipliers |
|---|---|---:|---:|---:|---|
| **Claude Ultra** | Anthropic | $200.00 | 60.15× | $12,030 | Opus 5.5 66.1×, Sonnet 5.5 66.1×, Opus 5 60.2×, Sonnet 5 60.2×, Opus 4.8 60.2× |
| **Claude Max 5x** | Anthropic | $100.00 | 60.15× | $6,015 | Opus 5.5 76.8×, Sonnet 5.5 76.8×, Opus 5 60.2×, Sonnet 5 60.2×, Haiku 5.5 54.9× |
| **Claude Pro** | Anthropic | $20.00 | 99.19× | $1,984 | Opus 5 99.2×, Sonnet 5 99.2×, Opus 4.8 99.2×, Sonnet 5.5 64.0×, Opus 5.5 63.8× |
| **ChatGPT Pro 500** | OpenAI | $500.00 | 23.37× | $11,685 | GPT-5.6 Sol 36.2×, GPT-5.6 Terra 36.2×, GPT-5.5 36.2×, GPT-6 Sol 32.3×, GPT-6.1 Sol 29.9× |
| **ChatGPT Pro 20x** | OpenAI | $200.00 | 28.02× | $5,604 | GPT-5.6 Sol 37.9×, GPT-5.6 Terra 37.9×, GPT-5.5 37.9×, GPT-6 Sol 32.3×, GPT-6.1 Sol 29.9× |
| **ChatGPT Pro 10x** | OpenAI | $100.00 | 23.37× | $2,337 | GPT-5.6 Sol 36.2×, GPT-5.5 36.2×, GPT-5.6 Terra 36.2×, GPT-6 Sol 32.3×, GPT-6.1 Sol 29.9× |
| **ChatGPT Plus** | OpenAI | $20.00 | 11.69× | $234 | GPT-5.6 Terra 18.1×, GPT-5.5 18.1×, GPT-5.6 Sol 18.1×, GPT-6 Sol 16.2×, GPT-6.1 Sol 14.9× |
| **Google AI Ultra 20x** | Google | $199.99 | 34.55× | $6,910 | Gemini 4 Neon 48.0× (prelim), Gemini 4 Carbon 34.6× (assumed), Gemini 4 Hydrogen 34.6×, Gemini 4 Argon 34.6× (assumed), Gemini 3.8 Flash 34.6× |
| **Google AI Ultra 5x** | Google | $99.99 | 17.28× | $1,728 | Gemini 4 Neon 24.0× (prelim), Gemini 4 Carbon 17.3× (assumed), Gemini 4 Hydrogen 17.3×, Gemini 4 Argon 17.3× (assumed), Gemini 3.8 Flash 17.3× |
| **Google AI Pro** | Google | $19.99 | 17.28× | $345 | Gemini 3.6 Flash 31.8×, Gemini 4 Neon 20.8× (prelim), Gemini 4 Carbon 17.3× (assumed), Gemini 4 Hydrogen 17.3×, Gemini 4 Argon 17.3× (assumed) |

## 6. Complete Normalized Model Catalog

| Model | Family | Effort | AA Index | TB 4.1 | FC 2.0 | API $/Task | Mult | **Eff Sub $/Task** | Tasks/$100 | Min/Task | Frontier |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **GPT-6 Luna (low)** | OpenAI | `low` | 9.7 | 0.0% | 2.2% | $0.01 | 13.5× | **$0.0004** | 265,294 | 0.5m | **Intel + Code** |
| **Claude Haiku 5.5 (low)** | Anthropic | `low` | 18.6 | 12.6% | 8.0% | $0.04 | 47.2× | **$0.0009** | 107,740 | 2.2m | **Intel + Code** |
| **Claude Haiku 5.5 (medium)** | Anthropic | `medium` | 24.6 | 15.2% | 16.1% | $0.09 | 47.2× | **$0.0019** | 51,405 | 4.1m | **Intel + Code** |
| GPT-6 Luna (medium) | OpenAI | `medium` | 18.4 | 2.5% | 12.8% | $0.04 | 13.5× | **$0.0031** | 32,062 | 2.6m | — |
| **GPT-6.1 Terra (low)** | OpenAI | `low` | 29.4 | 15.2% | 24.5% | $0.07 | 21.2× | **$0.0034** | 29,762 | 1.4m | **Intel + Code** |
| **Claude Haiku 5.5 (high)** | Anthropic | `high` | 30.0 | 22.7% | 23.2% | $0.16 | 47.2× | **$0.0034** | 29,754 | 6.8m | **Intel + Code** |
| **Claude Haiku 5.5 (xhigh)** | Anthropic | `xhigh` | 34.6 | 28.8% | 29.9% | $0.25 | 47.2× | **$0.0053** | 18,998 | 9.9m | **Intel + Code** |
| GPT-6 Luna (high) | OpenAI | `high` | 21.5 | 5.1% | 18.6% | $0.07 | 13.5× | **$0.0054** | 18,560 | 4.4m | — |
| GPT-6 Luna (xhigh) | OpenAI | `xhigh` | 23.4 | 8.1% | 18.4% | $0.10 | 13.5× | **$0.0077** | 12,997 | 5.6m | — |
| Claude Sonnet 5.5 (low) | Anthropic | `low` | 25.6 | 20.2% | 7.1% | $0.51 | 66.1× | **$0.0077** | 12,922 | 2.6m | — |
| **GPT-6.1 Terra (medium)** | OpenAI | `medium` | 38.1 | 31.8% | 34.5% | $0.17 | 21.2× | **$0.0080** | 12,571 | 3.2m | **Intel + Code** |
| **Claude Haiku 5.5 (max)** | Anthropic | `max` | 36.5 | 33.3% | 34.9% | $0.41 | 47.2× | **$0.0087** | 11,482 | 15.1m | **Code** |
| **GPT-6.2 Sol (low)** | OpenAI | `low` | 40.5 | 37.9% | 31.4% | $0.18 | 19.4× | **$0.0095** | 10,577 | 1.8m | **Intel + Code** |
| Gemini 4 Hydrogen (low) | Google | `low` | 26.9 | 6.6% | 9.3% | $0.37 | 34.5× | **$0.0106** | 9,404 | 1.5m | — |
| GPT-6 Luna (max) | OpenAI | `max` | 27.9 | 12.6% | 25.2% | $0.15 | 13.5× | **$0.0112** | 8,901 | 8.8m | — |
| Claude Sonnet 5.5 (medium) | Anthropic | `medium` | 30.9 | 30.3% | 11.0% | $0.78 | 66.1× | **$0.0118** | 8,463 | 3.7m | — |
| **GPT-6.1 Terra (high)** | OpenAI | `high` | 42.5 | 42.9% | 37.5% | $0.26 | 21.2× | **$0.0122** | 8,184 | 5.1m | **Intel + Code** |
| Claude Opus 5.5 (low) | Anthropic | `low` | 34.8 | 31.3% | 15.8% | $0.98 | 66.1× | **$0.0148** | 6,773 | 3.0m | — |
| **Gemini 4 Neon (low)** | Google | `low` | 44.1 | 32.8% | 26.9% | $0.88 | 48.0× *(34.5×)* | **$0.0184** | 5,447 | 3.8m | **Intel** |
| **GPT-6.1 Terra (xhigh)** | OpenAI | `xhigh` | 45.3 | 46.5% | 36.9% | $0.40 | 21.2× | **$0.0189** | 5,296 | 7.7m | **Intel + Code** |
| **GPT-6.2 Sol (medium)** | OpenAI | `medium` | 52.4 | 53.5% | 41.4% | $0.41 | 19.4× | **$0.0209** | 4,782 | 3.9m | **Intel + Code** |
| Gemini 4 Hydrogen (medium) | Google | `medium` | 41.1 | 28.3% | 31.5% | $0.80 | 34.5× | **$0.0231** | 4,330 | 4.1m | — |
| Claude Sonnet 5.5 (high) | Anthropic | `high` | 41.5 | 43.9% | 25.5% | $1.64 | 66.1× | **$0.0248** | 4,038 | 7.1m | — |
| **GPT-6.2 Sol (high)** | OpenAI | `high` | 54.8 | 58.1% | 40.2% | $0.56 | 19.4× | **$0.0290** | 3,446 | 6.0m | **Intel + Code** |
| **GPT-6.2 Sol (xhigh)** | OpenAI | `xhigh` | 55.6 | 55.1% | 42.8% | $0.65 | 19.4× | **$0.0334** | 2,997 | 6.9m | **Intel** |
| Claude Opus 5.5 (medium) | Anthropic | `medium` | 48.3 | 53.0% | 33.1% | $2.45 | 66.1× | **$0.0371** | 2,696 | 6.9m | — |
| Gemini 4 Neon (medium) | Google | `medium` | 54.9 | 55.1% | 36.9% | $1.90 | 48.0× *(34.5×)* | **$0.0396** | 2,522 | 8.6m | — |
| GPT-6.2 Astra (low) | OpenAI | `low` | 45.6 | 51.0% | 32.7% | $0.66 | 15.3× | **$0.0432** | 2,314 | 2.4m | — |
| **GPT-6.1 Terra (max)** | OpenAI | `max` | 51.4 | 56.6% | 42.1% | $0.96 | 21.2× | **$0.0453** | 2,208 | 17.5m | **Code** |
| **GPT-6.2 Sol (max)** | OpenAI | `max` | 57.3 | 60.1% | 44.4% | $1.01 | 19.4× | **$0.0522** | 1,914 | 11.2m | **Intel + Code** |
| Claude Opus 5.5 (high) | Anthropic | `high` | 51.8 | 56.1% | 35.9% | $3.46 | 66.1× | **$0.0524** | 1,907 | 9.5m | — |
| Gemini 4 Hydrogen (high) | Google | `high` | 51.0 | 56.1% | 36.3% | $1.87 | 34.5× | **$0.0542** | 1,844 | 8.5m | — |
| Claude Sonnet 5.5 (xhigh) | Anthropic | `xhigh` | 49.9 | 56.6% | 35.6% | $4.09 | 66.1× | **$0.0619** | 1,615 | 14.4m | — |
| **Gemini 4 Neon (high)** | Google | `high` | 59.8 | 63.6% | 43.3% | $3.74 | 48.0× *(34.5×)* | **$0.0779** | 1,284 | 15.2m | **Intel + Code** |
| Gemini 4 Hydrogen (xhigh) | Google | `xhigh` | 54.1 | 55.1% | 39.0% | $3.16 | 34.5× | **$0.0915** | 1,093 | 15.7m | — |
| Claude Opus 5.5 (xhigh) | Anthropic | `xhigh` | 57.5 | 59.6% | 44.2% | $6.05 | 66.1× | **$0.0915** | 1,093 | 15.9m | — |
| GPT-6.2 Astra (medium) | OpenAI | `medium` | 57.0 | 59.1% | 46.6% | $1.62 | 15.3× | **$0.1057** | 946 | 5.5m | — |
| Claude Fable 5.2 (low) | Anthropic | `low` | 53.9 | 54.5% | 38.4% | $3.10 | 27.2× | **$0.1137** | 879 | 5.5m | — |
| **Gemini 4 Neon (xhigh)** | Google | `xhigh` | 61.5 | 65.2% | 44.4% | $6.44 | 48.0× *(34.5×)* | **$0.1342** | 745 | 24.4m | **Intel + Code** |
| GPT-6.2 Astra (high) | OpenAI | `high` | 60.3 | 62.1% | 47.1% | $2.07 | 15.3× | **$0.1355** | 738 | 7.9m | — |
| Claude Fable 5.2 (medium) | Anthropic | `medium` | 56.3 | 54.5% | 41.3% | $3.80 | 27.2× | **$0.1396** | 716 | 6.6m | — |
| Claude Sonnet 5.5 (max) | Anthropic | `max` | 54.7 | 65.2% | 41.9% | $10.02 | 66.1× | **$0.1517** | 659 | 31.4m | — |
| Claude Opus 5.5 (max) | Anthropic | `max` | 59.1 | 59.1% | 46.9% | $10.04 | 66.1× | **$0.1519** | 658 | 25.2m | — |
| **GPT-6.2 Astra (xhigh)** | OpenAI | `xhigh` | 61.8 | 66.2% | 49.0% | $2.52 | 15.3× | **$0.1647** | 607 | 10.0m | **Intel + Code** |
| Gemini 4 Carbon (medium) | Google | `medium` | 58.4 | 61.6% | 39.5% | $6.59 | 34.5× | **$0.1906** | 525 | 29.3m | — |
| Gemini 4 Argon (high) | Google | `high` | 50.5 | 58.1% | 25.7% | $7.06 | 34.5× | **$0.2044** | 489 | 24.8m | — |
| Gemini 4 Carbon (low) | Google | `low` | 54.2 | 62.1% | 29.6% | $7.19 | 34.5× | **$0.2080** | 481 | 29.5m | — |
| Gemini 4 Carbon (high) | Google | `high` | 60.1 | 66.2% | 40.6% | $7.76 | 34.5× | **$0.2245** | 445 | 35.5m | — |
| Gemini 4 Argon (medium) | Google | `medium` | 47.7 | 56.1% | 25.0% | $8.63 | 34.5× | **$0.2498** | 400 | 22.8m | — |
| **GPT-6.2 Astra (max)** | OpenAI | `max` | 62.2 | 64.6% | 45.4% | $4.00 | 15.3× | **$0.2611** | 383 | 17.8m | **Intel** |
| Claude Fable 5.2 (high) | Anthropic | `high` | 61.9 | 60.1% | 49.1% | $9.08 | 27.2× | **$0.3334** | 300 | 14.9m | — |
| **Claude Fable 5.2 (xhigh)** | Anthropic | `xhigh` | 62.2 | 61.6% | 47.6% | $14.83 | 27.2× | **$0.5446** | 184 | 25.1m | **Intel** |
| **Claude Fable 5.2 (max)** | Anthropic | `max` | 64.8 | 61.6% | 48.8% | $26.54 | 27.2× | **$0.9746** | 103 | 41.5m | **Intel** |
