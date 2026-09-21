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
