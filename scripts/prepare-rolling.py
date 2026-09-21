#!/usr/bin/env python3
"""Stage changed complete days. A failed day never replaces its published version."""

import argparse, datetime as dt, hashlib, importlib.util, json, shutil, subprocess, sys, time
from pathlib import Path
from rolling_sources import drive_days, window_dates, noaa_sources, IncompleteNoaaDay

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "national", ROOT / "scripts/build-national-day.py"
)
national = importlib.util.module_from_spec(spec)
spec.loader.exec_module(national)
METHOD = "rolling-native-v2"


def fingerprint(zip_sha, sources):
    return hashlib.sha256(
        json.dumps(
            {"method": METHOD, "sar": zip_sha, "viirs": sources}, sort_keys=True
        ).encode()
    ).hexdigest()[:24]


def main():
    p = argparse.ArgumentParser()
    p.add_argument(
        "--today", default=dt.datetime.now(dt.timezone.utc).date().isoformat()
    )
    p.add_argument("--plan", action="store_true")
    p.add_argument("--max-days", type=int, default=7)
    p.add_argument("--cache", default="/tmp/floodlens-rolling")
    a = p.parse_args()
    today = dt.date.fromisoformat(a.today)
    dates = window_dates(today)
    archives = drive_days()
    if max(archives) < dates[0]:
        raise ValueError(
            "SIENA listing is older than the requested window; do not publish stale discovery"
        )
    report = {
        "schemaVersion": 1,
        "checkedAt": dt.datetime.now(dt.timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "windowStart": dates[0],
        "windowEnd": dates[-1],
        "schedule": "Daily at 10:43 UTC",
        "days": [],
    }
    data = ROOT / "public/data"
    cache = Path(a.cache)
    cache.mkdir(parents=True, exist_ok=True)
    previous = json.loads((data / "catalog.json").read_text())
    entries = {
        d["date"]: d
        for e in previous["events"]
        if e["id"] == "us-daily"
        for d in e["dates"]
    }
    prepared = 0
    for date in reversed(dates):
        row = {
            "date": date,
            "status": "pending",
            "provisional": (today - dt.date.fromisoformat(date)).days <= 2,
        }
        report["days"].append(row)
        root_manifest = data / "national" / date / "manifest.json"
        # A local retry must not attach an earlier staged revision after a failure.
        root_manifest.unlink(missing_ok=True)
        if date not in archives:
            row["reason"] = "SIENA archive not yet distributed"
            continue
        try:
            sources = noaa_sources(date)
            if not sources:
                row["reason"] = "VIIRS daily composite not yet distributed"
                continue
            row.update(sarFileId=archives[date], viirsTiles=len(sources))
            if a.plan:
                row["status"] = "discoverable"
                continue
            if prepared >= a.max_days:
                row["reason"] = "Build limit reached"
                continue
            day_cache = cache / date
            day_cache.mkdir(exist_ok=True)
            zip_path = day_cache / (date + "-" + archives[date] + ".zip")
            # The same Drive ID can be updated. Re-download all seven ZIPs and
            # hash them; checking the ID alone would miss the final revision.
            national.download(
                "https://drive.usercontent.google.com/download?id="
                + archives[date]
                + "&export=download&confirm=t",
                zip_path,
                refresh=True,
            )
            zip_sha = national.digest(zip_path)
            rev = fingerprint(zip_sha, sources)
            row["revision"] = rev
            old = entries.get(date)
            if old and old.get("revision") == rev:
                row["status"] = "unchanged"
                continue
            prepared += 1
            out = data / "national" / date / "revisions" / rev
            if out.exists():
                shutil.rmtree(out)
            start = time.monotonic()
            subprocess.run(
                [
                    sys.executable,
                    str(ROOT / "scripts/build-national-day.py"),
                    "--date",
                    date,
                    "--sar-id",
                    archives[date],
                    "--cache",
                    str(day_cache),
                    "--revision",
                    rev,
                ],
                check=True,
                cwd=ROOT,
            )
            manifest = json.loads((out / "manifest.json").read_text())
            if manifest["sarArchiveSha256"] != zip_sha:
                raise ValueError("Source revision changed during build")
            # Reject a NOAA inventory that changed between discovery and build.
            actual = sorted(
                s["sourceUrl"].split("amazonaws.com/")[1]
                for s in manifest["sources"]["viirs"]
            )
            if actual != sorted(s["key"] for s in sources) or sources != noaa_sources(
                date
            ):
                raise ValueError("NOAA inventory changed during build; retry next run")
            manifest.update(
                revision=rev,
                preparedAt=report["checkedAt"],
                sourceFingerprint=rev,
                methodVersion=METHOD,
                sourceIndex=sources,
            )
            (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
            (data / "national" / date / "manifest.json").write_text(
                json.dumps(manifest, indent=2) + "\n"
            )
            row.update(
                status="prepared",
                processingSeconds=round(time.monotonic() - start, 2),
                statistics=manifest["statistics"],
            )
        except IncompleteNoaaDay as e:
            row.update(
                status="pending", reason=str(e), retainedPrevious=date in entries
            )
        except Exception as e:
            row.update(
                status="failed", reason=str(e)[:500], retainedPrevious=date in entries
            )
            # A partial revision has no root manifest, so attachNational cannot publish it.
            print(f"{date}: {e}", file=sys.stderr, flush=True)
        finally:
            if not a.plan and (cache / date).exists():
                shutil.rmtree(cache / date)
    report["days"].sort(key=lambda r: r["date"])
    report["status"] = (
        "degraded"
        if any(r["status"] in ["failed", "pending"] for r in report["days"])
        else "healthy"
    )
    (data / "update-status.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2), flush=True)
    if not a.plan and not any(
        r["status"] in ["prepared", "unchanged"] for r in report["days"]
    ):
        raise RuntimeError("No recent paired day succeeded; preserve published catalog")


if __name__ == "__main__":
    main()
