#!/usr/bin/env python3
"""Small, reproducible feasibility experiment; disagreement is not accuracy.
Use an existing FloodLens checkout and a pinned SIENA checkout. No detector runs.
"""

import argparse, csv, hashlib, importlib.util, json, math, subprocess, zipfile
from pathlib import Path
import numpy as np
import requests
import rasterio
from rasterio.warp import transform_bounds, reproject, Resampling
from rasterio.windows import from_bounds, Window, bounds as window_bounds

ROOT = Path(__file__).resolve().parents[1]
SIENA_COMMIT = "2efb16c7149b022608578429275e311c6cda7764"
AOI = [-121.80, 38.50, -121.45, 38.85]
ARCHIVE_ID = "1lUVcNB_ggyA7Sl2m_l342HJOmKEXwfQW"
SCENE = "S1A_IW_GRDH_1SDV_20260114T020801_20260114T020826_062757_07DEBC_ECD4_sigma0_vv_30m.tif"
INDEX_URL = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v100/2020/esa_worldcover_2020_grid.geojson"


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def aggregate(
    raw, reference, src_transform, src_crs, dst_transform, dst_crs, out_shape
):
    """Average binary masks; nodata contributes zero coverage, never dry evidence.
    Read a boundless padded source rectangle covering ALL target cells before use.
    GDAL's weighted average is a feasibility approximation, not exact geodesic overlap.
    """
    valid = np.isin(raw, [0, 1])
    result = []
    for mask in [valid, (raw == 1) & valid, reference == 1]:
        dest = np.zeros(out_shape, dtype="float32")
        reproject(
            mask.astype("float32"),
            dest,
            src_transform=src_transform,
            src_crs=src_crs,
            dst_transform=dst_transform,
            dst_crs=dst_crs,
            resampling=Resampling.average,
            src_nodata=None,
            dst_nodata=0,
        )
        result.append(dest)
    coverage, wet, permanent = result
    fraction = np.divide(wet, coverage, out=np.zeros_like(wet), where=coverage > 0)
    return coverage, fraction, permanent


