#!/usr/bin/env python3
"""Small, reproducible feasibility experiment; disagreement is not accuracy.
Use an existing FloodLens checkout and a pinned SIENA checkout. No detector runs.
"""

import argparse, csv, hashlib, importlib.util, json, math, subprocess, sys, zipfile
from contextlib import ExitStack
import datetime as dt
import re
import xml.etree.ElementTree as ET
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


def interval_separation(sar, optical):
    def instant(row, key):
        return dt.datetime.fromisoformat(row[key].replace("Z", "+00:00"))

    a, b = instant(sar, "acquiredAt"), instant(sar, "periodEnd")
    c, d = instant(optical, "acquiredAt"), instant(optical, "periodEnd")
    if b < a or d < c:
        raise ValueError("Observation interval is reversed")
    return (
        max((c - b).total_seconds(), (a - d).total_seconds(), 0) / 3600,
        max(abs((a - d).total_seconds()), abs((b - c).total_seconds())) / 3600,
    )


def select_composite(sar, candidates):
    if not candidates:
        raise ValueError("No adjacent-day daily composite found")
    # Selection never depends on flood agreement or land-cover outcomes.
    return min(
        candidates, key=lambda row: (*interval_separation(sar, row), row["sourceUrl"])
    )


def discover_composites(sar_date):
    """List latest GLB017 daily products on SAR date +/- one UTC day."""
    candidates = []
    ns = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}
    for delta in [-1, 0, 1]:
        date = (dt.date.fromisoformat(sar_date) + dt.timedelta(days=delta)).isoformat()
        prefix = (
            "JPSS_Blended_Products/VFM_1day_GLB/TIF/"
            + date.replace("-", "/")
            + "/VIIRS-Flood-1day-GLB017_"
        )
        rows, token, visited = [], None, set()
        while True:
            params = {"list-type": "2", "prefix": prefix}
            if token:
                params["continuation-token"] = token
            response = requests.get(
                "https://noaa-jpss.s3.amazonaws.com/", params=params, timeout=60
            )
            response.raise_for_status()
            root = ET.fromstring(response.content)
            for item in root.findall("s:Contents", ns):
                key = item.findtext("s:Key", namespaces=ns)
                match = re.search(r"_s(\d{15})_e(\d{15})_c(\d{15})\.tif$", key or "")
                if not match:
                    continue

                def timestamp(value):
                    stamp = dt.datetime.strptime(value[:14], "%Y%m%d%H%M%S").replace(
                        tzinfo=dt.timezone.utc
                    )
                    return (
                        (stamp + dt.timedelta(microseconds=int(value[14]) * 100000))
                        .isoformat()
                        .replace("+00:00", "Z")
                    )

                rows.append(
                    {
                        "date": date,
                        "sourceUrl": "https://noaa-jpss.s3.amazonaws.com/" + key,
                        "acquiredAt": timestamp(match[1]),
                        "periodEnd": timestamp(match[2]),
                        "createdAt": timestamp(match[3]),
                        "etag": item.findtext("s:ETag", namespaces=ns),
                        "sourceBytes": int(item.findtext("s:Size", namespaces=ns)),
                    }
                )
            if root.findtext("s:IsTruncated", namespaces=ns) != "true":
                break
            token = root.findtext("s:NextContinuationToken", namespaces=ns)
            if not token or token in visited:
                raise ValueError("Incomplete NOAA candidate inventory")
            visited.add(token)
        if rows:
            candidates.append(
                max(rows, key=lambda row: (row["createdAt"], row["sourceUrl"]))
            )
    return candidates


