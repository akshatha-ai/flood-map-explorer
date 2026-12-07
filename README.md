# FloodLens: Global Satellite Flood Explorer

FloodLens is a novice-friendly global flood-event explorer. It discovers
reported floods, connects them to available Sentinel-1 radar and NOAA/JPSS
VIIRS observations, and keeps two maps synchronized so users can compare the
same place without GIS software.

The production catalog launches with:

- the active August 2026 Nepal flood, using GDACS, NOAA VIIRS, and Copernicus
  Global Flood Monitoring (GFM);
- the archived December 2025 Seattle-area event, using supplied SIENA
  Sentinel-1 and NOAA VIIRS products.

FloodLens is educational evidence, not an emergency warning, damage estimate,
property survey, or routing tool.

## Run locally

Requires Node.js 24 or newer.

```bash
npm install
npm run data:refresh
npm run previews:build
npm run research:build
npm run dev
```

Quality checks:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Product behavior

- Search flood events, event zones, worldwide places, or `latitude, longitude`.
- Select current, monitored, or archived events.
- Compare provider-aware SAR (Copernicus GFM or SIENA) with NOAA VIIRS.
- Move, zoom, or hover either linked map and inspect the same location.
- Follow an observation timeline without silently substituting another date.
- See explicit available, processing, stale, unavailable, and feed-health
  states.
- Read source-linked reports with provider and publication timestamps.
- Share a URL that preserves event, date, and searched map location.
- For the Seattle archive, connect preliminary date-specific satellite
  comparisons to the USGS Snoqualmie River hydrograph and an optional FEMA
  NFHL reference.

## Seattle research package

`npm run research:build` reproducibly creates
`public/data/research/seattle-2025.json` and its SHA-256 sidecar. The script:

1. downloads the owned SIENA archives and NOAA VIIRS GeoTIFFs for December 14
   and 17, 2025;
2. clips a documented Snoqualmie Valley research window around USGS 12144500;
3. samples both products on a preliminary 100 m EPSG:32610 grid;
4. counts SIENA class 3, preserves the fractional meaning of VIIRS values
   101–200, separately records VIIRS class 15 detections without a retrieved
   fraction, and excludes optical cloud, shadow, snow, ice, and no-data cells;
5. separates whole-AOI SIENA area from co-observed SIENA area, reports
   comparable area and coverage, and withholds headline agreement below a
   predefined 50% coverage threshold;
6. fetches December 7–19 USGS discharge, retains its approval status, and
   downsamples 15-minute observations to hourly maxima for display.

These exploratory metrics require methodological review. When coverage permits
reporting, overlap is inter-product agreement, not accuracy or validation. The
products differ in resolution, acquisition time, sensor physics, and
algorithms; no source is treated as ground truth.

The optional FEMA National Flood Hazard Layer is a static regulatory reference
derived from Flood Insurance Studies. It is not a December 2025 forecast,
event simulation, satellite observation, property determination, or ground
truth.

## Flood loss model (frequency × severity Monte Carlo)

`npm run research:loss` reruns an actuarial model of NFIP-insured flood losses
for Sacramento County (CA), King County (WA) and the Passaic basin (NJ) from the
committed `public/research/flood-loss/<region>/inputs.json`. It needs Python 3
with NumPy. It fits a claim-count (frequency) model and a claim-size
(severity) model, then simulates 210,000 years. From those it reports the
expected annual loss, 1-in-*T*-year losses, Value at Risk and Tail Value at
Risk, and 30-year outcomes, and checks each region against its own history. It
also fits a log-Pearson III flood-frequency curve at one USGS gauge per region
and tests a river-triggered parametric policy for basis risk.

- Method and limitations: `public/research/flood-loss/method.md`
- Results table: `public/research/flood-loss/summary.md`
- Full output: `public/research/flood-loss/result.json`
- Tests: `python3 -m unittest discover -s scripts/tests -p 'test_flood_loss_model.py'`

`python3 scripts/flood_loss_model.py --fetch` downloads fresh OpenFEMA claims,
FEMA take-up rates, FRED CPI-U and USGS peaks into the ignored `work/` folder
(this needs `requests`), then rebuilds the inputs. `--prepare` rebuilds inputs
from an existing download. Losses are insured losses only, not total damage.

## Catalog and storage

`public/data/catalog.json` is the bundled last-good fallback. Production builds
first request the stable catalog at:

```text
https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev/derived/catalog.json
```

The existing owned-R2 VIIRS inventory contains 804 global source files
(15.9 GB) for December 14–19, 2025. It is historical coverage and does not
imply current imagery for a new event.

Generated event artifacts follow this layout:

```text
derived/catalog.json
derived/health.json
derived/events/<event-id>/...
source/siena/<date>.zip
source/viirs/<date>/<tile>.tif
```

`npm run data:refresh` builds a validated event catalog from launch records and
available feeds. `npm run previews:build` accepts the default launch
configuration or an event product configuration and writes optimized previews
plus SHA-256 checksums.

## Configured event updates

`.github/workflows/update-events.yml` runs on a schedule and can be dispatched
manually. When its feeds and R2 credentials are healthy, it:

1. polls the GDACS flood feed;
2. optionally retrieves ReliefWeb reports when `RELIEFWEB_APP_NAME` is set;
3. queries NOAA VFM and Copernicus GFM availability;
4. builds the catalog and event artifacts atomically;
5. uploads the last-good output to the project-owned R2 bucket.

Repository secrets required by that workflow:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

Repository variable:

- `RELIEFWEB_APP_NAME` (a pre-approved ReliefWeb application name)

If an upstream feed fails, the published last-good catalog remains available
and `health.json` reports degraded or stale status.