def main():
    from shapely.geometry import box, shape

    p = argparse.ArgumentParser()
    p.add_argument("--archive", default="/tmp/floodlens-national/2026-01-14.zip")
    p.add_argument("--siena", required=True)
    p.add_argument("--output", default=str(ROOT / "public/research/central-valley"))
    a = p.parse_args()
    out = Path(a.output)
    out.mkdir(parents=True, exist_ok=True)
    upstream = Path(a.siena).resolve()
    commit = subprocess.check_output(
        ["git", "-C", str(upstream), "rev-parse", "HEAD"], text=True
    ).strip()
    if commit != SIENA_COMMIT:
        raise ValueError("Use the documented SIENA commit")
    if subprocess.check_output(
        ["git", "-C", str(upstream), "status", "--porcelain", "--untracked-files=no"],
        text=True,
    ).strip():
        raise ValueError("SIENA checkout must have no tracked modifications")
    spec = importlib.util.spec_from_file_location("siena_utils", upstream / "utils.py")
    utils = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(utils)
    manifest = json.loads(
        (ROOT / "public/data/national/2026-01-14/manifest.json").read_text()
    )
    if sha(a.archive) != manifest["sarArchiveSha256"]:
        raise ValueError("SIENA archive checksum differs")
    sar_meta = next(
        s for s in manifest["sources"]["sar"] if s["sourceFile"].endswith(SCENE)
    )
    viirs_meta = next(
        s for s in manifest["sources"]["viirs"] if "-GLB017_" in s["sourceFile"]
    )
    work = out / "work"
    work.mkdir(exist_ok=True)
    with zipfile.ZipFile(a.archive) as z:
        for prefix in ["SIENA_raw_", "SIENA_2classes_RGB_"]:
            name = next(n for n in z.namelist() if Path(n).name == prefix + SCENE)
            (work / (prefix + SCENE)).write_bytes(z.read(name))
    raw_path = work / ("SIENA_raw_" + SCENE)
    ref_path = work / ("SIENA_2classes_RGB_" + SCENE)
    viirs_path = ROOT / "public" / viirs_meta["url"]
    if sha(viirs_path) != viirs_meta["sha256"]:
        raise ValueError("VIIRS checksum differs")
    with rasterio.open(viirs_path) as v, rasterio.open(raw_path) as s, rasterio.open(
        ref_path
    ) as ref:
        w = from_bounds(*AOI, transform=v.transform)
        # Use only complete native VIIRS cells wholly inside the requested AOI.
        c0, r0 = math.ceil(w.col_off), math.ceil(w.row_off)
        c1, r1 = math.floor(w.col_off + w.width), math.floor(w.row_off + w.height)
        vw = Window(c0, r0, c1 - c0, r1 - r0)
        vt = v.window_transform(vw)
        vv = v.read(1, window=vw)
        dst_bounds = window_bounds(vw, v.transform)
        projected = transform_bounds(v.crs, s.crs, *dst_bounds, densify_pts=41)
        sw = from_bounds(*projected, transform=s.transform)
        # Extra pixels plus boundless fill preserve missing support at scene edges.
        left, top = math.floor(sw.col_off) - 4, math.floor(sw.row_off) - 4
        right, bottom = (
            math.ceil(sw.col_off + sw.width) + 4,
            math.ceil(sw.row_off + sw.height) + 4,
        )
        sw = Window(left, top, right - left, bottom - top)
        raw = s.read(1, window=sw, boundless=True, fill_value=255)
        reference = ref.read(1, window=sw, boundless=True, fill_value=255)
        if not set(np.unique(raw)).issubset({0, 1, 255}):
            raise ValueError("Unknown binary encoding")
        if ref.transform != s.transform or ref.crs != s.crs:
            raise ValueError("Raw/reference grid mismatch")
        coverage, sar_fraction, permanent = aggregate(
            raw, reference, s.window_transform(sw), s.crs, vt, v.crs, vv.shape
        )
        # A conservative shared target: flood water outside reference water.
        optical_valid = np.isin(vv, [16, 17]) | ((vv >= 100) & (vv <= 200))
        viirs_fraction = np.where(
            (vv >= 100) & (vv <= 200), (vv.astype(float) - 100) / 100, 0
        )
        eligible = (coverage >= 0.99) & (permanent <= 0.01) & optical_valid
        reference_meta = dict(
            s.meta, height=vv.shape[0], width=vv.shape[1], transform=vt, crs=v.crs
        )
        # Exercise SIENA utilities separately; nearest sampling is not the fraction estimator.
        crop = utils.cropfile(str(raw_path), projected)
        with rasterio.open(crop) as c:
            sample = c.read()
            cm = c.meta.copy()
            split = (c.bounds.left + c.bounds.right) / 2
            pieces = [
                utils.cropfile(
                    crop, [c.bounds.left, c.bounds.bottom, split, c.bounds.top]
                ),
                utils.cropfile(
                    crop, [split, c.bounds.bottom, c.bounds.right, c.bounds.top]
                ),
            ]
        merged = utils.mergelist(pieces)
        with rasterio.open(merged) as m:
            assert m.shape == sample.shape[1:] and np.array_equal(m.read(), sample)
        warped = utils.reproject_clip_direct(sample, cm, reference_meta)
        assert warped.shape == (1, *vv.shape) and set(np.unique(warped)).issubset(
            {0, 1, 255}
        )
        for mem in [crop, merged, *pieces]:
            mem.close()
        rr, cc = np.where(eligible)
        with (out / "pairs.csv").open("w") as f:
            writer = csv.writer(f)
            writer.writerow(
                [
                    "native_viirs_row",
                    "native_viirs_col",
                    "sar_valid_fraction",
                    "reference_water_fraction",
                    "sar_water_fraction",
                    "viirs_water_fraction",
                ]
            )
            for y, x in zip(rr, cc):
                writer.writerow(
                    [
                        int(y + r0),
                        int(x + c0),
                        float(coverage[y, x]),
                        float(permanent[y, x]),
                        float(sar_fraction[y, x]),
                        float(viirs_fraction[y, x]),
                    ]
                )
        delta = sar_fraction[eligible] - viirs_fraction[eligible]
        stats = {
            "nativeCells": int(vv.size),
            "sarCoverageAtLeast99Percent": int((coverage >= 0.99).sum()),
            "opticalValidCells": int(optical_valid.sum()),
            "eligibleCells": int(eligible.sum()),
            "eligiblePercent": float(100 * eligible.mean()),
            "meanAbsoluteFractionDifference": (
                float(np.abs(delta).mean()) if delta.size else None
            ),
            "meanSignedFractionDifference": float(delta.mean()) if delta.size else None,
        }
        from datetime import datetime

        gap = (
            datetime.fromisoformat(viirs_meta["acquiredAt"].replace("Z", "+00:00"))
            - datetime.fromisoformat(sar_meta["periodEnd"].replace("Z", "+00:00"))
        ).total_seconds() / 3600
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        fig, ax = plt.subplots(1, 3, figsize=(12, 4), layout="constrained")
        cmap = plt.get_cmap("Blues").copy()
        cmap.set_bad("#d1d5db")
        for axes, arr, title in zip(
            ax,
            [
                np.where(eligible, sar_fraction, np.nan),
                np.where(eligible, viirs_fraction, np.nan),
                eligible.astype(float),
            ],
            [
                "SAR fraction on VIIRS grid",
                "VIIRS daily water fraction",
                "Eligible spatial support",
            ],
        ):
            im = axes.imshow(
                arr, origin="upper", cmap=cmap, vmin=0, vmax=1, interpolation="nearest"
            )
            axes.set_title(title, fontsize=10)
            axes.set_xlabel("Native VIIRS columns")
            axes.set_ylabel("Native VIIRS rows")
        fig.colorbar(im, ax=ax, shrink=0.65, label="Fraction (not confidence)")
        fig.suptitle(
            f"Central Valley · January 14, 2026 · spatial feasibility only\nSAR–VIIRS interval gap: {gap:.2f} h · gray: excluded · no accuracy claim",
            fontsize=12,
        )
        fig.savefig(out / "comparison.png", dpi=150)
        plt.close(fig)
    # Follow the public ancillary tile index used by SIENA. Sample a tiny window,
    # rather than downloading a full land-cover tile or invoking the detector.
    response = requests.get(INDEX_URL, timeout=60)
    response.raise_for_status()
    tiles = [
        f["properties"]["ll_tile"]
        for f in response.json()["features"]
        if shape(f["geometry"]).intersects(box(*AOI))
    ]
    tile = tiles[0]
    lcc_url = f"https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif"
    with rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
    ):
        with rasterio.open(lcc_url) as lcc:
            sample = lcc.read(
                1,
                window=from_bounds(
                    -121.65, 38.66, -121.64, 38.67, transform=lcc.transform
                ),
            )
    from datetime import datetime

    gap = (
        datetime.fromisoformat(viirs_meta["acquiredAt"].replace("Z", "+00:00"))
        - datetime.fromisoformat(sar_meta["periodEnd"].replace("Z", "+00:00"))
    ).total_seconds() / 3600
    result = {
        "schemaVersion": 1,
        "date": "2026-01-14",
        "aoi": AOI,
        "sienaCommit": commit,
        "sourceArchiveSha256": sha(a.archive),
        "rawSha256": sha(raw_path),
        "sar": {
            "sourceUrl": sar_meta["sourceUrl"],
            "acquiredAt": sar_meta["acquiredAt"],
            "periodEnd": sar_meta["periodEnd"],
        },
        "viirs": {
            "sourceUrl": viirs_meta["sourceUrl"],
            "sha256": viirs_meta["sha256"],
            "acquiredAt": viirs_meta["acquiredAt"],
            "periodEnd": viirs_meta["periodEnd"],
        },
        "statistics": stats,
        "timing": {
            "gapToCompositeHours": gap,
            "contributingPixelTimeAvailable": False,
            "illustrativeGateHours": 6,
            "headlineComparisonEligible": gap <= 6,
        },
        "utilityChecks": {
            "crop": True,
            "mergeReconstructsCrop": True,
            "reprojectClassPreservation": True,
        },
        "ancillary": {
            "indexUrl": INDEX_URL,
            "intersectingTiles": tiles,
            "sampleUrl": lcc_url,
            "sampleShape": list(sample.shape),
            "classes": list(map(int, np.unique(sample))),
            "usedAsIndependentTruth": False,
        },
        "method": "GDAL weighted-average binary SAR on native VIIRS cells, >=99% SAR coverage, <=1% reference water. Optical cloud/ice/shadow/unknown and normal-water classes excluded. This numerical prototype is not exact geodesic polygon overlap. One acquisition, one small AOI, one day; cell differences are diagnostic, not accuracy or independent statistical samples. No provider quality probabilities are available.",
    }
    (out / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
