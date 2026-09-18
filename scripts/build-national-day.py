#!/usr/bin/env python3
"""Reproducible U.S. day package: lossless native-grid COGs plus provenance.
No interpolation, classification changes, invented coverage, or temporal substitution.
Dependencies: scripts/requirements-geo.txt. Network sources are public NOAA and the supplied SIENA archive.
"""

import argparse, concurrent.futures, datetime, hashlib, json, re, time, zipfile
from pathlib import Path
import requests, numpy as np, rasterio
from rasterio.shutil import copy as rio_copy
from rasterio.warp import transform_bounds

ROOT = Path(__file__).resolve().parents[1]
DOMAINS = [[-125, 24, -66, 50], [-180, 51, -129, 72], [172, 51, 180, 54]]


def overlap(a, b):
    return a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def download(url, path):
    if path.exists() and path.stat().st_size > 0:
        return
    for attempt in range(3):
        try:
            with requests.get(url, stream=True, timeout=(20, 120)) as r:
                r.raise_for_status()
                with path.with_suffix(".part").open("wb") as f:
                    for chunk in r.iter_content(1024 * 1024):
                        f.write(chunk)
            path.with_suffix(".part").replace(path)
            return
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def stamp(s):
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}T{s[9:11]}:{s[11:13]}:{s[13:15]}Z"


