import importlib.util
from pathlib import Path
import unittest
import numpy as np
from affine import Affine

spec = importlib.util.spec_from_file_location(
    "pilot", Path(__file__).resolve().parents[1] / "central-valley-pilot.py"
)
pilot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pilot)


class FractionSupportTests(unittest.TestCase):
    def sample(self, raw):
        return pilot.aggregate(
            np.array(raw, dtype="uint8"),
            np.array([[1, 255], [255, 255]], dtype="uint8"),
            Affine(30, 0, 500000, 0, -30, 4300000),
            "EPSG:32610",
            Affine(60, 0, 500000, 0, -60, 4300000),
            "EPSG:32610",
            (1, 1),
        )

    def test_missing_is_not_dry_and_coverage_is_not_renormalized(self):
        coverage, water, permanent = self.sample([[1, 1], [0, 255]])
        self.assertAlmostEqual(float(coverage[0, 0]), 0.75)
        self.assertAlmostEqual(float(water[0, 0]), 2 / 3, places=6)
        self.assertAlmostEqual(float(permanent[0, 0]), 0.25)
        self.assertFalse(bool((coverage >= 0.99)[0, 0]))

    def test_no_observations_never_pass_support_gate(self):
        coverage, water, _ = self.sample([[255, 255], [255, 255]])
        self.assertEqual(float(coverage[0, 0]), 0)
        self.assertTrue(np.isfinite(water).all())

    def test_binary_area_fraction_preserved_on_complete_cell(self):
        coverage, water, _ = self.sample([[1, 0], [0, 0]])
        self.assertEqual(float(coverage[0, 0]), 1)
        self.assertEqual(float(water[0, 0]), 0.25)


class PairingAndReportingTests(unittest.TestCase):
    def interval(self, start, end, url="test"):
        return dict(acquiredAt=start, periodEnd=end, sourceUrl=url)

    def test_previous_day_selected_and_signed_gap_cannot_pass(self):
        sar = self.interval("2026-01-14T02:08:01Z", "2026-01-14T02:08:26Z")
        previous = self.interval(
            "2026-01-13T19:43:58Z", "2026-01-13T23:08:46Z", "previous"
        )
        same = self.interval("2026-01-14T19:54:54Z", "2026-01-14T22:49:51Z", "same")
        self.assertEqual(pilot.select_composite(sar, [same, previous]), previous)
        minimum, maximum = pilot.interval_separation(sar, previous)
        self.assertGreater(minimum, 2.9)
        self.assertGreater(maximum, 6)
        ancient = self.interval("2026-01-10T01:00:00Z", "2026-01-10T02:00:00Z")
        self.assertGreater(pilot.interval_separation(sar, ancient)[0], 96)

    def test_overlapping_intervals_have_zero_minimum_but_not_zero_maximum(self):
        sar = self.interval("2026-01-14T02:00:00Z", "2026-01-14T02:01:00Z")
        daily = self.interval("2026-01-14T00:00:00Z", "2026-01-14T23:59:00Z")
        lo, hi = pilot.interval_separation(sar, daily)
        self.assertEqual(lo, 0)
        self.assertGreater(hi, 21)

    def test_selection_is_order_independent_and_rejects_empty_candidates(self):
        sar = self.interval("2026-01-14T02:00:00Z", "2026-01-14T02:00:00Z")
        a = self.interval("2026-01-14T01:00:00Z", "2026-01-14T01:00:00Z", "a")
        b = self.interval("2026-01-14T03:00:00Z", "2026-01-14T03:00:00Z", "b")
        self.assertEqual(pilot.select_composite(sar, [b, a]), a)
        with self.assertRaises(ValueError):
            pilot.select_composite(sar, [])
        with self.assertRaises(ValueError):
            pilot.interval_separation(
                sar, self.interval("2026-01-14T03:00:00Z", "2026-01-14T01:00:00Z")
            )

    def test_reporting_sensitivity_does_not_change_reported_fractions(self):
        sar = np.array([0.20, 0.40, 0.20, 0.40])
        viirs = np.array([0, 0, 0.30, 0.50])
        stats, distance = pilot.fraction_diagnostics(
            sar, viirs, np.array([True, True, False, False]), np.ones(4, dtype=bool)
        )
        np.testing.assert_allclose(distance, [0, 0.10, 0.10, 0.10])
        self.assertAlmostEqual(stats["naiveMeanAbsoluteFractionDifference"], 0.20)
        self.assertAlmostEqual(stats["clearLandSensitivityMeanDistance"], 0.075)
