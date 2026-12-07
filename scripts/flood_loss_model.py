#!/usr/bin/env python3
"""Flood loss model: frequency x severity Monte Carlo for NFIP-insured losses.

Three steps, each runnable on its own:

  --fetch    (network) downloads OpenFEMA NFIP claims for each county, CPI-U
             from FRED, USGS annual peak flows and NFIP take-up rates into
             public/research/flood-loss/work/ (not committed).
  --prepare  (offline) turns those downloads into a compact, inflation-adjusted
             inputs.json per region (committed, so the model can be rerun).
  default    (offline, deterministic) fits the models, runs the Monte Carlo
             simulation and writes result.json for the app.

Losses are amounts the NFIP paid on claims (insured losses). They are not
total flood damage: most homes in these counties are uninsured.
"""

import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import math
import sys
import time
from pathlib import Path
from statistics import NormalDist

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "research" / "flood-loss"
WORK = OUT / "work"

SCHEMA_VERSION = 1
SEED = 20261206
BASE_YEAR = 2025  # losses are restated in 2025 dollars
FIRST_WATER_YEAR = 1979  # first complete water year of NFIP claims data
LAST_WATER_YEAR = 2025  # last complete water year before the data refresh
HORIZON_YEARS = 30
SIM_PATHS = 7_000  # 7,000 simulated 30-year futures = 210,000 simulated years
SENSITIVITY_YEARS = 60_000
ANALOG_NEIGHBORS = 5  # historical loss years pooled when drawing claim sizes
COUNT_CAP_MULTIPLE = 2  # a simulated year may have up to 2x the worst year's claims
LOGNORMAL_CLAIM_CAP = 1_000_000.0  # NFIP maximum building + contents, non-residential
RETURN_PERIODS = [2, 5, 10, 25, 50, 100, 250]
CURVE_RETURN_PERIODS = [round(10 ** (x / 10), 2) for x in range(1, 31)]  # 1.26..1000
TRIGGER_RETURN_PERIOD = 10
PREMIUM_LOADING = 0.25

REGIONS = {
    "sacramento": {
        "name": "Sacramento County, California",
        "shortName": "Sacramento, CA",
        "counties": ["06067"],
        "gauge": "11335000",
        "gaugeLabel": "Cosumnes River at Michigan Bar",
    },
    "king": {
        "name": "King County, Washington",
        "shortName": "King County, WA",
        "counties": ["53033"],
        "gauge": "12144500",
        "gaugeLabel": "Snoqualmie River near Snoqualmie",
    },
    "passaic": {
        "name": "Passaic and Morris counties, New Jersey",
        "shortName": "Passaic basin, NJ",
        "counties": ["34031", "34027"],
        "gauge": "01389500",
        "gaugeLabel": "Passaic River at Little Falls",
    },
}

CLAIMS_URL = "https://www.fema.gov/api/open/v3/NfipClaims"
TAKEUP_URL = "https://www.fema.gov/api/open/v1/NfipResidentialPenetrationRates"
CPI_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCSL"
PEAKS_URL = "https://api.waterdata.usgs.gov/ogcapi/v0/collections/peaks/items"
SITE_URL = "https://api.waterdata.usgs.gov/ogcapi/v0/collections/monitoring-locations/items/USGS-{site}"
PAID_FIELDS = [
    "amountPaidOnBuildingClaim",
    "amountPaidOnContentsClaim",
    "amountPaidOnIncreasedCostOfComplianceClaim",
]
CLAIM_FIELDS = ["id", "dateOfLoss", "ratedFloodZone", *PAID_FIELDS]


# ---------------------------------------------------------------- data prep


def water_year(date_text):
    """U.S. water year: October 1 to September 30, named for the ending year."""
    year, month = int(date_text[:4]), int(date_text[5:7])
    return year + 1 if month >= 10 else year


def annual_cpi(rows):
    """Average monthly CPI-U by calendar year, skipping unpublished months."""
    months = {}
    for date, value in rows:
        if value and value.strip() and value.strip() != ".":
            months.setdefault(int(date[:4]), []).append(float(value))
    return {year: {"mean": sum(v) / len(v), "months": len(v)} for year, v in months.items()}


def claim_paid(record):
    return sum(float(record.get(key) or 0) for key in PAID_FIELDS)


def zone_group(zone):
    """FEMA high-risk zones (Special Flood Hazard Area) start with A or V."""
    code = (zone or "").strip().upper()
    if code.startswith(("A", "V")):
        return "sfha"
    if code.startswith(("B", "C", "X")):
        return "outside"
    return "unknown"


