"""Run with SIENA_CHECKOUT pointing to the pinned upstream checkout."""

import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
import numpy as np
import rasterio
from rasterio.transform import from_origin

spec = importlib.util.spec_from_file_location(
    "pilot", Path(__file__).resolve().parents[1] / "central-valley-pilot.py"
)
pilot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pilot)


@unittest.skipUnless(
    os.environ.get("SIENA_CHECKOUT"),
    "Set SIENA_CHECKOUT for upstream integration tests",
)
class SienaProcessingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(os.environ["SIENA_CHECKOUT"])
        commit = pilot.subprocess.check_output(
            ["git", "-C", str(root), "rev-parse", "HEAD"], text=True
        ).strip()
        if commit != pilot.SIENA_COMMIT:
            raise ValueError("Tests require the pinned SIENA commit")
        spec = importlib.util.spec_from_file_location(
            "siena_test_utils", root / "utils.py"
        )
        cls.utils = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.utils)

    def raster(self, root, name, data, x=0, y=2, nodata=255):
        path = Path(root) / name
        data = np.array(data, dtype="uint8")
        meta = dict(
            driver="GTiff",
            width=data.shape[1],
            height=data.shape[0],
            count=1,
            dtype="uint8",
            nodata=nodata,
            crs="EPSG:4326",
            transform=from_origin(x, y, 1, 1),
        )
        with rasterio.open(path, "w", **meta) as dst:
            dst.write(data, 1)
        return path, meta

    def test_adjacent_tiles_feed_area_aggregation(self):
        with tempfile.TemporaryDirectory() as root:
            a, meta = self.raster(root, "a.tif", [[1, 0], [0, 0]])
            b, _ = self.raster(root, "b.tif", [[1, 1], [1, 0]], x=2)
            meta["width"] = 4
            raw = pilot.crop_mosaic(self.utils, [a, b], (0, 0, 4, 2), meta)
            np.testing.assert_array_equal(raw, [[1, 0, 1, 1], [0, 0, 1, 0]])
            coverage, fraction, _ = pilot.aggregate(
                raw,
                np.full_like(raw, 255),
                meta["transform"],
                meta["crs"],
                from_origin(0, 2, 2, 2),
                meta["crs"],
                (1, 2),
            )
            np.testing.assert_allclose(coverage, 1)
            np.testing.assert_allclose(fraction, [[0.25, 0.75]])

    def test_scene_edge_padding_is_missing_not_dry(self):
        with tempfile.TemporaryDirectory() as root:
            a, meta = self.raster(root, "a.tif", [[1, 0], [0, 0]])
            meta.update(width=4, transform=from_origin(-1, 2, 1, 1))
            raw = pilot.crop_mosaic(self.utils, [a], (-1, 0, 3, 2), meta)
            np.testing.assert_array_equal(raw, [[255, 1, 0, 255], [255, 0, 0, 255]])
            cov, _, _ = pilot.aggregate(
                raw,
                np.full_like(raw, 255),
                meta["transform"],
                meta["crs"],
                from_origin(-1, 2, 4, 2),
                meta["crs"],
                (1, 1),
            )
            self.assertEqual(float(cov[0, 0]), 0.5)

    def test_nodata_gap_and_first_valid_overlap(self):
        with tempfile.TemporaryDirectory() as root:
            a, meta = self.raster(root, "a.tif", [[1, 255], [0, 255]])
            b, _ = self.raster(root, "b.tif", [[0, 1], [1, 1]])
            raw = pilot.crop_mosaic(self.utils, [a, b], (0, 0, 2, 2), meta)
            np.testing.assert_array_equal(raw, [[1, 1], [0, 1]])
            c, _ = self.raster(root, "c.tif", [[1], [1]], x=3)
            meta["width"] = 4
            gap = pilot.crop_mosaic(self.utils, [a, c], (0, 0, 4, 2), meta)
            np.testing.assert_array_equal(gap[:, 2], 255)

    def test_misaligned_grids_fail_instead_of_silently_resampling(self):
        with tempfile.TemporaryDirectory() as root:
            a, meta = self.raster(root, "a.tif", [[1, 0], [0, 0]])
            b, _ = self.raster(root, "b.tif", [[1, 1], [1, 0]], x=1.5)
            with self.assertRaisesRegex(ValueError, "alignment"):
                pilot.crop_mosaic(self.utils, [a, b], (0, 0, 2, 2), meta)

    def test_categorical_context_reprojection_preserves_classes(self):
        with tempfile.TemporaryDirectory() as root:
            path, meta = self.raster(root, "lcc.tif", [[10, 40], [80, 0]], nodata=0)
            with rasterio.open(path) as src:
                arr = self.utils.reproject_clip_direct(
                    src.read(),
                    src.meta,
                    dict(
                        meta, width=4, height=4, transform=from_origin(0, 2, 0.5, 0.5)
                    ),
                )
            self.assertEqual(set(np.unique(arr)), {0, 10, 40, 80})
            self.assertEqual(int((arr == 0).sum()), 4)