def fetch_composite(meta, work):
    path = work / Path(meta["sourceUrl"]).name
    # Always fetch the selected source and match its inventory identity.
    with requests.get(meta["sourceUrl"], stream=True, timeout=(20, 120)) as response:
        response.raise_for_status()
        if response.headers.get("ETag") != meta["etag"]:
            raise ValueError(
                "VIIRS source changed after candidate selection; retry discovery"
            )
        with path.open("wb") as f:
            for chunk in response.iter_content(1024 * 1024):
                f.write(chunk)
    if path.stat().st_size != meta["sourceBytes"]:
        raise ValueError("Incomplete selected VIIRS source")
    actual_sha = sha(path)
    if meta.get("sha256") and actual_sha != meta["sha256"]:
        raise ValueError(
            "Selected VIIRS checksum differs from the frozen pairing manifest"
        )
    meta["sha256"] = actual_sha
    return path


def fraction_diagnostics(sar_fraction, viirs_fraction, dry, eligible, floor=0.30):
    """No-flood [0,floor] is a sensitivity scenario, not an observed water bound."""
    delta = sar_fraction[eligible] - viirs_fraction[eligible]
    upper = np.where(dry, floor, viirs_fraction)
    lower = np.where(dry, 0, viirs_fraction)
    distance = np.maximum(np.maximum(lower - sar_fraction, sar_fraction - upper), 0)
    return {
        "naiveMeanAbsoluteFractionDifference": (
            float(np.abs(delta).mean()) if delta.size else None
        ),
        "naiveMeanSignedFractionDifference": (
            float(delta.mean()) if delta.size else None
        ),
        "clearLandSensitivityMeanDistance": (
            float(distance[eligible].mean()) if delta.size else None
        ),
    }, distance


def crop_mosaic(utils, paths, bounds, target_meta):
    """Crop on each native grid, then mosaic before padded reading/aggregation.

    Input order is deterministic; SIENA's merge uses the first valid overlapping
    pixel. Callers must group acquisitions beforehand, never mosaic different times.
    """
    with ExitStack() as stack:
        crops = []
        first = None
        for path in paths:
            with rasterio.open(path) as src:
                if src.count != 1 or src.nodata != target_meta["nodata"]:
                    raise ValueError(
                        "Mosaic requires one band and explicit shared nodata"
                    )
                if src.crs != target_meta["crs"]:
                    raise ValueError("Mosaic sources must share the target CRS")
                if src.transform.b != 0 or src.transform.d != 0:
                    raise ValueError("Mosaic requires north-up rasters")
                if first is not None:
                    offset = ~first * (src.transform.c, src.transform.f)
                    if src.res != (abs(first.a), abs(first.e)) or not np.allclose(
                        offset, np.round(offset), atol=1e-6, rtol=0
                    ):
                        raise ValueError(
                            "Mosaic sources must share pixel size and alignment"
                        )
                first = first or src.transform
                clipped = (
                    max(bounds[0], src.bounds.left),
                    max(bounds[1], src.bounds.bottom),
                    min(bounds[2], src.bounds.right),
                    min(bounds[3], src.bounds.top),
                )
                if clipped[0] >= clipped[2] or clipped[1] >= clipped[3]:
                    continue
                w = from_bounds(*clipped, transform=src.transform)
                # Snap outward; a geometry mask on unsnapped bounds can erase edge pixels.
                left, top = math.floor(w.col_off + 1e-7), math.floor(w.row_off + 1e-7)
                right = math.ceil(w.col_off + w.width - 1e-7)
                bottom = math.ceil(w.row_off + w.height - 1e-7)
                snapped = window_bounds(
                    Window(left, top, right - left, bottom - top), src.transform
                )
            crop = utils.cropfile(str(path), snapped)
            stack.callback(crop.close)
            crops.append(crop)
        if not crops:
            raise ValueError("No input raster intersects the research area")
        mosaic = utils.mergelist(crops)
        if all(mosaic is not c for c in crops):
            stack.callback(mosaic.close)
        with rasterio.open(mosaic) as src:
            if src.res != (
                abs(target_meta["transform"].a),
                abs(target_meta["transform"].e),
            ):
                raise ValueError("Padded mosaic target must preserve native resolution")
            w = from_bounds(*bounds, transform=src.transform)
            if (
                not np.allclose(
                    [w.col_off, w.row_off, w.width, w.height],
                    np.round([w.col_off, w.row_off, w.width, w.height]),
                    atol=1e-6,
                    rtol=0,
                )
                or round(w.width) != target_meta["width"]
                or round(w.height) != target_meta["height"]
            ):
                raise ValueError(
                    "Padded mosaic target must preserve native grid alignment"
                )
            w = Window(*map(round, [w.col_off, w.row_off, w.width, w.height]))
            return src.read(
                1, window=w, boundless=True, fill_value=target_meta["nodata"]
            )


