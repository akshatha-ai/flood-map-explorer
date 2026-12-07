import math
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import flood_loss_model as m


class DataPrepTests(unittest.TestCase):
    def test_water_year_starts_in_october(self):
        self.assertEqual(m.water_year("1996-12-31T00:00:00.000Z"), 1997)
        self.assertEqual(m.water_year("1997-09-30T00:00:00.000Z"), 1997)
        self.assertEqual(m.water_year("1997-10-01T00:00:00.000Z"), 1998)

    def test_cpi_skips_unpublished_months(self):
        cpi = m.annual_cpi([("2025-09-01", "100"), ("2025-10-01", ""), ("2025-11-01", "110")])
        self.assertEqual(cpi[2025], {"mean": 105.0, "months": 2})

    def test_claims_are_inflated_totalled_and_windowed(self):
        cpi = {1989: {"mean": 50.0, "months": 12}, 1990: {"mean": 50.0, "months": 12},
               2025: {"mean": 100.0, "months": 11}}
        records = [
            {"dateOfLoss": "1989-12-01", "amountPaidOnBuildingClaim": 1000,
             "amountPaidOnContentsClaim": 500, "ratedFloodZone": "AE"},
            {"dateOfLoss": "1990-02-01", "amountPaidOnBuildingClaim": 0, "ratedFloodZone": "X"},
            {"dateOfLoss": "1990-03-01", "amountPaidOnBuildingClaim": 100, "ratedFloodZone": "X"},
            {"dateOfLoss": "1978-03-01", "amountPaidOnBuildingClaim": 100},
        ]
        out = m.prepare_claims(records, cpi, first=1990, last=1991)
        self.assertEqual(
            out["annual"][0],
            {"waterYear": 1990, "claims": 2, "paid": 3200.0, "claimAmounts": [200, 3000]},
        )
        self.assertEqual(out["annual"][1]["claims"], 0)
        self.assertEqual(out["skipped"], {"unpaid": 1, "outsideWindow": 1})
        self.assertEqual(out["paidByZone"]["sfha"], 3000.0)

    def test_historic_peaks_are_excluded(self):
        feature = lambda wy, v, q=None, p="00060": {
            "properties": {"water_year": wy, "value": v, "qualifier": q, "parameter_code": p}
        }
        peaks, excluded = m.systematic_peaks(
            [feature(1907, "71000", ["ESTIMATED", "HISTORIC"]), feature(1950, "100"),
             feature(1951, "9", p="00065"), feature(1951, "300"), feature(1951, "")]
        )
        self.assertEqual(peaks, [{"waterYear": 1950, "flow": 100.0}, {"waterYear": 1951, "flow": 300.0}])
        self.assertEqual(excluded, 1)

    def test_takeup_combines_counties(self):
        row = lambda a, b, c, d, date: {
            "resContractsInForce": a, "totalResStructures": b,
            "resContractsInForceSfha": c, "totalResStructuresSfha": d, "asOfDate": date,
        }
        t = m.combine_takeup([row(10, 100, 8, 10, "2026-11-18"), row(30, 300, 2, 10, "2026-11-01")])
        self.assertAlmostEqual(t["rate"], 0.1)
        self.assertAlmostEqual(t["rateSfha"], 0.5)
        self.assertAlmostEqual(t["rateOutsideSfha"], 30 / 380)
        self.assertEqual(t["asOfDate"], "2026-11-18")


