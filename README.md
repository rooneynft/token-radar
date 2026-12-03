# Token Radar — the pre-token board, priced and tested

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rooneynft/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rooneynft/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A token launch radar: every protocol that records no token and passes the
launch rule, ranked by expected value — the value if a token launches, times
the odds one ever does. Snapshot 2026-11-14, 758 protocols, 40 on the
watchlist, **198 rows ranked** (40 watchlist + 138 early finds below the
$50M floor + 20 off-list at or above the floor).

## The model, in one paragraph

The launch value is a power law with a size curve fitted on the 119 tokened
comparables with a known market cap: log10(market cap) = **2.7304 + 0.5642 ×
log10(TVL) − 0.0801 × (log10(TVL) − 7.5)²**, plus each category's median
residual, shrunk toward zero (k = 20, clamped to ±0.3 dex). The curve alone
does not beat the core — it is kept only with the offset, where it does. The
token odds are a logistic fitted on the 645 dated peers: log-odds =
**0.4205 − 1.7164 × age-early + 0.6454 × age-late + 1.5737 × category share
− 1.0404 × growth**, where age-early is no-token age capped at 90 days,
age-late is the years past 90 days, category share is the category's token
share (shrunk k = 10 toward the global 0.507) and growth is 7-day TVL growth
(clamped −60..120, / 50). A share **π = 0.08 never launches**; the
ever-launch odds divide the fitted tokened share F by the survivors:
odds = (1 − π − F) / (1 − F). For an average-features protocol the odds run
0.90 at 90 days, 0.79 at 3 years, 0.28 at 2,000 days. Expected value =
launch value × odds. Every row carries its P25–P75 range (×0.42–×5.25
around the point estimate, stated 50%, verified: 49% of held-out caps
leave-one-out and 52% walk-forward fall inside it) and its wider P10–P90
range (×0.13–×19.00, holding 80% leave-one-out and 75% walk-forward — the
10th–90th percentiles hold about 80% by construction).

## How it is tested

Two blind tests before the model prices a single row, on the same sets the
flat global median is tested on:

| Test | Kept model | Flat median |
| --- | --- | --- |
| Held-out (even slugs fit, odd slugs predicted, n=59) | Spearman 0.346, log R² +0.048, MAPE 87.0%, within 2× 32.2%, typical miss ×3.50 | Spearman 0.357, log R² −0.205, MAPE 88.0%, within 2× 30.5%, typical miss ×5.14 |
| Walk-forward (listed before the median date fit, after it predicted, n=44) | Spearman 0.359, log R² +0.045, MAPE 77.1%, within 2× 45.5%, typical miss ×2.71 | Spearman 0.375, log R² −0.249, MAPE 86.5%, within 2× 25.0%, typical miss ×4.96 |

The kept model wins on value in both tests — log R² +0.05 against the flat
ratio's −0.2, typical miss ×2.71 against ×4.96 walk-forward — and gives back
a hair on rank (0.346 vs 0.357 held-out): the curve and the sector offset
buy value at the cost of a little rank. The odds, tested as a classifier of
which peers record a token: Brier **0.220 vs 0.321 base** walk-forward
(65.6% called right vs 35.6%), 0.200 vs 0.250 five-fold (68.5% vs 50.7%).
The age-only clock it replaced scores 0.238 walk-forward and 0.224
five-fold. One honest miss remains: the youngest bucket runs a little hot
(31% predicted vs 26% actual under six months) — the clock ran cold there
(22% vs 26%). The full calibration:

| No-token age | n | Predicted tokened | Actual tokened |
| --- | --- | --- | --- |
| Under 6 months | 87 | 30.9% | 26.4% |
| 6–12 months | 73 | 32.3% | 39.7% |
| 1–2 years | 183 | 39.0% | 38.3% |
| 2–3 years | 139 | 56.3% | 54.7% |
| Over 3 years | 163 | 77.9% | 79.1% |

Term selection, leave-one-out / walk-forward typical miss — a term is kept
only if it lowers the miss in both:

| Term | LOO | Walk-forward | Kept? |
| --- | --- | --- | --- |
| Power law alone (core) | ×3.70 | ×2.81 | baseline |
| + category offset | ×3.35 | ×2.73 | **kept** |
| + size curve alone | ×3.49 | ×2.76 | tested, not kept |
| + size curve + category offset (the kept model) | ×3.25 | ×2.71 | **kept** |
| + 7-day growth | ×3.26 | ×2.79 | tested, not kept |
| + maturity / age | ×3.25 | ×3.12 | tested, not kept |
| + chain count | ×3.47 | ×2.63 | tested, not kept |
| + crash guard | ×3.25 | ×2.71 | tested, not kept |
| + all four together | ×3.38 | ×3.10 | tested, not kept |
| + noise control (hash of the slug — must not help) | ×3.44 | ×2.74 | tested, not kept |

