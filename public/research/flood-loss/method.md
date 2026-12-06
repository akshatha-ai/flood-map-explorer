# Flood loss model: method

This study asks how much flood insurance claims could cost in a year, how bad
the worst years could be, and whether a river-gauge insurance trigger would pay
out in the years that matter. It runs the same model for three places:

| Region | Counties | River gauge |
|---|---|---|
| Sacramento, CA | Sacramento | USGS 11335000, Cosumnes River at Michigan Bar (no large dam upstream) |
| King County, WA | King | USGS 12144500, Snoqualmie River near Snoqualmie |
| Passaic basin, NJ | Passaic, Morris | USGS 01389500, Passaic River at Little Falls |

Results for each region are in `summary.md` and `result.json`. Rerun everything
with `npm run research:loss` (offline), or `python3 scripts/flood_loss_model.py
--fetch` to download fresh data first.

## What the losses are, and are not

The losses are amounts the National Flood Insurance Program (NFIP) paid on
claims (building, contents and increased cost of compliance), restated in 2025
dollars with the CPI-U. They are **insured** losses. In these counties fewer than
1 in 10 homes carry NFIP flood insurance (under 1 in 100 in King County), so
total flood damage is much larger.
Private flood insurance, uninsured damage, public infrastructure and lives are
not in this model.

The study window is water years 1979–2025. A water year runs from October 1 to
September 30 and is named for the year it ends in, so the December 1996 –
January 1997 floods belong to water year 1997.

The BLS did not publish October 2025 CPI, so the 2025 average uses 11 months.

## Step 1: frequency — how many claims in a year?

For each water year we count the paid claims, *N*. These counts are extremely
uneven: most years have a handful of claims, and a few years have hundreds or
thousands. That is the signature of rare, region-wide floods.

Three count models are compared on the same table of observed years
(`frequency.check` in `result.json`):

- **Poisson.** It assumes the variance equals the mean. Here the variance is
  300–2,500 times the mean, so a Poisson model predicts almost no quiet years
  and almost no extreme ones. It is shown only to make that point.
- **Negative binomial.** This is the usual actuarial answer to overdispersion. It
  does better, but it still predicts too many years with zero claims and makes
  the worst historical years look like once-in-1,000+-year events.
- **Zero-inflated lognormal (used).** With probability *p*₀ a year has no
  claims. Otherwise log(*N*) is normally distributed. This matches every row of
  the check table closely, because claim counts in flood years spread over orders of
  magnitude.

A year cannot have unlimited claims. Simulated counts are capped at the larger
of today's residential NFIP policies or twice the worst year on record.

## Step 2: severity — how big is each claim?

Claim sizes are strongly right-skewed: a typical (median) claim is $11–19k but
the largest exceed $300k. A fitted lognormal describes most claims well
(Kolmogorov–Smirnov statistic about 0.03). It overstates the largest claims,
though, because NFIP coverage limits cap real payouts.

Claims are also larger in big flood years: deeper, longer flooding does more
damage. Treating claim size as independent of claim count would understate bad
years. The model therefore uses **analog years**: a simulated year with *N*
claims draws its claim sizes from the real claims of the five historical years
whose claim counts are closest to *N*. Big simulated years borrow claim sizes
from big real years.

## Step 3: Monte Carlo — the simulated loss distribution

Each simulated year is built in two draws: first the number of claims *N*, then
*N* claim sizes *X*₁ … *X*ₙ. The year's loss is their sum,

    S = X₁ + X₂ + … + Xₙ   (S = 0 when N = 0)

This is the collective risk model. The script simulates 210,000 years, arranged
as 7,000 possible 30-year futures, with a fixed random seed so results are
reproducible. From the simulated losses it reports:

- **Expected annual loss (EAL):** the average of S, the "pure premium" before
  expenses and profit.
