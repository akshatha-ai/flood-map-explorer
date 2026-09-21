# U.S. national-day implementation and operation

This document describes the national-day implementation and its operating procedures. Local validation results are recorded below; live publication is verified separately through the GitHub Pages deployment and raster-host checks.

## Henry's September 13 requests

- [x] Preserve the Seattle case and the June 23–25 Yukon case near Russian Mission/Holy Cross.
- [x] Add every SIENA scene from the supplied January 14, 2026 ZIP (68), plus all NOAA VFM one-day tiles selected by intersection with the CONUS/Alaska study domains (22).
- [x] Limit the app catalog/search suggestions to U.S. cases; archive international cases outside the active interface.
- [x] Prevent zooming out below level 6; retain detailed viewing through level 16.
- [x] Fetch source blocks/overviews intersecting visible map tiles, with three raster operations at a time and bounded file/block caches.
- [x] Add Sacramento/Alaska/Florida jumps and U.S. place search. Shared links now preserve the map position and zoom.
- [x] Preserve original pixels, CRS, and no-data values with lossless compression; verify every full-resolution pixel against the input.
- [x] Record file counts, source/prepared bytes, native dimensions, class counts, checksums and compression measurements in the processing manifest.
- [x] Prepare a manual daily-ingestion workflow and rolling seven-completed-UTC-day catalog policy, preserving the January case and existing event examples.
- [x] Implement daily source discovery and ingestion using the public SIENA distribution folder and NOAA S3 inventory. Live execution is verified separately from configuration.

Additional implemented features: native-pixel evidence inspector, independent source intervals, explicit missing/cloud/ice states, downloadable evidence JSON, full source inventory, failed-load/retry behavior, lossless/checksum checks, and pre-publication HTTP Range/CORS checks.

## Local preview

From the repository:

```sh
npm ci
VITE_CATALOG_URL=/data/catalog.json npm run dev -- --host 127.0.0.1 --port 4176
```

Open `http://127.0.0.1:4176/?event=us-daily&date=2026-01-14`. The deployed app also adds the bundled national example if an older live R2 catalog does not yet contain it.

## Build a day

```sh
python3 -m venv .venv-geo
.venv-geo/bin/pip install -r scripts/requirements-geo.txt
.venv-geo/bin/python scripts/build-national-day.py --date 2026-01-14 --sar-id 1lUVcNB_ggyA7Sl2m_l342HJOmKEXwfQW
npm run national:catalog
npm run check:data
```

Use the corresponding SIENA ZIP file ID for another date. The builder rejects a mismatched archive, unsupported CRS/bands, changed native pixels, or incomplete NOAA listing. A day is only added after both products succeed. ZIP paths are flattened to known TIFF basenames. COGs use DEFLATE, 256-pixel blocks, and nearest-neighbor overviews. Native classifications are never interpolated or dilated. GDAL overview IFDs inherit the base-image origin; the browser uses that origin when projecting samples.

The included source manifest retains SHA-256 of both original and prepared rasters. `npm run check:data` verifies every bundled national raster against its recorded size/hash. The U.S. domains are bounding boxes, not an exact national polygon: complete intersecting source rasters can include ocean and neighboring countries. No coverage is fabricated where files or valid pixels are absent.

## Publication when authorized

Use the existing R2/Pages setup; no new hosting service is required. The new **Prepare national satellite day** GitHub workflow defaults to creating a downloadable artifact. Its `publish` option uses the repository's existing Cloudflare secrets. Existing scheduled event refreshes preserve published rolling national days while filtering the event catalog to the U.S.

For a local R2 publication, set `FLOODLENS_ASSET_BASE` to the existing `/derived` R2 prefix, run `npm run national:catalog`, validate, and use `npm run data:publish`. Assets upload before `catalog.json`; the publisher verifies all referenced COGs respond to byte ranges with correct lengths/TIFF headers and allow the Pages origin through CORS before advancing the catalog. These checks do not upload secrets and do not modify the bucket's permissions.

Then deploy the app through the existing Pages workflow and verify rendered overlays, point inspection, source links and checksums against the live host. Local tests and a successful upload do not establish a successful live deployment.

## Retention and reproducibility