Workflow configuration does not prove that publication is operating. Verify
the latest workflow run and an explicit R2 test upload before describing event
publication as automated or current; the token must have object read/write
permission for the configured account and `flood-map-data` bucket.
The application reports the age of the last successful update and overrides a
stored `healthy` status as stale after 12 hours.

## Data sources and limitations

- Events: [GDACS](https://www.gdacs.org/) with source-linked event IDs and
  geometry.
- Humanitarian reports:
  [ReliefWeb](https://reliefweb.int/help/api), when configured.
- Live global radar:
  [Copernicus Emergency Management Service GFM](https://global-flood.emergency.copernicus.eu/)
  through the EODC STAC and official tile service.
- Archived radar: supplied SIENA Sentinel-1 classifications in owned R2
  storage.
- Optical flood fraction:
  [NOAA/JPSS VIIRS VFM](https://www.star.nesdis.noaa.gov/jpss/flood.php).
- Basemap: © OpenStreetMap contributors.
- Gauge: [USGS 12144500](https://waterdata.usgs.gov/monitoring-location/USGS-12144500/);
  measurements retain the reported provisional/approved status.
- Static modeled/regulatory reference:
  [FEMA National Flood Hazard Layer](https://www.fema.gov/flood-maps/national-flood-hazard-layer).
- Place search: Open-Meteo geocoding, with local event/zone/coordinate search
  available when the service is unreachable.

USGS measurements are generally public-domain U.S. federal data. NOAA and
FEMA disclaimers, and Copernicus/EODC source terms, apply to their services.
SIENA files were supplied for this demonstration; confirm the provider's
redistribution permission before reusing those files outside this project.

Satellite products can miss floods or report false detections. Clouds and
shadows limit VIIRS. Mountain geometry, urban surfaces, wind, vegetation, and
reference-water masks affect SAR. A short-lived flash flood can peak and recede
between overpasses; the 375 m VIIRS product is especially limited in narrow
valleys.

## Deployment and operations

`.github/workflows/deploy-pages.yml` tests and deploys the React application to
GitHub Pages. The event-update workflow is designed to publish data
independently to R2, so successful event-data deployments do not require
application commits.

Operational checks:

- inspect `derived/health.json` for the last successful update;
- rerun the event workflow manually after a transient source failure;
- never replace the stable catalog until the new catalog validates;
- retain the bundled catalog so the app can recover from R2 downtime;
- review R2 retention and request volume monthly.

The app uses a restrictive Content Security Policy and validates catalog
records and external URL protocols before display. Feed text is rendered as
plain React text; provider HTML is never injected.

## Flood overlay rendering

The map displays preprocessed classification PNGs directly over OpenStreetMap;
source ZIP/GeoTIFF downloads remain optional. The image CSP explicitly permits
the owned R2 host used by the live catalog. Image/tile load failures appear on
the map with a retry action, and changing opacity does not reload the rasters.
The Seattle archive opens at zoom 9 over the western Washington floodplains;
event-zone buttons provide closer views, and Reset shows the full event area.

`npm run previews:build` regenerates the five bundled overlays from their source
files. The renderer reads classification band 0 at native resolution, projects
output pixel centers from Web Mercator into the source CRS, and samples the
containing source cell without interpolation or edge clamping. Default outputs
are 2000 × 2800 pixels. No-data and unknown cells remain transparent, as do VIIRS dry-land/background
classes 16, 17 and 100. VIIRS cloud (30), snow (20), ice (27), mixed ice/water
(38), shadow (50), normal water (99), open water without fraction (15), and
flood fractions 101–200 follow the supplied `VIIRs_375_tile_color.clr` exactly.
Clouds are gray and remain visible; display opacity defaults to 100% for VIIRS.
SIENA class 3 remains red and reference water blue. Flood cells
are not expanded with outlines. These are display rasters, not new measurements;
zooming cannot recover detail below the display sampling or source resolution.

The overlay browser tests use actual generated PNGs through production-shaped
R2 URLs under the page CSP, check colored pixels in map screenshots, and cover
failed downloads, retry, date changes, and opacity on desktop and mobile.
Publish the regenerated PNGs and updated data alongside the application change
when releasing; local tests do not establish that GitHub Pages or R2 is updated.


## Workspace sections

The left navigation keeps the event and observation date in context while
separating four activities: Explore maps, Research, Sources & methods, and Help.
The map opens first; location shortcuts and the FEMA reference are under Map
options. Research contains the hydrograph and comparison metrics, while Sources
& methods contains original downloads, processing provenance, and event reports.
Help is a full page with the existing glossary and FAQ. On smaller screens the
navigation becomes a horizontal row. Shared links retain the section using the
`view` query parameter, and changing sections preserves the mounted maps.

### Lower Yukon test event (June 23–25, 2026)

`node scripts/build-previews.mjs --config scripts/data/yukon-previews.json`
rebuilds the lower-Yukon display window near Russian Mission and Holy Cross.
The three VIIRS GLB002 composites come from NOAA's public S3 archive. Two
Sentinel-1D scenes from the June 24 SIENA Drive archive intersect this window;
the June 23 and 25 archives contain no matching SAR scene and are labeled
unavailable, without substituting another date. Source download links are retained.
The 6000 × 8000 SAR display grid samples native classes without smoothing;
these previews are for display, not area measurements.

The VIIRS color reference supplied by Qing Yang is preserved under
`public/data/reference/VIIRs_375_tile_color.clr`; the build uses its exact RGBA
values in `scripts/data/viirs-colors.json`. Class meanings are documented in
https://cimss.ssec.wisc.edu/cspp/viirs_flood_v2.0.shtml. Obscured classes remain
excluded from research metrics even though they are now visible on the map.