def land_cover_context(utils, ancillary, bounds, target_meta, work):
    """Use SIENA discovery/crop/merge/nearest warp for cell-center context only.

    Read range-addressable AOI crops rather than full global ancillary tiles.
    Preserve the pinned loader's WorldCover 2020 product choice.
    """
    ancillary.set_ancillary_download_folder(str(work / "ancillary-cache"))
    urls = sorted(set(ancillary.getLCC(bounds)))
    if not urls:
        raise ValueError("SIENA land-cover discovery returned no tiles")
    provenance = []
    with ExitStack() as stack:
        crops = []
        for i, url in enumerate(urls):
            crop = utils.cropfile(url, bounds)
            stack.callback(crop.close)
            path = work / f"worldcover-crop-{i}.tif"
            path.write_bytes(crop.getbuffer())
            provenance.append({"url": url, "cropSha256": sha(path)})
            crops.append(crop)
        mosaic = utils.mergelist(crops)
        if all(mosaic is not c for c in crops):
            stack.callback(mosaic.close)
        with rasterio.open(mosaic) as src:
            if src.nodata != 0:
                raise ValueError("Unexpected WorldCover nodata encoding")
            classes = utils.reproject_clip_direct(src.read(), src.meta, target_meta)[0]
    allowed = {0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100}
    if not set(np.unique(classes)).issubset(allowed) or not np.any(classes != 0):
        raise ValueError("Missing or unexpected WorldCover classes")
    index_path = work / "ancillary-cache/LCC_download/esa_worldcover_2020_grid.geojson"
    return classes, {
        "product": "ESA WorldCover 2020 v100",
        "indexUrl": INDEX_URL,
        "indexSha256": sha(index_path),
        "sources": provenance,
        "shape": list(classes.shape),
        "classes": list(map(int, np.unique(classes))),
        "missingCells": int((classes == 0).sum()),
        "sampling": "nearest cell-center category, not dominant class or area fraction",
        "usedAsIndependentTruth": False,
        "usedInEligibilityMask": False,
        "utilities": [
            "ancillarydata_merge.getLCC",
            "utils.cropfile",
            "utils.mergelist",
            "utils.reproject_clip_direct",
        ],
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--archive", default="/tmp/floodlens-national/2026-01-14.zip")
    p.add_argument("--siena", required=True)
    p.add_argument(
        "--pairing-manifest",
        default=str(ROOT / "public/research/central-valley/pairing-inputs.json"),
    )
    p.add_argument(
        "--refresh-pairing",
        action="store_true",
        help="Discover current candidates instead of replaying the frozen pilot inputs",
    )
    p.add_argument(
        "--same-date-baseline",
        action="store_true",
        help="Use same UTC date only for the baseline ablation",
    )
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
    sys.path.insert(0, str(upstream))
    spec = importlib.util.spec_from_file_location("utils", upstream / "utils.py")
    utils = importlib.util.module_from_spec(spec)
    sys.modules["utils"] = utils
    spec.loader.exec_module(utils)
    ancillary_spec = importlib.util.spec_from_file_location(
        "siena_ancillary", upstream / "ancillarydata_merge.py"
    )
    ancillary = importlib.util.module_from_spec(ancillary_spec)
    ancillary_spec.loader.exec_module(ancillary)
    manifest = json.loads(
        (ROOT / "public/data/national/2026-01-14/manifest.json").read_text()
    )
    if sha(a.archive) != manifest["sarArchiveSha256"]:
        raise ValueError("SIENA archive checksum differs")
    sar_meta = next(
        s for s in manifest["sources"]["sar"] if s["sourceFile"].endswith(SCENE)
    )
    if a.refresh_pairing:
        candidates = discover_composites("2026-01-14")
    else:
        frozen = json.loads(Path(a.pairing_manifest).read_text())
        if frozen["sarDate"] != "2026-01-14" or frozen["tile"] != "GLB017":
            raise ValueError("Pairing manifest does not match this pilot")
        candidates = frozen["candidates"]
    pool = (
        [row for row in candidates if row["date"] == "2026-01-14"]
        if a.same_date_baseline
        else candidates
    )
    viirs_meta = dict(select_composite(sar_meta, pool))
    if not a.refresh_pairing and not viirs_meta.get("sha256"):
        raise ValueError(
            "Frozen selected source requires a SHA-256; refresh explicitly to create a new experiment"
        )
    work = out / "work"
    work.mkdir(exist_ok=True)
    with zipfile.ZipFile(a.archive) as z:
        for prefix in ["SIENA_raw_", "SIENA_2classes_RGB_"]:
            name = next(n for n in z.namelist() if Path(n).name == prefix + SCENE)
            (work / (prefix + SCENE)).write_bytes(z.read(name))
    raw_path = work / ("SIENA_raw_" + SCENE)
    ref_path = work / ("SIENA_2classes_RGB_" + SCENE)
    viirs_path = fetch_composite(viirs_meta, work)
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
        source_meta = dict(
            s.meta,
            transform=s.window_transform(sw),
            width=int(sw.width),
            height=int(sw.height),
        )
        padded_bounds = window_bounds(sw, s.transform)
        raw = crop_mosaic(utils, [raw_path], padded_bounds, source_meta)
        reference = crop_mosaic(utils, [ref_path], padded_bounds, source_meta)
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
        land_cover, ancillary_info = land_cover_context(
            utils, ancillary, dst_bounds, reference_meta, work
        )
        dry = np.isin(vv, [16, 17])
        diagnostics, sensitivity_distance = fraction_diagnostics(
            sar_fraction, viirs_fraction, dry, eligible
        )
        rr, cc = np.where(eligible)
        with (out / "pairs.csv").open("w") as f:
            writer = csv.writer(f, lineterminator="\n")
            writer.writerow(
                [
                    "native_viirs_row",
                    "native_viirs_col",
                    "sar_valid_fraction",
                    "reference_water_fraction",
                    "sar_water_fraction",
                    "viirs_fraction_clear_land_zero_naive",
                    "worldcover_2020_cell_center_class",
                    "viirs_class_code",
                    "clear_land_sensitivity_upper_fraction",
                    "sensitivity_distance",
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
                        int(land_cover[y, x]),
                        int(vv[y, x]),
                        float(0.30 if dry[y, x] else viirs_fraction[y, x]),
                        float(sensitivity_distance[y, x]),
                    ]
                )
        delta = sar_fraction[eligible] - viirs_fraction[eligible]
        stats = {
            "nativeCells": int(vv.size),
            "sarCoverageAtLeast99Percent": int((coverage >= 0.99).sum()),
            "opticalValidCells": int(optical_valid.sum()),
            "eligibleCells": int(eligible.sum()),
            "eligiblePercent": float(100 * eligible.mean()),
            **diagnostics,
        }
        # Descriptive grouping only: old land cover is context, never validation truth.
        stats["byLandCoverContext"] = [
            {
                "class": int(cls),
                "eligibleCells": int((eligible & (land_cover == cls)).sum()),
                "naiveMeanAbsoluteFractionDifference": float(
                    np.abs(sar_fraction - viirs_fraction)[
                        eligible & (land_cover == cls)
                    ].mean()
                ),
            }
            for cls in np.unique(land_cover[eligible])
        ]
        gap, max_gap = interval_separation(sar_meta, viirs_meta)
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
                "VIIRS daily fraction (clear land plotted as 0)",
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
            f"Central Valley · SAR Jan 14 / VIIRS {viirs_meta['date']} · diagnostic only\nInterval separation {gap:.2f}–{max_gap:.2f} h · gray: excluded · no accuracy claim",
            fontsize=12,
        )
        fig.savefig(out / "comparison.png", dpi=150)
        plt.close(fig)
    result = {
        "schemaVersion": 3,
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
            "date": viirs_meta["date"],
            "sourceUrl": viirs_meta["sourceUrl"],
            "sha256": viirs_meta["sha256"],
            "acquiredAt": viirs_meta["acquiredAt"],
            "periodEnd": viirs_meta["periodEnd"],
        },
        "statistics": stats,
        "timing": {
            "minimumIntervalSeparationHours": gap,
            "maximumIntervalSeparationHours": max_gap,
            "selection": (
                "same UTC-date baseline"
                if a.same_date_baseline
                else "nearest interval among SAR UTC date +/- one day; max separation and URL break ties"
            ),
            "candidates": [
                dict(
                    row,
                    minimumSeparationHours=interval_separation(sar_meta, row)[0],
                    maximumSeparationHours=interval_separation(sar_meta, row)[1],
                )
                for row in candidates
            ],
            "inputMode": (
                "live discovery"
                if a.refresh_pairing
                else "frozen candidate replay with selected-source SHA-256 verification"
            ),
            "contributingPixelTimeAvailable": False,
            "illustrativeGateHours": 6,
            "headlineComparisonEligible": max_gap <= 6,
            "gateInterpretation": "maximum possible separation across reported intervals; passing is not an accuracy or pixel-quality claim",
            "compositeLimitation": "Daily maximum-water-fraction composite is not an instantaneous observation; contributing-pixel times unavailable",
        },
        "processing": {
            "sarPreparation": "SIENA cropfile -> mergelist -> padded native-grid read -> GDAL weighted-average",
            "mosaicOverlapRule": "first valid input; same acquisition and grid required",
            "sarInputScenes": 1,
            "ancillaryContext": "SIENA getLCC -> cropfile -> mergelist -> nearest categorical reprojection",
            "fractionResampling": "GDAL average; not nearest-neighbor",
            "detectorRun": False,
        },
        "ancillary": ancillary_info,
        "fractionInterpretation": {
            "reportedPercentRangeObservedInAOI": (
                [
                    int(vv[(vv >= 100) & (vv <= 200)].min()) - 100,
                    int(vv[(vv >= 100) & (vv <= 200)].max()) - 100,
                ]
                if np.any((vv >= 100) & (vv <= 200))
                else None
            ),
            "clearLandCellsEligible": int((dry & eligible).sum()),
            "sensitivityAssumption": "For clear-land codes16/17, compare SAR to [0,0.30] as a sensitivity scenario only. This is not a verified measurement bound or universal VIIRS detection threshold.",
            "naiveDiagnostic": "Treats clear-land codes as exact zero; differences below a product reporting floor are not evidence of classification error.",
            "providerQuestion": "Confirm whether30-100% is a version-specific reporting floor, detection threshold or display convention; fraction codes100-129 are retained if encountered.",
        },
        "method": "GDAL weighted-average binary SAR on native VIIRS cells, >=99% SAR coverage, <=1% reference water. Optical cloud/ice/shadow/unknown and normal-water classes excluded. This numerical prototype is not exact geodesic polygon overlap. One SAR acquisition, one small AOI, one selected daily composite; cell differences are diagnostic, not accuracy or independent statistical samples. No provider quality probabilities are available.",
    }
    (out / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
