# Model intelligence and subscription value

Snapshot **2026-12-03** · 45 effort settings · 12 model releases

## Intelligence ranking

Each bar shows the highest Artificial Analysis (AA) Intelligence Index score for a release across low through xhigh effort.

```mermaid
xychart-beta horizontal
    x-axis ["Claude Fable 5.2 (xhigh)", "GPT-6.2 Astra (xhigh)", "Gemini 4 Neon (xhigh)", "Gemini 4 Carbon (high)", "Claude Opus 5.5 (xhigh)", "GPT-6.2 Sol (xhigh)", "Gemini 4 Hydrogen (xhigh)", "Gemini 4 Argon (high)", "Claude Sonnet 5.5 (xhigh)", "GPT-6.1 Terra (xhigh)", "Claude Haiku 5.5 (xhigh)", "GPT-6 Luna (xhigh)"]
    y-axis "AA Intelligence Index" 0 --> 63
    bar [62.2, 61.8, 61.5, 60.1, 57.5, 55.6, 54.1, 50.5, 49.9, 45.3, 34.6, 23.4]
```

## Best subscription value by intelligence tier

Each row shows the lowest estimated cost per AA benchmark task in that score band across the $200/month plans. Monthly capacity uses the plan’s listed fee.

| AA score band | Settings | Lowest-cost setting | AA score | Subscription | Cost/task | Tasks/month |
|---|---:|---|---:|---|---:|---:|
| 60+ | 6 | Gemini 4 Neon (xhigh) | 61.55 | Google AI Ultra 20x (preliminary) | $0.1342 | 1,490 |
| 55–<60 | 6 | GPT-6.2 Sol (xhigh) | 55.63 | ChatGPT Pro 20x | $0.0334 | 5,993 |
| 50–<55 | 9 | GPT-6.2 Sol (medium) | 52.43 | ChatGPT Pro 20x | $0.0209 | 9,564 |
| 40–<50 | 10 | GPT-6.2 Sol (low) | 40.55 | ChatGPT Pro 20x | $0.0095 | 21,154 |
| Below 40 | 14 | GPT-6 Luna (low) | 9.67 | ChatGPT Pro 20x | $0.0004 | 530,588 |

## How many tasks can a $200 plan cover at AA 55+?

For each plan, we took the least expensive setting scoring at least 55 with a recorded multiplier for that plan. The chart estimates how many whole benchmark tasks one monthly subscription covers if you use that setting exclusively.

```mermaid
xychart-beta horizontal
    x-axis ["ChatGPT Pro 20x", "Google AI Ultra 20x", "Claude Ultra"]
    y-axis "Estimated tasks per month" 0 --> 5993
    bar [5993, 2567, 2185]
```

| Subscription | Monthly fee | Model and effort | Multiplier | Cost/task | Tasks/month |
|---|---:|---|---:|---:|---:|
| ChatGPT Pro 20x | $200.00 | GPT-6.2 Sol (xhigh) | 19.42× | $0.0334 | 5,993 |
| Google AI Ultra 20x | $199.99 | Gemini 4 Neon (high) | 48.04× (preliminary) | $0.0779 | 2,567 |
| Claude Ultra | $200.00 | Claude Opus 5.5 (xhigh) | 66.07× | $0.0915 | 2,185 |

Effective cost per task equals AA’s API cost per benchmark task divided by the model’s plan multiplier. Monthly capacity equals the fee divided by that unrounded cost. Actual usage depends on workload and quota windows. For observed cost per merged ArchFlow task, see [workflow metrics](../../METRICS.md).

[Artificial Analysis](https://artificialanalysis.ai/) · [Subsidy estimates](https://mypriors.com/subsidies) · [Snapshot data](../../metrics/models.json) · [Interactive calculator](https://aroton.github.io/ArchflowV2/calculator/)

Regenerate from the saved snapshot with `npm run model-economics`. Refresh the data and both views with `npm run model-economics:sync`.
