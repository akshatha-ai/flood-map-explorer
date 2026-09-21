"""Public source discovery. No browser session, OAuth token, or API key required."""

import datetime as dt
import json
import re
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
import requests

FOLDER = "1FOCIJxbiSSTJyViNOcZHk8pth8aN6kRA"
BASE = "https://noaa-jpss.s3.amazonaws.com/"
DOMAINS = [[-125, 24, -66, 50], [-180, 51, -129, 72], [172, 51, 180, 54]]


class IncompleteNoaaDay(ValueError):
    """The provider has not posted the complete study-domain tile inventory."""


def expected_noaa_tiles():
    footprints = json.loads(
        (Path(__file__).parent / "data/viirs-tile-footprints.json").read_text()
    )
    return {
        name
        for name, *b in footprints
        if any(
            b[0] < d[2] and b[2] > d[0] and b[1] < d[3] and b[3] > d[1] for d in DOMAINS
        )
    }


class FolderParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.href = None
        self.title = False
        self.rows = {}
        self.text = ""

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a":
            self.href = a.get("href")
        if tag == "div" and a.get("class") == "flip-entry-title":
            self.title = True
            self.text = ""

    def handle_data(self, text):
        if self.title:
            self.text += text

    def handle_endtag(self, tag):
        if tag == "div" and self.title:
            self.title = False
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}\.zip", self.text):
                date = self.text[:10]
                dt.date.fromisoformat(date)
                u = urlparse(self.href or "")
                m = re.fullmatch(r"/file/d/([A-Za-z0-9_-]+)/view", u.path)
                if u.scheme != "https" or u.hostname != "drive.google.com" or not m:
                    raise ValueError("Unexpected Drive archive link")
                if date in self.rows and self.rows[date] != m[1]:
                    raise ValueError("Ambiguous duplicate day: " + date)
                self.rows[date] = m[1]
        if tag == "a":
            self.href = None


def drive_days(html=None):
    if html is None:
        r = requests.get(
            "https://drive.google.com/embeddedfolderview",
            params={"id": FOLDER},
            timeout=60,
        )
        r.raise_for_status()
        html = r.text
    p = FolderParser()
    p.feed(html)
    if not p.rows:
        raise ValueError(
            "Drive discovery returned no dated archives; page format or access changed"
        )
    return p.rows


def window_dates(today, days=7):
    # Completed UTC days: today's daily composite is not complete yet.
    return [(today - dt.timedelta(days=i)).isoformat() for i in range(days, 0, -1)]


def noaa_sources(date):
    prefix = "JPSS_Blended_Products/VFM_1day_GLB/TIF/" + date.replace("-", "/") + "/"
    footprints = dict(
        (r[0], r[1:])
        for r in json.loads(
            (Path(__file__).parent / "data/viirs-tile-footprints.json").read_text()
        )
    )
    expected = expected_noaa_tiles()
    ns = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}
    token = None
    selected = {}
    visited = set()
    while True:
        params = {"list-type": "2", "prefix": prefix}
        if token:
            params["continuation-token"] = token
        r = requests.get(BASE, params=params, timeout=60)
        r.raise_for_status()
        root = ET.fromstring(r.content)
        for item in root.findall("s:Contents", ns):
            key = item.findtext("s:Key", namespaces=ns)
            m = re.search(r"-(GLB\d{3})_", key or "")
            if not m or not key.endswith(".tif"):
                continue
            if m[1] not in footprints:
                raise ValueError("Unknown NOAA tile " + m[1])
            b = footprints[m[1]]
            if not any(
                b[0] < d[2] and b[2] > d[0] and b[1] < d[3] and b[3] > d[1]
                for d in DOMAINS
            ):
                continue
            row = {
                "key": key,
                "etag": item.findtext("s:ETag", namespaces=ns),
                "bytes": int(item.findtext("s:Size", namespaces=ns)),
            }
            if key > selected.get(m[1], {}).get("key", ""):
                selected[m[1]] = row
        if root.findtext("s:IsTruncated", namespaces=ns) != "true":
            break
        token = root.findtext("s:NextContinuationToken", namespaces=ns)
        if not token or token in visited:
            raise ValueError("Incomplete NOAA pagination")
        visited.add(token)
    missing = expected - selected.keys()
    if missing:
        raise IncompleteNoaaDay(
            f"VIIRS daily composite incomplete: {len(selected)}/{len(expected)} "
            "required tiles available; awaiting " + ", ".join(sorted(missing))
        )
    return [selected[k] for k in sorted(selected)]
