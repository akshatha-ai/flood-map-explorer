# FloodLens: SIENA–VIIRS Flood Map Explorer

A static, non-GIS-focused comparison of SIENA Sentinel-1 SAR flood maps
(30 m) and NOAA/JPSS VIIRS one-day flood composites (375 m) for the
December 2025 Seattle-area flood event.

The app uses one Leaflet map with a draggable swipe divider. GeoTIFFs remain
in public object storage and are read in the browser; no map data is bundled
into the GitHub Pages artifact.

## Run locally

Requires Node.js 24 or newer.

```bash
npm install
npm run dev
```

Quality checks:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Data

`public/data/manifest.json` contains two paired dates:

- December 14, 2025 (early event)
- December 17, 2025 (later event)

The selected SIENA COGs cover Seattle and western Washington. The NOAA source
for both dates is global AOI tile `GLB011`, whose bounds are 135°W–120°W and
45°N–60°N.

Refresh the manifest with:

```bash
npm run data:refresh
```

The generator:

1. lists the public NOAA S3 prefix for each date;
2. reads GeoTIFF metadata using HTTP range requests;
3. selects the AOI intersecting the configured Seattle bounds; and
4. writes source URLs, bounds, timestamps, resolutions, and legends.

SIENA values are `1` (pre-event water), `3` (flood inundation), and `255`
(NoData). NOAA VFM v2r1 uses `99` for normal water and `100–200` for estimated
floodwater fraction; cloud, snow, ice, and shadow classes are retained as
observation context.

## GitHub Pages

The workflow at `.github/workflows/deploy-pages.yml` tests and builds the app
on pushes to `main`, then deploys `dist/` with GitHub's Pages actions. In the
repository settings, set **Pages → Source** to **GitHub Actions**.

Vite uses relative asset URLs, so the same production build works at a project
path such as `https://OWNER.github.io/flood-map-explorer/`.

## Data provenance and limitations

- SIENA layer: Sentinel-1 SAR classifications exposed by the
  [FloodTrace SIENA dashboard](https://jonathanqli2006.github.io/floodwarning/).
- VIIRS layer: public
  [NOAA JPSS object storage](https://noaa-jpss.s3.amazonaws.com/?list-type=2&prefix=JPSS_Blended_Products/VFM_1day_GLB/TIF).
- Basemap: © OpenStreetMap contributors.

The NOAA files are approximately 20 MB each and may take several seconds on a
slower connection. Both hosts must continue to allow browser CORS and range
requests. Remote URLs can change independently of this repository.

This is an educational comparison, not an emergency warning product. Satellite
classifications can miss flooding or produce false detections; use official
local alerts for safety decisions.