Growth and age fall to price a token once launched, so the launch value
leaves them out; age enters through the odds instead, where the listing
record is what it predicts. The crash guard changes nothing — no protocol
in the test sets triggers it — so it stays out too.

Odds feature selection, Brier walk-forward / five-fold — a feature is kept
only if it lowers the Brier in both:

| Feature | Walk-forward | Five-fold | Kept? |
| --- | --- | --- | --- |
| No-token age, split at 90 days | 0.231 | 0.214 | **kept** |
| + category token share (shrunk k=10) | 0.224 | 0.202 | **kept** |
| + 7-day TVL growth | 0.220 | 0.200 | **kept** |
| + ln TVL (size) | 0.219 | 0.201 | tested, not kept |
| + noise control (hash of the slug) | 0.220 | 0.202 | tested, not kept |

Size helps walk-forward by a hair (0.219 vs 0.220) but hurts five-fold
(0.201 vs 0.200), so it stays out — the rule is both tests, no exceptions.

## The farm decision

Each row gets a netted farm plan: plan size 0.02% of TVL capped at $25,000,
a 10% farmer drop share, a 12-week horizon, gas of about $35, and a 2%-a-year
capital charge. The expected drop is the expected value × drop share × the
farm's share of counted dollar-days (capital × hold days over TVL × days
listed). Verdict: **Farm** if net/hour beats $25, **Marginal** if net is
positive, else **Skip**. Under the default scenario: **17 Farm, 33 Marginal,
148 Skip** of 198. The top rows by value are Skip at retail size — the
capital charge dominates on giants — while the Farm rows are small young
protocols. Farm first: **Theo Network thUSD (+$72.77/h), Keyrock
(+$71.09/h), Axis (+$70.18/h)**. The dashboard has sliders (plan size, drop
share, horizon) that recompute every verdict and plan live; `board.json`
carries the default scenario's steps. Every detail view shows the nearest
priced peers, a net-by-deposit × drop-share grid, and a Treasury-bill
benchmark for the same capital.

## The ledger

All 758 snapshot protocols sit in exactly one group: ranked watchlist 40,
ranked early 138, ranked off-list 20, token trades priced comp 119, token
recorded no usable cap 297, out — exchange 42, out — liquid staking 43,
out — bridge 43, out — versioned or wrapped 16. The dashboard recomputes
the board from `board.json` at render time and checks it: 198 of 198 rows,
ranks 1–198 in order, values never rising, totals equal ($1.87B expected
value), watchlist 40 of 40, ledger 758 of 758, checksum d54b2d9b =
board.json. Never ranked — the giants the rule leaves out: Bybit ($13.82B
TVL, exchange), Bitfinex ($12.57B, exchange), Robinhood ($12.17B, exchange),
WBTC ($7.91B, bridge), Binance staked ETH ($7.45B, liquid staking),
Coinbase Bridge ($7.23B, bridge). No implied value is claimed for them.

## Top of the board

1. Sentora Curator — $57.1M expected ($62.4M if it launches, odds 91%), Skip at retail size (net −$139, −$50.69/h)
2. Steakhouse Financial — $56.9M, Skip
3. Gauntlet — $48.9M, Skip
4. Veda — $38.7M, Skip
5. USDD — $36.0M, Skip
6. Nonce Capital — $33.6M, Marginal

## Run it

```
MAKEFUN_OUTPUT_DIR=out node main.ts --input ./snapshot.json
```

Node 22, standard library only, no network. Reads `/input/snapshot.json`
(or the `--input` path), writes `board.json`, `data.js`, `dashboard/`,
`screenshots/` and `dossier.json` into the output directory. The program
runs twice and writes identical bytes. Screenshots:
`node scripts/screenshot.mjs` (Playwright + Chromium), then re-run `main.ts`
so `out/` picks them up.

## What this does not claim

Token pricing is noisy — a protocol's market cap can sit an order of
magnitude from what its TVL suggests, and the typical miss is ×3.5
held-out. The board shows its error bars on every row instead of pretending
its values are precise. The implied value is this entry's own claim.
