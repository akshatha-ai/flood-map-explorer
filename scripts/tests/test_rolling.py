import unittest, sys, datetime as dt
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from rolling_sources import drive_days, window_dates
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


if __name__ == "__main__":
    unittest.main()
