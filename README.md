# FloodLens: SIENA–VIIRS Flood Map Explorer

A static, non-GIS-focused comparison of SIENA Sentinel-1 SAR flood maps
(30 m) and NOAA/JPSS VIIRS one-day flood composites (375 m) for the
December 2025 Seattle-area flood event.

The app uses two clearly labeled Leaflet maps that synchronize their position
and zoom. On mobile, SIENA and VIIRS are shown as tabs. Small transparent
preview overlays are bundled with the GitHub Pages artifact, while the original
source files remain archived in project-owned Cloudflare R2 storage.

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

Regenerate the fast, western-Washington preview overlays with:

```bash
npm run previews:build
```

The manifest generator:

1. lists the public NOAA S3 prefix for each date;
2. reads GeoTIFF metadata using HTTP range requests;
3. selects the AOI intersecting the configured Seattle bounds; and
4. writes project-owned R2 source URLs, preview paths, timestamps, resolutions,
   and legends.

The preview generator reads the original SIENA ZIPs and VIIRS GeoTIFFs from
R2, clips and reprojects the selected data to western Washington, adds visible
flood boundaries, and creates transparent PNGs in
`public/data/previews/`. Browsers load those prepared images instead of parsing
large GeoTIFFs.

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

- SIENA layer: Sentinel-1 SAR classifications archived in the project's
  Cloudflare R2 bucket from the supplied SIENA source collection.
- VIIRS layer: NOAA/JPSS products copied into the project's R2 archive from
  public
  [NOAA JPSS object storage](https://noaa-jpss.s3.amazonaws.com/?list-type=2&prefix=JPSS_Blended_Products/VFM_1day_GLB/TIF).
- Basemap: © OpenStreetMap contributors.

The interactive app does not request Jonathan's S3 bucket or NOAA's large
GeoTIFFs at runtime. Original files are linked for provenance; the visible map
overlays are served directly with the site for faster and more reliable use.

This is an educational comparison, not an emergency warning product. Satellite
classifications can miss flooding or produce false detections; use official
local alerts for safety decisions.