def convert(job, out):
    source, product, url, name = job
    with rasterio.open(source) as src:
        if (
            src.count != 1
            or src.dtypes[0] != "uint8"
            or src.crs.to_epsg() not in [4326, 3857, *range(32601, 32661)]
        ):
            raise ValueError(f"Unsupported categorical source: {name}")
        bounds = list(
            transform_bounds(src.crs, "EPSG:4326", *src.bounds, densify_pts=41)
        )
        if bounds[0] > bounds[2]:
            bounds = [
                -180,
                bounds[1],
                180,
                bounds[3],
            ]  # antimeridian candidate; exact raster query checks pixels
        if not any(overlap(bounds, d) for d in DOMAINS):
            return None
        target = out / (name + ".tif")
        if not target.exists():
            rio_copy(
                src,
                str(target),
                driver="COG",
                compress="DEFLATE",
                level=9,
                blocksize=256,
                overview_resampling="NEAREST",
                num_threads="2",
                BIGTIFF="IF_SAFER",
            )
        # Verify every full-resolution pixel, not a random sample; retain all class values.
        counts = np.zeros(256, dtype=np.int64)
        with rasterio.open(target) as dst:
            if not (
                src.crs == dst.crs
                and src.transform == dst.transform
                and src.shape == dst.shape
                and src.nodata == dst.nodata
            ):
                raise ValueError(f"Grid or no-data changed: {name}")
            for _, w in dst.block_windows(1):
                a = src.read(1, window=w)
                b = dst.read(1, window=w)
                if not np.array_equal(a, b):
                    raise ValueError(f"Non-lossless conversion: {name}")
                counts += np.bincount(a.ravel(), minlength=256)[:256]
            overview_levels = dst.overviews(1)
        times = re.findall(r"(\d{8}T\d{6})", name)
        if product == "viirs":
            t = re.search(r"_s(\d{8})(\d{6})\d*_e(\d{8})(\d{6})", name)
            times = [t[1] + "T" + t[2], t[3] + "T" + t[4]] if t else []
        row = {
            "kind": "cog",
            "url": f"data/national/{out.name}/{target.name}",
            "bounds": bounds,
            "attribution": (
                "SIENA / Copernicus Sentinel-1"
                if product == "sar"
                else "NOAA/JPSS VIIRS"
            ),
            "crs": src.crs.to_epsg(),
            "sourceUrl": url,
            "sourceFile": Path(source).name,
            "acquiredAt": stamp(times[0]) if times else None,
            "periodEnd": stamp(times[1]) if len(times) > 1 else None,
            "bytes": target.stat().st_size,
            "sourceBytes": Path(source).stat().st_size,
            "sha256": digest(target),
            "sourceSha256": digest(Path(source)),
            "width": src.width,
            "height": src.height,
            "noData": src.nodata,
            "overviews": overview_levels,
            "classCounts": {str(i): int(n) for i, n in enumerate(counts) if n},
            "losslessVerified": True,
        }
    print(
        f'{product} {name}: {row["sourceBytes"]} -> {row["bytes"]} bytes, verified',
        flush=True,
    )
    return product, row


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--date", default="2026-01-14")
    p.add_argument("--sar-id", default="1lUVcNB_ggyA7Sl2m_l342HJOmKEXwfQW")
    p.add_argument("--cache", default="/tmp/floodlens-national")
    p.add_argument("--output", default=str(ROOT / "public/data/national"))
    a = p.parse_args()
    if datetime.date.fromisoformat(a.date).isoformat() != a.date:
        raise ValueError("Invalid date")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", a.sar_id):
        raise ValueError("Invalid Drive file identifier")
    start = time.time()
    cache = Path(a.cache)
    cache.mkdir(parents=True, exist_ok=True)
    out = Path(a.output) / a.date
    out.mkdir(parents=True, exist_ok=True)
    zip_path = cache / (a.date + "-" + a.sar_id + ".zip")
    sar_url = f"https://drive.google.com/file/d/{a.sar_id}/view"
    download(
        f"https://drive.usercontent.google.com/download?id={a.sar_id}&export=download&confirm=t",
        zip_path,
    )
    jobs = []
    with zipfile.ZipFile(zip_path) as archive:
        for n in sorted(archive.namelist()):
            if re.search(r"SIENA_2classes_RGB.*\.tif$", n):
                # Do not extract archive paths: flatten known TIFF entries to avoid ZIP traversal.
                path = cache / Path(n).name
                if a.date.replace("-", "") + "T" not in path.name:
                    raise ValueError(
                        f"SAR archive does not match requested date: {path.name}"
                    )
                path.write_bytes(archive.read(n))
                jobs.append((path, "sar", sar_url, path.stem))
    sar_candidates = len(jobs)
    prefix = "JPSS_Blended_Products/VFM_1day_GLB/TIF/" + a.date.replace("-", "/") + "/"
    r = requests.get(
        "https://noaa-jpss.s3.amazonaws.com/",
        params={"list-type": "2", "prefix": prefix},
        timeout=60,
    )
    r.raise_for_status()
    if "<IsTruncated>true</IsTruncated>" in r.text:
        raise ValueError("NOAA listing requires pagination; refuse incomplete day")
    keys = re.findall("<Key>(.*?)</Key>", r.text)
    footprints = {
        r[0]: r[1:]
        for r in json.loads(
            (ROOT / "scripts/data/viirs-tile-footprints.json").read_text()
        )
    }
    selected = {}
    for key in keys:
        m = re.search(r"-(GLB\d{3})_", key)
        if (
            m
            and key.endswith(".tif")
            and any(overlap(footprints[m[1]], d) for d in DOMAINS)
        ):
            selected[m[1]] = max(
                key, selected.get(m[1], "")
            )  # latest provider processing version, one product per tile

    def get_viirs(key):
        url = "https://noaa-jpss.s3.amazonaws.com/" + key
        path = cache / key.split("/")[-1]
        download(url, path)
        return path, "viirs", url, path.stem

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs.extend(pool.map(get_viirs, selected.values()))
    rows = {"sar": [], "viirs": []}
    for job in jobs:
        result = convert(job, out)
        if result:
            rows[result[0]].append(result[1])
    if not all(rows.values()):
        raise ValueError("Missing product: refuse complete-day manifest")
    stats = {
        product: {
            "scenes": len(layers),
            "sourceBytes": sum(l["sourceBytes"] for l in layers),
            "cogBytes": sum(l["bytes"] for l in layers),
        }
        for product, layers in rows.items()
    }
    payload = {
        "schemaVersion": 1,
        "date": a.date,
        "domains": DOMAINS,
        "sources": rows,
        "statistics": stats,
        "sarArchiveScenes": sar_candidates,
        "sarArchiveBytes": zip_path.stat().st_size,
        "sarArchiveSha256": digest(zip_path),
        "noaaListingCount": len(keys),
        "noaaSelectedTiles": sorted(selected),
        "processingSeconds": round(time.time() - start, 2),
        "method": "Native CRS and native class values; DEFLATE COG, 256px blocks, nearest-neighbor overviews; every full-resolution pixel verified equal. Full intersecting source tiles retained; boundaries are not a U.S. land mask.",
    }
    tmp = out / "manifest.tmp"
    tmp.write_text(json.dumps(payload, indent=2) + "\n")
    tmp.replace(out / "manifest.json")
    print(json.dumps(stats), flush=True)


if __name__ == "__main__":
    main()