def prepare_claims(records, cpi, first=FIRST_WATER_YEAR, last=LAST_WATER_YEAR):
    """Inflation-adjust paid claims and group them by water year."""
    base = cpi[BASE_YEAR]["mean"]
    by_year = {y: [] for y in range(first, last + 1)}
    zones = {"sfha": 0.0, "outside": 0.0, "unknown": 0.0}
    skipped = {"unpaid": 0, "outsideWindow": 0}
    for record in records:
        paid = claim_paid(record)
        if paid <= 0:
            skipped["unpaid"] += 1
            continue
        wy = water_year(record["dateOfLoss"])
        if wy < first or wy > last:
            skipped["outsideWindow"] += 1
            continue
        loss_year = int(record["dateOfLoss"][:4])
        if loss_year not in cpi:
            raise ValueError(f"No CPI for {loss_year}")
        real = paid * base / cpi[loss_year]["mean"]
        by_year[wy].append(real)
        zones[zone_group(record.get("ratedFloodZone"))] += real
    return {
        "annual": [
            {
                "waterYear": y,
                "claims": len(v),
                "paid": round(sum(v), 2),
                "claimAmounts": sorted(round(x) for x in v),
            }
            for y, v in by_year.items()
        ],
        "paidByZone": {k: round(v, 2) for k, v in zones.items()},
        "skipped": skipped,
    }


def systematic_peaks(features):
    """Annual peak discharge by water year, excluding historic (pre-gauge) peaks."""
    peaks, excluded = {}, 0
    for feature in features:
        p = feature["properties"]
        if p.get("parameter_code") != "00060" or p.get("value") in (None, ""):
            continue
        qualifiers = p.get("qualifier") or []
        if isinstance(qualifiers, str):
            qualifiers = [qualifiers]
        if "HISTORIC" in qualifiers:
            excluded += 1
            continue
        wy = int(p["water_year"])
        peaks[wy] = max(peaks.get(wy, 0.0), float(p["value"]))
    return [{"waterYear": y, "flow": peaks[y]} for y in sorted(peaks)], excluded


def combine_takeup(rows):
    keys = [
        "resContractsInForce",
        "totalResStructures",
        "resContractsInForceSfha",
        "totalResStructuresSfha",
    ]
    total = {k: sum(int(r[k]) for r in rows) for k in keys}
    outside_contracts = total["resContractsInForce"] - total["resContractsInForceSfha"]
    outside_homes = total["totalResStructures"] - total["totalResStructuresSfha"]
    return {
        **total,
        "rate": total["resContractsInForce"] / total["totalResStructures"],
        "rateSfha": total["resContractsInForceSfha"] / total["totalResStructuresSfha"],
        "rateOutsideSfha": outside_contracts / outside_homes,
        "asOfDate": max(r["asOfDate"] for r in rows)[:10],
    }


# ------------------------------------------------------------- statistics


def normal_quantile(p):
    return NormalDist().inv_cdf(p)


def normal_cdf(x):
    return 0.5 * (1.0 + np.vectorize(math.erf)(np.asarray(x, float) / math.sqrt(2.0)))


def grubbs_beck_k(n):
    """Bulletin 17B 10%-level Grubbs-Beck critical value (Stedinger et al. 1993 fit)."""
    log_n = math.log10(n)
    return -0.9043 + 3.345 * math.sqrt(log_n) - 0.4046 * log_n


def moments_log10(logs):
    n = logs.size
    mean, sd = float(logs.mean()), float(logs.std(ddof=1))
    skew = float(n * np.sum((logs - mean) ** 3) / ((n - 1) * (n - 2) * sd**3))
    return mean, sd, skew


def fit_lp3(flows):
    """Log-Pearson Type III by the method of moments on log10 flows (station skew).

    Very low peaks (drought years) are screened with a single Grubbs-Beck test.
    The curve is fitted to the remaining peaks and its probabilities are scaled by
    the share kept, as in the Bulletin 17B conditional probability adjustment.
    """
    logs = np.log10(np.asarray(flows, float))
    n = logs.size
    if n < 10:
        raise ValueError("Need at least 10 annual peaks")
    mean, sd, _ = moments_log10(logs)
    threshold = mean - grubbs_beck_k(n) * sd
    kept = logs[logs >= threshold]
    mean, sd, skew = moments_log10(kept)
    return {
        "n": int(n),
        "lowOutliers": int(n - kept.size),
        "lowOutlierThreshold": float(10**threshold),
        "keptFraction": float(kept.size / n),
        "meanLog10": mean,
        "sdLog10": sd,
        "skew": skew,
    }


def frequency_factor(z, skew):
    """Wilson-Hilferty approximation of the Pearson III frequency factor."""
    if abs(skew) < 1e-9:
        return z
    k = skew / 6.0
    return (2.0 / skew) * ((1.0 + k * z - k * k) ** 3 - 1.0)


def lp3_flow(fit, return_period):
    exceedance = (1.0 / return_period) / fit.get("keptFraction", 1.0)
    if exceedance >= 1.0:
        return fit.get("lowOutlierThreshold", 0.0)
    z = normal_quantile(1.0 - exceedance)
    return 10 ** (fit["meanLog10"] + frequency_factor(z, fit["skew"]) * fit["sdLog10"])


def lp3_return_period(fit, flow):
    """Invert lp3_flow by bisection on the standard normal deviate."""
    target = math.log10(flow)
    lo, hi = -8.0, 8.0
    f = lambda z: fit["meanLog10"] + frequency_factor(z, fit["skew"]) * fit["sdLog10"] - target
    if f(lo) > 0:
        return 1.0
    if f(hi) < 0:
        return float("inf")
    for _ in range(100):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if f(mid) < 0 else (lo, mid)
    exceedance = (1.0 - NormalDist().cdf((lo + hi) / 2)) * fit.get("keptFraction", 1.0)
    return 1.0 / exceedance