- **Return-period losses:** the 1-in-*T*-year loss is the value exceeded in a
  share 1/*T* of simulated years. The 1-in-100 loss equals the 99% Value at Risk
  (VaR 99%).
- **Tail Value at Risk (TVaR 99%):** the average loss in the worst 1% of years.
  It says how bad things are *once* you are past the 1-in-100 line.
- **30-year view:** totals and worst years over each simulated 30-year future.
  For example, the chance of at least one 1-in-100 year in 30 years is about
  26% (1 − 0.99³⁰).

## Step 4: does the model agree with history?

The script checks the model three ways, and every check is in `result.json`.

1. **Average.** The model's EAL is compared with the historical average annual
   loss and its standard error. Forty-seven years is short, and a few huge years
   dominate, so the historical average itself is uncertain.
2. **Backtest.** It compares model 1-in-2, 5, 10 and 25-year losses with the
   historical years at the same plotting positions. Weibull plotting positions
   are used: the *k*-th worst of *n* years is treated as a 1-in-(*n*+1)/*k*-year
   loss.
3. **Tail check.** How surprising is the worst year on record under the model?
   If the model calls it a 1-in-5,000-year event even though it happened within 47
   years, the tail is too light. This check is why the negative binomial was
   replaced.

The sensitivity table re-runs the simulation with other count and severity
models, and with a tighter claim cap, to show how much the worst-case numbers
depend on modelling choices. Tail numbers (1-in-100, TVaR) are far less
certain than the expected annual loss.

## Step 5: river flood frequency at the gauge

Annual peak flows at the USGS gauge are fitted with a log-Pearson Type III
distribution. That is the distribution the federal guidelines (Bulletin 17C)
use, fitted here by the method of moments on log₁₀ flows. Very low drought-year
peaks are screened with a single Grubbs–Beck test, and probabilities are
adjusted for the share of years kept.

This is a simplified version of Bulletin 17C. It uses no expected moments
algorithm, no regional skew and no multiple Grubbs–Beck test. Use USGS
StreamStats or PeakFQ for official flood frequencies. The `exceedanceCheck`
compares how often the fitted 10-, 25- and 100-year flows were actually
exceeded.

## Step 6: a parametric insurance trigger, and its basis risk

A parametric policy pays a fixed amount when an index crosses a threshold,
instead of paying each claim. Here the index is the gauge's annual peak:

- **Trigger:** the peak reaches the fitted 10-year flow, so the policy pays in
  about 10% of years.
- **Payout:** the model's 1-in-10-year loss.
- **Premium:** expected payout × 1.25, a 25% loading for costs and risk.

Basis risk is the gap between what the trigger pays and what was actually lost.
For each historical year the script records:

- **Hits:** a damaging year, meaning a loss at least as large as the payout,
  that the trigger caught.
- **Misses:** a damaging year without a trigger. Sacramento's costliest year
  (1995) came without a 10-year Cosumnes peak. In New Jersey, the years of
  Hurricane Floyd (1999) and the remnants of Ida (2021) were damaging while the
  Passaic at Little Falls stayed below its 10-year flow.
- **False triggers:** the river peaked but insured losses stayed small.

It then resamples whole historical years (keeping each year's river peak and
loss together) to compare the worst-1% annual result with and without the
cover. A cover that misses the worst year cannot reduce the worst-case loss.

## Main limitations

- **Exposure has changed.** The number of policies, homes and their values
  changed over 1979–2025, and flood maps and premiums (Risk Rating 2.0) changed
  too. The model treats the past 47 years as equally representative of today.
- **Climate and land use change** are not modelled; the hazard is treated as
  stationary.
- **One gauge per region.** Floods from other rivers, creeks, storm drains or
  the coast are in the losses but not in the trigger, and that is the point of
  the basis-risk test.
- **The tail is uncertain.** Forty-seven years cannot pin down a 1-in-100-year
  loss; treat tail figures as ranges (see the sensitivity table).
- The take-up rates are FEMA's current estimates, not historical ones.

## Data sources

- OpenFEMA, [NFIP Redacted Claims v3](https://www.fema.gov/openfema-data-page/nfip-redacted-claims-v3)
  and [NFIP Residential Penetration Rates](https://www.fema.gov/openfema-data-page/nfip-residential-penetration-rates-v1).
  FEMA's data are provided as-is, and FEMA does not endorse this analysis.
- U.S. Bureau of Labor Statistics CPI-U (CPIAUCSL), via
  [FRED](https://fred.stlouisfed.org/series/CPIAUCSL).
- USGS annual peak streamflow, via the
  [USGS Water Data API](https://api.waterdata.usgs.gov/).
- England, J.F., Jr., and others (2019), *Guidelines for determining flood flow
  frequency — Bulletin 17C*, USGS Techniques and Methods 4-B5,
  [doi:10.3133/tm4B5](https://doi.org/10.3133/tm4B5).