class StatisticsTests(unittest.TestCase):
    def test_frequency_factor_matches_pearson_iii(self):
        # Reference values: scipy.stats.pearson3.ppf(q, skew).
        reference = {-0.4: [0.0665, 1.2311, 2.0293], 0.3: [-0.0499, 1.3094, 2.5442],
                     0.8: [-0.132, 1.3364, 2.891]}
        for skew, values in reference.items():
            for q, expected in zip([0.5, 0.9, 0.99], values):
                got = m.frequency_factor(m.normal_quantile(q), skew)
                self.assertAlmostEqual(got, expected, delta=0.02, msg=(skew, q))
        self.assertAlmostEqual(m.frequency_factor(1.2816, 0.0), 1.2816)

    def test_grubbs_beck_matches_bulletin_17b_table(self):
        self.assertAlmostEqual(m.grubbs_beck_k(10), 2.036, delta=0.002)
        self.assertAlmostEqual(m.grubbs_beck_k(100), 3.017, delta=0.002)

    def test_low_outliers_are_screened_with_conditional_probability(self):
        rng = np.random.default_rng(7)
        flows = list(10 ** rng.normal(4, 0.2, 98)) + [10.0, 20.0]  # two drought years
        fit = m.fit_lp3(flows)
        self.assertEqual(fit["lowOutliers"], 2)
        self.assertAlmostEqual(fit["keptFraction"], 0.98)
        self.assertGreater(fit["skew"], -0.5)  # the drought years no longer drag the skew down
        for t in [5, 10, 100]:
            self.assertAlmostEqual(m.lp3_return_period(fit, m.lp3_flow(fit, t)), t, delta=t * 1e-6)

    def test_lp3_round_trip(self):
        rng = np.random.default_rng(1)
        fit = m.fit_lp3(10 ** rng.normal(4, 0.3, 80))
        for t in [2, 10, 100]:
            self.assertAlmostEqual(m.lp3_return_period(fit, m.lp3_flow(fit, t)), t, delta=t * 1e-6)

    def test_lognormal_fit_and_ks(self):
        rng = np.random.default_rng(2)
        x = np.sort(rng.lognormal(9, 1.5, 4000))
        fit = m.fit_lognormal(x)
        self.assertAlmostEqual(fit["mu"], 9, delta=0.1)
        self.assertAlmostEqual(fit["sigma"], 1.5, delta=0.1)
        self.assertLess(m.ks_statistic(x, m.lognormal_cdf(x, fit["mu"], fit["sigma"])), 0.03)

    def test_negative_binomial_fits(self):
        rng = np.random.default_rng(3)
        counts = rng.negative_binomial(0.5, 0.5 / (0.5 + 40), 3000)
        mom = m.fit_negative_binomial(counts, "moments")
        mle = m.fit_negative_binomial(counts, "mle")
        self.assertAlmostEqual(mle["r"], 0.5, delta=0.05)
        self.assertGreaterEqual(mle["logLikelihood"], mom["logLikelihood"] - 1e-6)
        for fit in (mom, mle):
            self.assertAlmostEqual(fit["r"] * (1 - fit["p"]) / fit["p"], counts.mean(), places=6)
        self.assertEqual(m.fit_negative_binomial([3, 3, 3, 3])["model"], "poisson")
        bins = m.count_bin_probabilities(mle)
        self.assertAlmostEqual(bins[0], mle["p"] ** mle["r"], places=9)
        self.assertAlmostEqual(sum(bins), 1.0, places=9)

    def test_zero_inflated_lognormal_counts(self):
        counts = [0, 0, 1, 3, 10, 30, 100, 300, 1000, 0]
        fit = m.fit_zero_inflated_lognormal(counts, cap=500)
        self.assertAlmostEqual(fit["p0"], 0.3)
        logs = np.log([1, 3, 10, 30, 100, 300, 1000])
        self.assertAlmostEqual(fit["mu"], logs.mean())
        self.assertAlmostEqual(fit["sigma"], logs.std(ddof=1))
        bins = m.count_bin_probabilities(fit)
        self.assertAlmostEqual(bins[0], 0.3)
        self.assertAlmostEqual(sum(bins), 1.0, places=9)
        n = m.draw_counts(np.random.default_rng(9), fit, 200_000)
        self.assertLessEqual(n.max(), 500)
        self.assertAlmostEqual(np.mean(n == 0), 0.3, delta=0.005)
        self.assertAlmostEqual(np.mean((n >= 100)), bins[3], delta=0.01)

    def test_spearman_handles_ties(self):
        self.assertAlmostEqual(m.spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1.0)
        self.assertAlmostEqual(m.spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1.0)
        self.assertTrue(math.isfinite(m.spearman([0, 0, 1, 2], [0, 0, 5, 1])))