def fit_lognormal(values):
    logs = np.log(np.asarray(values, float))
    return {
        "model": "lognormal",
        "mu": float(logs.mean()),
        "sigma": float(logs.std(ddof=1)),
        "n": int(logs.size),
    }


def lognormal_cdf(x, mu, sigma):
    return normal_cdf((np.log(np.asarray(x, float)) - mu) / sigma)


def ks_statistic(sorted_values, cdf_values):
    n = len(sorted_values)
    i = np.arange(1, n + 1)
    return float(max(np.max(i / n - cdf_values), np.max(cdf_values - (i - 1) / n)))


def nb_logpmf(counts, r, p):
    counts = np.asarray(counts, float)
    lg = np.vectorize(math.lgamma)
    return lg(counts + r) - math.lgamma(r) - lg(counts + 1) + r * math.log(p) + counts * math.log1p(-p)


def fit_negative_binomial(counts, method="mle", cap=None):
    """Negative binomial claim-count model; p = r / (r + mean) keeps the mean exact."""
    counts = np.asarray(counts, float)
    mean, var = float(counts.mean()), float(counts.var(ddof=1))
    if var <= mean:
        return {"model": "poisson", "lambda": mean, "mean": mean, "variance": var, "cap": cap}
    if method == "moments":
        r = mean * mean / (var - mean)
    elif method == "mle":
        loglik = lambda r: float(nb_logpmf(counts, r, r / (r + mean)).sum())
        grid = np.logspace(-3, 3, 601)
        best = max(grid, key=loglik)
        lo, hi = best / 1.03, best * 1.03
        for _ in range(80):  # golden-section refinement of the profile likelihood
            a = hi - (hi - lo) / 1.618
            b = lo + (hi - lo) / 1.618
            lo, hi = (lo, b) if loglik(a) > loglik(b) else (a, hi)
        r = (lo + hi) / 2
    else:
        raise ValueError(method)
    p = r / (r + mean)
    return {
        "model": "negative-binomial",
        "method": method,
        "r": float(r),
        "p": float(p),
        "mean": mean,
        "variance": var,
        "logLikelihood": float(nb_logpmf(counts, r, p).sum()),
        "cap": cap,
    }


def fit_zero_inflated_lognormal(counts, cap):
    """Claim counts: no claims with probability p0, otherwise log(count) is normal."""
    counts = np.asarray(counts, float)
    positive = np.sort(counts[counts > 0])
    if positive.size < 3:
        raise ValueError("Need at least 3 years with claims")
    logs = np.log(positive)
    mu, sigma = float(logs.mean()), float(logs.std(ddof=1))
    return {
        "model": "zero-inflated-lognormal",
        "p0": float(np.mean(counts == 0)),
        "mu": mu,
        "sigma": sigma,
        "cap": int(cap),
        "ksStatistic": ks_statistic(logs, normal_cdf((logs - mu) / sigma)),
    }


COUNT_BINS = [("No claims", 0, 0), ("1-9 claims", 1, 9), ("10-99 claims", 10, 99), ("100+ claims", 100, None)]


def count_bin_probabilities(fit):
    """Probability that a year's claim count falls in each of COUNT_BINS."""
    n = np.arange(0, 100)
    if fit["model"] == "zero-inflated-lognormal":
        cdf = lambda x: normal_cdf((np.log(x) - fit["mu"]) / fit["sigma"])
        pmf = (1 - fit["p0"]) * (cdf(n + 0.5) - cdf(np.maximum(n - 0.5, 1e-300)))
        pmf[0] = fit["p0"]  # a claim year always has at least one claim after rounding
        pmf[1] += (1 - fit["p0"]) * float(cdf(np.array([0.5]))[0])
    elif fit["model"] == "poisson":
        lg = np.vectorize(math.lgamma)
        pmf = np.exp(n * math.log(fit["lambda"]) - fit["lambda"] - lg(n + 1))
    else:
        pmf = np.exp(nb_logpmf(n, fit["r"], fit["p"]))
    out = []
    for _, lo, hi in COUNT_BINS:
        out.append(float(1 - pmf.sum()) if hi is None else float(pmf[lo : hi + 1].sum()))
    return out


def spearman(x, y):
    def ranks(values):
        values = np.asarray(values, float)
        order = values.argsort(kind="mergesort")
        r = np.empty(len(values))
        r[order] = np.arange(1, len(values) + 1)
        for v in np.unique(values):  # average ranks for ties
            tie = values == v
            r[tie] = r[tie].mean()
        return r

    rx, ry = ranks(x), ranks(y)
    return float(np.corrcoef(rx, ry)[0, 1])


# ------------------------------------------------------------- simulation


def draw_counts(rng, frequency, size):
    model = frequency["model"]
    if model == "zero-inflated-lognormal":
        n = np.rint(np.exp(rng.normal(frequency["mu"], frequency["sigma"], size)))
        n = np.maximum(n, 1).astype(np.int64)
        n[rng.random(size) < frequency["p0"]] = 0
    elif model == "poisson":
        n = rng.poisson(frequency["lambda"], size)
    else:
        n = rng.negative_binomial(frequency["r"], frequency["p"], size)
    if frequency.get("cap"):
        n = np.minimum(n, frequency["cap"])
    return n


