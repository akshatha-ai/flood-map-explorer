import unittest, sys, datetime as dt, json, tempfile, zipfile
from unittest.mock import Mock, patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from rolling_sources import (
    drive_days,
    window_dates,
    noaa_sources,
    expected_noaa_tiles,
    IncompleteNoaaDay,
)
from importlib.util import spec_from_file_location, module_from_spec

s = spec_from_file_location(
    "rolling", Path(__file__).resolve().parents[1] / "prepare-rolling.py"
)
rolling = module_from_spec(s)
s.loader.exec_module(rolling)


class DiscoveryTests(unittest.TestCase):
    def test_dates_cross_month_and_leap_year(self):
        self.assertEqual(
            window_dates(dt.date(2024, 3, 3)),
            [
                "2024-02-25",
                "2024-02-26",
                "2024-02-27",
                "2024-02-28",
                "2024-02-29",
                "2024-03-01",
                "2024-03-02",
            ],
        )

    def test_public_folder_parses_dates_not_arbitrary_links(self):
        html = '<a href="https://drive.google.com/file/d/abc_123/view?usp=drive_web"><div class="flip-entry-title">2026-09-19.zip</div></a><div class="flip-entry-title">README</div>'
        self.assertEqual(drive_days(html), {"2026-09-19": "abc_123"})

    def test_empty_or_changed_page_fails_closed(self):
        with self.assertRaises(ValueError):
            drive_days("<html>Sign in</html>")

    def test_duplicate_dates_rejected(self):
        def row(i):
            return f'<a href="https://drive.google.com/file/d/{i}/view"><div class="flip-entry-title">2026-09-19.zip</div></a>'

        with self.assertRaises(ValueError):
            drive_days(row("a") + row("b"))

    def test_foreign_download_rejected(self):
        with self.assertRaises(ValueError):
            drive_days(
                '<a href="https://evil.example/file/d/abc/view"><div class="flip-entry-title">2026-09-19.zip</div></a>'
            )

    def test_content_revision_not_only_file_id(self):
        sources = [{"key": "tile.tif", "etag": "a", "bytes": 3}]
        self.assertNotEqual(
            rolling.fingerprint("zip1", sources), rolling.fingerprint("zip2", sources)
        )
        self.assertNotEqual(
            rolling.fingerprint("zip1", sources),
            rolling.fingerprint("zip1", [{"key": "tile.tif", "etag": "b", "bytes": 3}]),
        )


class NoaaCompletenessTests(unittest.TestCase):
    @staticmethod
    def listing(tiles):
        rows = "".join(
            f"<Contents><Key>VIIRS-Flood-1day-{tile}_v2r1_blend_c{revision}.tif</Key>"
            f"<ETag>etag-{revision}</ETag><Size>100</Size></Contents>"
            for tile, revision in tiles
        )
        return (
            "<ListBucketResult xmlns='http://s3.amazonaws.com/doc/2006-03-01/'>"
            "<IsTruncated>false</IsTruncated>" + rows + "</ListBucketResult>"
        ).encode()

    def discover(self, tiles):
        with patch(
            "rolling_sources.requests.get",
            return_value=Mock(content=self.listing(tiles)),
        ):
            return noaa_sources("2026-09-20")

    def test_partial_day_is_not_publishable(self):
        with self.assertRaisesRegex(IncompleteNoaaDay, "1/22"):
            self.discover([("GLB017", "1")])

    def test_duplicate_versions_cannot_fill_missing_tiles(self):
        tiles = sorted(expected_noaa_tiles())
        # Twenty-two files are insufficient when two are versions of one tile.
        with self.assertRaisesRegex(IncompleteNoaaDay, "21/22"):
            self.discover([(t, "1") for t in tiles[:-1]] + [(tiles[0], "2")])

    def test_complete_inventory_uses_latest_version_per_tile(self):
        tiles = sorted(expected_noaa_tiles())
        rows = self.discover([(t, "1") for t in tiles] + [("GLB017", "2")])
        self.assertEqual(len(rows), 22)
        self.assertEqual(sum("GLB017" in r["key"] for r in rows), 1)
        self.assertTrue(
            next(r["key"] for r in rows if "GLB017" in r["key"]).endswith("c2.tif")
        )

    def test_incomplete_revision_keeps_previous_catalog_and_is_pending(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            data = root / "public/data"
            data.mkdir(parents=True)
            previous = {
                "events": [
                    {
                        "id": "us-daily",
                        "dates": [{"date": "2026-09-20", "revision": "old"}],
                    }
                ]
            }
            catalog = data / "catalog.json"
            catalog.write_text(json.dumps(previous))
            with patch.object(rolling, "ROOT", root), patch.object(
                sys,
                "argv",
                [
                    "prepare-rolling.py",
                    "--today",
                    "2026-09-21",
                    "--cache",
                    str(root / "cache"),
                ],
            ), patch.object(
                rolling, "drive_days", return_value={"2026-09-20": "archive"}
            ), patch.object(
                rolling,
                "noaa_sources",
                side_effect=IncompleteNoaaDay(
                    "VIIRS daily composite incomplete: 21/22"
                ),
            ), patch(
                "builtins.print"
            ):
                with self.assertRaisesRegex(RuntimeError, "preserve published catalog"):
                    rolling.main()
            self.assertEqual(json.loads(catalog.read_text()), previous)
            row = next(
                r
                for r in json.loads((data / "update-status.json").read_text())["days"]
                if r["date"] == "2026-09-20"
            )
            self.assertEqual(row["status"], "pending")
            self.assertTrue(row["retainedPrevious"])
            self.assertFalse((data / "national/2026-09-20/manifest.json").exists())

    def test_changed_revision_refreshes_noaa_bytes_left_by_interruption(self):
        national = rolling.national
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            cache = root / "cache"
            cache.mkdir()
            date = "2026-09-20"
            source_name = "SIENA_2classes_RGB_20260920T020801.tif"
            with zipfile.ZipFile(cache / (date + "-archive.zip"), "w") as z:
                z.writestr(source_name, b"sar")
            viirs_name = "VIIRS-Flood-1day-GLB017_v2r1_blend_c1.tif"
            (cache / viirs_name).write_bytes(b"old-noaa")

            def download(url, path, refresh=False):
                if "amazonaws.com" in url and refresh:
                    path.write_bytes(b"new-noaa")

            seen = {}

            def convert(job, out, prefix):
                path, product, url, name = job
                seen[product] = path.read_bytes()
                return product, {"sourceBytes": path.stat().st_size, "bytes": 1}

            args = [
                "build-national-day.py",
                "--date",
                date,
                "--sar-id",
                "archive",
                "--cache",
                str(cache),
                "--output",
                str(root / "out"),
                "--revision",
                "a" * 24,
            ]
            with patch.object(sys, "argv", args), patch.object(
                national, "download", side_effect=download
            ) as fetch, patch.object(
                national, "noaa_sources", return_value=[{"key": viirs_name}]
            ), patch.object(
                national, "convert", side_effect=convert
            ), patch(
                "builtins.print"
            ):
                national.main()
            self.assertEqual(seen["viirs"], b"new-noaa")
            noaa_call = next(
                c for c in fetch.call_args_list if "amazonaws.com" in c.args[0]
            )
            self.assertTrue(noaa_call.kwargs["refresh"])


if __name__ == "__main__":
    unittest.main()