The daily workflow (`rolling-national.yml`) runs at 10:43 UTC and can be dispatched manually. GitHub scheduling is best effort; this is not a delivery-time SLA. It discovers SIENA archives from the public folder listing and VIIRS one-day composites from NOAA S3. The listing parser validates dates/IDs and fails closed if access or markup changes. No Google account or Drive credential is stored.

The window is the seven completed UTC days (yesterday and the preceding six). January 14 is pinned separately, and Seattle/Yukon remain separate permanent events. Missing paired products appear as pending in Sources; another date is never substituted. Recent SIENA files are provisional for two days. All seven ZIPs are rechecked by content hash so updates under the same Drive ID are detected. NOAA keys/ETags also contribute to the immutable revision. Inventory changes during processing reject that build.

Each changed day is fully verified before staging. A failed day keeps its last published revision while it remains in the window. Raster uploads and HTTP Range/CORS checks precede the catalog update. Workflow failures are visible in GitHub Actions; configure GitHub notification preferences for email alerts. Sources shows the last checked timestamp and individual pending/failed dates.

Old rolling revisions leave the catalog immediately and enter a 48-hour deletion grace period for cached readers. Cleanup is restricted to pipeline-owned `national/YYYY-MM-DD/revisions/<hash>/` objects. January 14, Seattle/Yukon, and all provider originals are excluded. Failed uploads can leave unreferenced objects; these require operator review, never broad bucket deletion. All ingestion workflows use one concurrency group.

The deployed architecture is GitHub Pages plus Cloudflare R2. The existing GitHub runner and Cloudflare secrets are sufficient for the current daily workload; no GCP scheduler is required. Revisit Cloud Run Jobs plus Cloud Scheduler if processing exceeds runner limits or a tighter operational SLA is needed.

## Research boundary

The point inspector reports observations, not an accuracy score. Map tiles use the latest non-no-data class in source-time order where footprints overlap; all acquisitions are retained in point evidence. Missing data does not imply dry land. VIIRS composite intervals are not pixel-level acquisition times. A 375 m optical pixel is not equivalent to a 30 m SAR pixel.

See `docs/research/2026-09-17-publication-plan.md` for the competitive review, recent primary literature, proposed baselines, independent-label requirements, and withheld-comparison experiment. The research proposal is not an implemented or validated publication result.

## Verification recorded on September 17, 2026

- 32 unit tests passed; catalog/source provenance and all 90 bundled native-raster hashes passed.
- Full 40-case desktop/mobile browser suite passed. The subsequent 8-case national suite passed, including two newly added timing-disclosure checks: 42 distinct browser cases across those runs.
- Native COG tests verify rendered pixels, partial HTTP 206 requests, source subset loading, place/date behavior, minimum zoom, evidence inspection, missing date ranges, and rejection/recovery for servers that ignore Range.
- Existing browser checks preserve Seattle/Yukon overlays, opacity, source-error recovery, date ranges, section navigation, and automated accessibility coverage.
- Type checking, lint, production build, bundle/asset performance budgets, and the research canvas TypeScript check passed.

The raw raster-transfer measurements are in `docs/research/2026-09-17-validation.json`. They were collected from fresh local Chromium contexts, with mobile device emulation rather than real mobile hardware. They exclude basemap requests and application bytes, and are not production speed or availability guarantees. Final live-host verification remains part of publication.

## September 20 research pilot

`public/research/central-valley/` contains the proposal, reproducible notebook, figure, diagnostic native-cell pairs and source/utility-check record. The Research page for the U.S. daily view exposes these separately from the selected map date. The example deliberately withholds a headline comparison because the SAR–VIIRS gap exceeds an illustrative six-hour gate. Fractions are not probabilities and pair differences are not accuracy.

To reproduce locally, install `scripts/requirements-research.txt`, clone SIENA at `2efb16c7149b022608578429275e311c6cda7764`, and run `python scripts/central-valley-pilot.py --siena /path/to/SIENA --archive /path/to/2026-01-14.zip`. The notebook embeds equivalent commands and downloads public inputs with checksum verification. No hosted Colab execution is claimed. The utility tests use crop, merge, and nearest-neighbor reprojection; fractional aggregation uses the separate masked-area prototype with explicit missing-support tests.