def analog_severity(annual, neighbors=ANALOG_NEIGHBORS):
    """Claim pools for analog-year sampling.

    Historical loss years are sorted by log(claim count). A simulated year with
    N claims draws its claim sizes from the claims of the `neighbors` historical
    years whose claim counts are closest to N, so big simulated years borrow
    claim sizes from big real years.
    """
    years = sorted(
        (a for a in annual if a["claims"] > 0), key=lambda a: (a["claims"], a["waterYear"])
    )
    log_counts = np.log([a["claims"] for a in years])
    pools = []
    for i in range(len(years)):
        nearest = np.argsort(np.abs(log_counts - log_counts[i]), kind="mergesort")[:neighbors]
        pools.append(np.concatenate([np.asarray(years[j]["claimAmounts"], float) for j in nearest]))
    return {"model": "analog-years", "logCounts": log_counts, "pools": pools}


def nearest_index(sorted_values, targets):
    pick = np.clip(np.searchsorted(sorted_values, targets), 0, len(sorted_values) - 1)
    left = np.clip(pick - 1, 0, len(sorted_values) - 1)
    closer = np.abs(sorted_values[left] - targets) <= np.abs(sorted_values[pick] - targets)
    return np.where(closer, left, pick)


def total_by_year(n, amounts):
    return np.bincount(np.repeat(np.arange(len(n)), n), weights=amounts, minlength=len(n))


def simulate_annual_losses(rng, years, frequency, severity, chunk=20_000):
    """Collective risk model: each simulated year, S = X1 + ... + XN."""
    out = np.empty(years)
    for start in range(0, years, chunk):
        size = min(chunk, years - start)
        n = draw_counts(rng, frequency, size)
        model = severity["model"]
        if model == "analog-years":
            losses = np.zeros(size)
            claim_years = np.nonzero(n)[0]
            pool = nearest_index(severity["logCounts"], np.log(n[claim_years]))
            for p in np.unique(pool):
                rows = claim_years[pool == p]
                draws = rng.choice(severity["pools"][p], int(n[rows].sum()))
                losses[rows] = total_by_year(n[rows], draws)
            out[start : start + size] = losses
            continue
        if model == "empirical":
            draws = rng.choice(np.asarray(severity["values"], float), int(n.sum()))
        else:
            draws = rng.lognormal(severity["mu"], severity["sigma"], int(n.sum()))
            draws = np.minimum(draws, severity.get("cap", LOGNORMAL_CLAIM_CAP))
        out[start : start + size] = total_by_year(n, draws)
    return out


def value_at_risk(losses, level):
    return float(np.quantile(losses, level))


def tail_value_at_risk(losses, level):
    """Average loss in the worst (1 - level) share of years."""
    s = np.sort(np.asarray(losses, float))
    k = max(1, int(math.ceil(round((1 - level) * len(s), 9))))  # avoid 5.0000000001 -> 6
    return float(s[-k:].mean())


def risk_metrics(losses):
    return {
        "expectedAnnualLoss": float(np.mean(losses)),
        "standardDeviation": float(np.std(losses)),
        "probabilityOfLossYear": float(np.mean(losses > 0)),
        "var95": value_at_risk(losses, 0.95),
        "var99": value_at_risk(losses, 0.99),
        "var995": value_at_risk(losses, 0.995),
        "tvar95": tail_value_at_risk(losses, 0.95),
        "tvar99": tail_value_at_risk(losses, 0.99),
    }


def empirical_return_periods(values):
    """Weibull plotting position: the k-th largest of n years recurs every (n+1)/k years."""
    ordered = sorted(values, reverse=True)
    n = len(ordered)
    return [(round((n + 1) / (k + 1), 3), v) for k, v in enumerate(ordered)]