class SimulationTests(unittest.TestCase):
    def test_tail_metrics(self):
        losses = np.arange(1, 101, dtype=float)  # 1..100
        self.assertAlmostEqual(m.tail_value_at_risk(losses, 0.95), np.mean(np.arange(96, 101)))
        self.assertAlmostEqual(m.tail_value_at_risk(losses, 0.99), 100.0)
        self.assertGreaterEqual(m.value_at_risk(losses, 0.99), 99.0)

    def test_collective_risk_mean_is_frequency_times_severity(self):
        freq = {"model": "negative-binomial", "r": 0.8, "p": 0.8 / (0.8 + 20)}
        sev = {"model": "lognormal", "mu": 8.0, "sigma": 1.0, "cap": 1e12}
        losses = m.simulate_annual_losses(np.random.default_rng(4), 200_000, freq, sev)
        expected = 20 * math.exp(8.0 + 0.5)
        self.assertAlmostEqual(losses.mean() / expected, 1.0, delta=0.02)

    def test_empirical_severity_resamples_real_claims(self):
        values = np.array([100.0, 1000.0, 10000.0])
        freq = {"model": "poisson", "lambda": 3.0}
        sev = {"model": "empirical", "values": values}
        losses = m.simulate_annual_losses(np.random.default_rng(8), 100_000, freq, sev)
        self.assertAlmostEqual(losses.mean() / (3 * values.mean()), 1.0, delta=0.02)

    def test_analog_years_give_big_years_big_claims(self):
        annual = [{"waterYear": 2000 + i, "claims": 1, "claimAmounts": [10]} for i in range(5)]
        annual += [{"waterYear": 2010 + i, "claims": 1000, "claimAmounts": [1000] * 1000} for i in range(5)]
        annual += [{"waterYear": 2020, "claims": 0, "claimAmounts": []}]
        analog = m.analog_severity(annual, neighbors=5)
        self.assertEqual(len(analog["pools"]), 10)
        self.assertEqual(set(analog["pools"][0]), {10.0})
        self.assertEqual(set(analog["pools"][-1]), {1000.0})
        small = m.simulate_annual_losses(np.random.default_rng(10), 200, {"model": "poisson", "lambda": 2.0}, analog)
        self.assertTrue(set(np.unique(small)) <= {0.0, 10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0, 80.0})
        big = m.simulate_annual_losses(
            np.random.default_rng(10), 50, {"model": "poisson", "lambda": 900.0}, analog
        )
        self.assertTrue(np.all(big % 1000 == 0))
        np.testing.assert_array_equal(m.nearest_index(np.array([0.0, 2.0, 5.0]), np.array([0.9, 1.1, 9.0])), [0, 1, 2])

    def test_simulation_is_reproducible_and_capped(self):
        freq = {"model": "poisson", "lambda": 5.0, "cap": 3}
        sev = {"model": "lognormal", "mu": 12.0, "sigma": 2.0, "cap": 1e6}
        a = m.simulate_annual_losses(np.random.default_rng(5), 1000, freq, sev, chunk=300)
        b = m.simulate_annual_losses(np.random.default_rng(5), 1000, freq, sev, chunk=300)
        np.testing.assert_array_equal(a, b)
        self.assertLessEqual(a.max(), 3e6)  # at most 3 claims of $1M each

    def test_empirical_return_periods(self):
        rps = m.empirical_return_periods([5.0, 1.0, 3.0])
        self.assertEqual(rps, [(4.0, 5.0), (2.0, 3.0), (1.333, 1.0)])

    def test_parametric_cover_counts_basis_risk(self):
        lp3 = {"meanLog10": 3.0, "sdLog10": 0.2, "skew": 0.0}
        trigger = m.lp3_flow(lp3, 10)
        years = [2000, 2001, 2002, 2003]
        peaks = {2000: trigger * 1.1, 2001: trigger * 0.5, 2002: trigger * 2, 2003: trigger * 0.1}
        losses = {2000: 50.0, 2001: 500.0, 2002: 400.0, 2003: 0.0}
        out = m.parametric_cover(years, peaks, losses, lp3, 100.0, np.random.default_rng(6), 50, 30)
        self.assertEqual(out["hits"], [2002])
        self.assertEqual(out["misses"], [2001])
        self.assertEqual(out["falseTriggers"], [2000])
        self.assertAlmostEqual(out["premium"], 0.1 * 100 * (1 + m.PREMIUM_LOADING))
        self.assertAlmostEqual(out["expectedTriggers"], 0.4)


if __name__ == "__main__":
    unittest.main()