def horizon_metrics(annual, horizon, return_100):
    paths = annual[: (len(annual) // horizon) * horizon].reshape(-1, horizon)
    totals = paths.sum(axis=1)
    worst = paths.max(axis=1)
    return {
        "years": horizon,
        "paths": int(paths.shape[0]),
        "meanTotal": float(totals.mean()),
        "p95Total": float(np.quantile(totals, 0.95)),
        "p99Total": float(np.quantile(totals, 0.99)),
        "medianWorstYear": float(np.median(worst)),
        "probabilityAtLeastOne100YearLoss": float(np.mean(worst >= return_100)),
    }


def parametric_cover(waters, peaks_by_year, losses_by_year, lp3, payout, rng, paths, horizon):
    """A fixed payout whenever the gauge's annual peak reaches its 10-year flow."""
    years = [y for y in waters if y in peaks_by_year]
    peaks = np.array([peaks_by_year[y] for y in years])
    losses = np.array([losses_by_year[y] for y in years])
    trigger_flow = lp3_flow(lp3, TRIGGER_RETURN_PERIOD)
    probability = 1.0 / TRIGGER_RETURN_PERIOD
    premium = probability * payout * (1 + PREMIUM_LOADING)
    triggered = peaks >= trigger_flow
    damaging = losses >= payout
    pick = lambda mask: [int(y) for y, m in zip(years, mask) if m]
    # Bootstrap: resample whole historical years so river and losses stay paired.
    draws = rng.integers(0, len(years), size=(paths, horizon))
    gross = losses[draws]
    net = gross - triggered[draws] * payout + premium
    return {
        "triggerReturnPeriod": TRIGGER_RETURN_PERIOD,
        "triggerFlow": float(trigger_flow),
        "payout": float(payout),
        "expectedPayout": float(probability * payout),
        "premium": float(premium),
        "premiumLoading": PREMIUM_LOADING,
        "years": [int(years[0]), int(years[-1])],
        "yearCount": len(years),
        "spearmanPeakVsLoss": spearman(peaks, losses),
        "observedTriggers": int(triggered.sum()),
        "expectedTriggers": float(probability * len(years)),
        "damagingYears": int(damaging.sum()),
        "hits": pick(triggered & damaging),
        "misses": pick(damaging & ~triggered),
        "falseTriggers": pick(triggered & ~damaging),
        "bootstrap": {
            "paths": paths,
            "grossTvar99": tail_value_at_risk(gross.ravel(), 0.99),
            "netTvar99": tail_value_at_risk(net.ravel(), 0.99),
            "grossP99Total": float(np.quantile(gross.sum(axis=1), 0.99)),
            "netP99Total": float(np.quantile(net.sum(axis=1), 0.99)),
            "grossMeanAnnual": float(gross.mean()),
            "netMeanAnnual": float(net.mean()),
        },
    }


def finite_or_none(value):
    return float(value) if value is not None and math.isfinite(value) else None


def round_money(value):
    return float(round(value / 1000.0) * 1000.0)


def model_region(key, inputs):
    rng = np.random.default_rng([SEED, list(REGIONS).index(key)])
    annual = inputs["annual"]
    years = [a["waterYear"] for a in annual]
    counts = np.array([a["claims"] for a in annual])
    totals = np.array([a["paid"] for a in annual])
    claims = np.sort(np.concatenate([np.asarray(a["claimAmounts"], float) for a in annual]))

    # Frequency: a county cannot file unlimited claims. Cap a year at today's
    # residential policies or twice the worst year on record, whichever is larger.
    cap = max(COUNT_CAP_MULTIPLE * int(counts.max()), int(inputs["takeup"]["resContractsInForce"]))
    frequency = fit_zero_inflated_lognormal(counts, cap)
    nb_mle = fit_negative_binomial(counts, "mle", cap)
    nb_moments = fit_negative_binomial(counts, "moments", cap)
    poisson = {"model": "poisson", "lambda": float(counts.mean())}

    # Severity: analog-year resampling for the simulation, lognormal fit for comparison.
    analog = analog_severity(annual)
    empirical = {"model": "empirical", "values": claims}
    lognormal = fit_lognormal(claims)
    fitted = lognormal_cdf(claims, lognormal["mu"], lognormal["sigma"])
    sev_quantiles = [
        {
            "q": q,
            "observed": float(np.quantile(claims, q)),
            "fitted": float(math.exp(lognormal["mu"] + lognormal["sigma"] * normal_quantile(q))),
        }
        for q in [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]
    ]
    nonzero = counts > 0
    big = counts >= np.median(counts[nonzero])

    simulated = simulate_annual_losses(rng, SIM_PATHS * HORIZON_YEARS, frequency, analog)
    return_losses = {str(t): value_at_risk(simulated, 1 - 1 / t) for t in RETURN_PERIODS}
    curve = [
        {"returnPeriod": t, "loss": value_at_risk(simulated, 1 - 1 / t)}
        for t in CURVE_RETURN_PERIODS
    ]
    ranked = empirical_return_periods(totals)
    ranked_years = [years[i] for i in np.argsort(-totals, kind="mergesort")]
    history = [
        {"waterYear": int(y), "loss": float(v), "returnPeriod": rp}
        for (rp, v), y in zip(ranked, ranked_years)
    ]
    nearest_history = lambda t: min(ranked, key=lambda e: abs(e[0] - t))[1]
    worst = float(totals.max())
    worst_probability = float(np.mean(simulated >= worst))

    sensitivity = []
    variants = [
        ("Zero-inflated lognormal", "Analog years (main model)", frequency, analog),
        ("Zero-inflated lognormal, capped at worst year", "Analog years", {**frequency, "cap": int(counts.max())}, analog),
        ("Zero-inflated lognormal", "All claims, resampled", frequency, empirical),
        ("Zero-inflated lognormal", "Fitted lognormal", frequency, {**lognormal, "cap": LOGNORMAL_CLAIM_CAP}),
        ("Negative binomial (MLE)", "All claims, resampled", nb_mle, empirical),
        ("Negative binomial (moments)", "All claims, resampled", nb_moments, empirical),
    ]
    for count_label, severity_label, count_fit, sev in variants:
        losses = simulate_annual_losses(rng, SENSITIVITY_YEARS, count_fit, sev)
        p_worst = float(np.mean(losses >= worst))
        sensitivity.append(
            {
                "frequency": count_label,
                "severity": severity_label,
                "expectedAnnualLoss": float(losses.mean()),
                "loss100": value_at_risk(losses, 0.99),
                "tvar99": tail_value_at_risk(losses, 0.99),
                "worstYearReturnPeriod": 1 / p_worst if p_worst > 0 else None,
            }
        )

    peaks = inputs["peaks"]
    lp3 = fit_lp3([p["flow"] for p in peaks])
    peaks_by_year = {p["waterYear"]: p["flow"] for p in peaks}
    top_peaks = sorted(peaks, key=lambda p: -p["flow"])[:5]
    payout = round_money(return_losses[str(TRIGGER_RETURN_PERIOD)])
    cover = parametric_cover(
        years,
        peaks_by_year,
        dict(zip(years, totals)),
        lp3,
        payout,
        rng,
        SIM_PATHS,
        HORIZON_YEARS,
    )
    zones = inputs["paidByZone"]
    zone_total = sum(zones.values())

    return {
        "region": key,
        "name": inputs["name"],
        "shortName": REGIONS[key]["shortName"],
        "counties": inputs["counties"],
        "window": [years[0], years[-1]],
        "data": {
            "paidClaims": int(counts.sum()),
            "lossYears": int(nonzero.sum()),
            "totalPaid": float(totals.sum()),
            "largestYear": {
                "waterYear": int(years[int(totals.argmax())]),
                "loss": worst,
                "claims": int(counts[int(totals.argmax())]),
            },
            "sfhaShareOfPaid": zones["sfha"] / zone_total if zone_total else None,
            "meanClaimBigYears": float(totals[big].sum() / counts[big].sum()),
            "meanClaimSmallYears": float(totals[nonzero & ~big].sum() / counts[nonzero & ~big].sum())
            if (nonzero & ~big).any()
            else None,
        },
        "frequency": {
            **frequency,
            "meanCount": float(counts.mean()),
            "dispersionRatio": float(counts.var(ddof=1) / counts.mean()),
            "check": [
                {
                    "label": label,
                    "observed": int(np.sum((counts >= lo) & (counts <= (hi if hi is not None else counts.max())))),
                    "zeroInflatedLognormal": zil * len(counts),
                    "negativeBinomial": nb * len(counts),
                    "poisson": po * len(counts),
                }
                for (label, lo, hi), zil, nb, po in zip(
                    COUNT_BINS,
                    count_bin_probabilities(frequency),
                    count_bin_probabilities(nb_mle),
                    count_bin_probabilities(poisson),
                )
            ],
            "negativeBinomial": nb_mle,
        },
        "severity": {
            "model": analog["model"],
            "neighbors": ANALOG_NEIGHBORS,
            "observedMean": float(claims.mean()),
            "observedMedian": float(np.median(claims)),
            "observedMax": float(claims.max()),
            "countSeverityCorrelation": spearman(counts[nonzero], totals[nonzero] / counts[nonzero]),
            "lognormal": {
                **lognormal,
                "fittedMean": float(math.exp(lognormal["mu"] + lognormal["sigma"] ** 2 / 2)),
                "ksStatistic": ks_statistic(claims, fitted),
                "quantiles": sev_quantiles,
            },
        },
        "simulation": {
            "seed": SEED,
            "years": int(simulated.size),
            "metrics": risk_metrics(simulated),
            "returnPeriodLosses": return_losses,
            "curve": curve,
            "horizon": horizon_metrics(simulated, HORIZON_YEARS, return_losses["100"]),
            "backtest": [
                {"returnPeriod": t, "model": return_losses[str(t)], "history": float(nearest_history(t))}
                for t in (2, 5, 10, 25)
            ],
            "tailCheck": {
                "worstObservedLoss": worst,
                "modelReturnPeriod": 1 / worst_probability if worst_probability > 0 else None,
                "probabilityInRecord": 1 - (1 - worst_probability) ** len(totals),
            },
            "sensitivity": sensitivity,
        },
        "history": {
            "meanAnnualLoss": float(totals.mean()),
            "meanStandardError": float(totals.std(ddof=1) / math.sqrt(len(totals))),
            "ranked": history,
        },
        "hazard": {
            "gauge": {**inputs["gauge"], "label": REGIONS[key]["gaugeLabel"]},
            "lp3": lp3,
            "record": [peaks[0]["waterYear"], peaks[-1]["waterYear"]],
            "missingYears": (peaks[-1]["waterYear"] - peaks[0]["waterYear"] + 1) - len(peaks),
            "flows": {str(t): lp3_flow(lp3, t) for t in RETURN_PERIODS},
            "exceedanceCheck": [
                {
                    "returnPeriod": t,
                    "expected": len(peaks) / t,
                    "observed": int(sum(p["flow"] >= lp3_flow(lp3, t) for p in peaks)),
                }
                for t in (10, 25, 100)
            ],
            "largestPeaks": [
                {**p, "returnPeriod": finite_or_none(lp3_return_period(lp3, p["flow"]))}
                for p in top_peaks
            ],
        },
        "parametric": cover,
        "takeup": inputs["takeup"],
    }


# ------------------------------------------------------------------ fetch


def http_get(url, params=None, tries=5, timeout=180):
    import requests

    for attempt in range(tries):
        try:
            response = requests.get(url, params=params, timeout=timeout)
            response.raise_for_status()
            return response
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(5 * (attempt + 1))


def write_work(name, content):
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / name).write_bytes(content)


def fetch_claims(county):
    rows, skip = [], 0
    while True:
        page = http_get(
            CLAIMS_URL,
            {
                "$filter": f"countyCode eq '{county}'",
                "$select": ",".join(CLAIM_FIELDS),
                "$orderby": "id",
                "$top": 1000,
                "$skip": skip,
            },
        ).json()["NfipClaims"]
        rows += page
        print(f"  county {county}: {len(rows)} claims", flush=True)
        if len(page) < 1000:
            return rows
        skip += 1000


def fetch(keys):
    """Download raw sources into WORK; nothing here is modelled yet."""
    retrieved = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    write_work("cpi.csv", http_get(CPI_URL).content)
    for key in keys:
        region = REGIONS[key]
        print(f"Fetching {key}…", flush=True)
        for county in region["counties"]:
            write_work(f"{key}-claims-{county}.json", json.dumps(fetch_claims(county)).encode())
        takeup = []
        for county in region["counties"]:
            payload = http_get(TAKEUP_URL, {"$filter": f"fipsCode eq '{int(county)}'"})
            takeup += payload.json()["NfipResidentialPenetrationRates"]
        write_work(f"{key}-takeup.json", json.dumps(takeup).encode())
        site = http_get(SITE_URL.format(site=region["gauge"]), {"f": "json"}).content
        write_work(f"{key}-site.json", site)
        features, url = [], PEAKS_URL
        params = {
            "f": "json",
            "monitoring_location_id": f"USGS-{region['gauge']}",
            "parameter_code": "00060",
            "limit": 1000,
        }
        while url:
            page = http_get(url, params).json()
            features += page["features"]
            url = next((l["href"] for l in page.get("links", []) if l.get("rel") == "next"), None)
            params = None
        write_work(f"{key}-peaks.json", json.dumps(features).encode())
    write_work("retrieved.json", json.dumps({"retrievedAt": retrieved}).encode())


def read_work(name):
    path = WORK / name
    if not path.exists():
        raise SystemExit(f"Missing {path.relative_to(ROOT)}; run with --fetch first")
    content = path.read_bytes()
    return content, hashlib.sha256(content).hexdigest()


def prepare(keys):
    """Build each region's committed inputs.json from the downloaded sources."""
    cpi_bytes, cpi_sha = read_work("cpi.csv")
    cpi = annual_cpi(list(csv.reader(io.StringIO(cpi_bytes.decode())))[1:])
    retrieved = json.loads(read_work("retrieved.json")[0])["retrievedAt"]
    for key in keys:
        region = REGIONS[key]
        sources = [{"name": "FRED CPIAUCSL (CPI-U, monthly)", "url": CPI_URL, "sha256": cpi_sha}]
        claims = []
        for county in region["counties"]:
            content, sha = read_work(f"{key}-claims-{county}.json")
            rows = json.loads(content)
            claims += rows
            sources.append(
                {
                    "name": f"OpenFEMA NFIP Redacted Claims v3, county {county}",
                    "url": CLAIMS_URL,
                    "records": len(rows),
                    "sha256": sha,
                }
            )
        takeup_rows = json.loads(read_work(f"{key}-takeup.json")[0])
        if len(takeup_rows) != len(region["counties"]):
            raise ValueError(f"Missing take-up rates for {key}")
        sources.append({"name": "OpenFEMA NFIP Residential Penetration Rates v1", "url": TAKEUP_URL})
        site = json.loads(read_work(f"{key}-site.json")[0])
        peak_bytes, peak_sha = read_work(f"{key}-peaks.json")
        peaks, excluded = systematic_peaks(json.loads(peak_bytes))
        sources.append(
            {
                "name": f"USGS annual peak streamflow, {region['gauge']}",
                "url": f"{PEAKS_URL}?monitoring_location_id=USGS-{region['gauge']}&parameter_code=00060",
                "sha256": peak_sha,
            }
        )
        inputs = {
            "schemaVersion": SCHEMA_VERSION,
            "region": key,
            "name": region["name"],
            "counties": region["counties"],
            "retrievedAt": retrieved,
            "baseYear": BASE_YEAR,
            "cpiBaseYearMonths": cpi[BASE_YEAR]["months"],
            "claimRecords": len(claims),
            **prepare_claims(claims, cpi),
            "gauge": {
                "id": region["gauge"],
                "name": site["properties"]["monitoring_location_name"],
                "url": f"https://waterdata.usgs.gov/monitoring-location/USGS-{region['gauge']}/",
                "excludedHistoricPeaks": excluded,
            },
            "peaks": peaks,
            "takeup": combine_takeup(takeup_rows),
            "sources": sources,
        }
        path = OUT / key / "inputs.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(inputs, separators=(",", ":")) + "\n")
        print(f"wrote {path.relative_to(ROOT)}", flush=True)


# ------------------------------------------------------------------- main


def run_model(keys):
    regions = []
    for key in keys:
        path = OUT / key / "inputs.json"
        inputs = json.loads(path.read_text())
        result = model_region(key, inputs)
        result["inputsSha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        result["retrievedAt"] = inputs["retrievedAt"]
        result["cpiBaseYearMonths"] = inputs["cpiBaseYearMonths"]
        result["sources"] = inputs["sources"]
        regions.append(result)
        m = result["simulation"]["metrics"]
        print(
            f"{key}: EAL ${m['expectedAnnualLoss'] / 1e6:.2f}M, "
            f"1-in-100 ${result['simulation']['returnPeriodLosses']['100'] / 1e6:.2f}M, "
            f"TVaR99 ${m['tvar99'] / 1e6:.2f}M"
        )
    result = {
        "schemaVersion": SCHEMA_VERSION,
        "generatedBy": "scripts/flood_loss_model.py",
        "baseYear": BASE_YEAR,
        "settings": {
            "seed": SEED,
            "simulatedPaths": SIM_PATHS,
            "horizonYears": HORIZON_YEARS,
            "analogNeighbors": ANALOG_NEIGHBORS,
            "countCapMultiple": COUNT_CAP_MULTIPLE,
            "triggerReturnPeriod": TRIGGER_RETURN_PERIOD,
            "premiumLoading": PREMIUM_LOADING,
        },
        "regions": regions,
    }
    out = OUT / "result.json"
    out.write_text(json.dumps(result, indent=1) + "\n")
    print(f"wrote {out.relative_to(ROOT)}")
    summary = OUT / "summary.md"
    summary.write_text(summary_markdown(result))
    print(f"wrote {summary.relative_to(ROOT)}")


def money(value):
    if value is None:
        return "n/a"
    if abs(value) >= 1e9:
        return f"${value / 1e9:.2f}B"
    if abs(value) >= 1e6:
        return f"${value / 1e6:.1f}M"
    return f"${value / 1e3:.0f}k"


def years_text(years):
    return ", ".join(str(y) for y in years) if years else "none"


def summary_markdown(result):
    """Plain-language results table, regenerated with every model run."""
    base = result["baseYear"]
    lines = [
        "# Flood loss model: results",
        "",
        f"Generated by `{result['generatedBy']}`. All losses are NFIP-paid claims in {base} dollars;",
        "they are insured losses, not total flood damage. See `method.md` for how each number is made.",
        "",
        "| | " + " | ".join(r["shortName"] for r in result["regions"]) + " |",
        "|---|" + "---|" * len(result["regions"]),
    ]
    rows = [
        ("Paid claims used", lambda r: f"{r['data']['paidClaims']:,} ({r['window'][0]}–{r['window'][1]})"),
        ("Homes with NFIP flood insurance", lambda r: f"{r['takeup']['rate']:.1%}"),
        ("Expected annual loss (model)", lambda r: money(r["simulation"]["metrics"]["expectedAnnualLoss"])),
        ("Average annual loss (history ± s.e.)",
         lambda r: f"{money(r['history']['meanAnnualLoss'])} ± {money(r['history']['meanStandardError'])}"),
        ("1-in-10-year loss", lambda r: money(r["simulation"]["returnPeriodLosses"]["10"])),
        ("1-in-100-year loss (VaR 99%)", lambda r: money(r["simulation"]["returnPeriodLosses"]["100"])),
        ("Average of worst 1% of years (TVaR 99%)", lambda r: money(r["simulation"]["metrics"]["tvar99"])),
        ("Worst year on record",
         lambda r: f"{money(r['data']['largestYear']['loss'])} (WY{r['data']['largestYear']['waterYear']})"),
        ("…model return period of that year",
         lambda r: "n/a" if r["simulation"]["tailCheck"]["modelReturnPeriod"] is None
         else f"1 in {r['simulation']['tailCheck']['modelReturnPeriod']:.0f}"),
        ("30-year total, 99th percentile", lambda r: money(r["simulation"]["horizon"]["p99Total"])),
        ("River gauge", lambda r: f"{r['hazard']['gauge']['label']} ({r['hazard']['gauge']['id']})"),
        ("Gauge 10-year flow (trigger)", lambda r: f"{r['parametric']['triggerFlow']:,.0f} ft³/s"),
        ("Parametric payout / premium",
         lambda r: f"{money(r['parametric']['payout'])} / {money(r['parametric']['premium'])}"),
        ("Damaging years the trigger caught", lambda r: years_text(r["parametric"]["hits"])),
        ("Damaging years it missed (basis risk)", lambda r: years_text(r["parametric"]["misses"])),
        ("Triggers without a damaging year", lambda r: years_text(r["parametric"]["falseTriggers"])),
    ]
    for label, get in rows:
        lines.append(f"| {label} | " + " | ".join(get(r) for r in result["regions"]) + " |")
    lines += ["", "Regenerate with `npm run research:loss`.", ""]
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--fetch", action="store_true", help="download sources, then prepare")
    parser.add_argument("--prepare", action="store_true", help="rebuild inputs from downloads")
    parser.add_argument("--regions", default=",".join(REGIONS))
    args = parser.parse_args(argv)
    keys = [k.strip() for k in args.regions.split(",") if k.strip()]
    unknown = [k for k in keys if k not in REGIONS]
    if unknown:
        parser.error(f"unknown region(s): {', '.join(unknown)}")
    if args.fetch:
        fetch(keys)
    if args.fetch or args.prepare:
        prepare(keys)
    run_model(keys)


if __name__ == "__main__":
    sys.exit(main())
