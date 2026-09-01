#!/usr/bin/env node

import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { fromFile } from "geotiff";
import proj4 from "proj4";
import unzipper from "unzipper";
import { createMetricAccumulator } from "./lib/research-metrics.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const temporaryDirectory = "/tmp/floodlens-seattle-research";
const HEADLINE_COMPARISON_MINIMUM_COVERAGE_PERCENT = 50;
const outputPath = resolve(
  root,
  "public/data/research/seattle-2025.json",
);
const checksumPath = `${outputPath}.sha256`;
const R2_BASE =
  "https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev";
const AOI_BOUNDS = [-122.08, 47.35, -121.64, 47.76];
const COMMON_GRID_METERS = 100;
const CELL_AREA_KM2 = (COMMON_GRID_METERS ** 2) / 1_000_000;
const UTM10 =
  "+proj=utm +zone=10 +datum=WGS84 +units=m +no_defs +type=crs";
const USGS_API =
  "https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&monitoring_location_id=USGS-12144500&parameter_code=00060&time=2025-12-07T00%3A00%3A00Z%2F2025-12-19T23%3A59%3A59Z&limit=2000";

const PRODUCTS = [
  {
    date: "2025-12-14",
    product: "siena",
    source: `${R2_BASE}/source/siena/2025-12-14.zip`,
    signature: "20251214T141324_20251214T141349_062312_07CD9C_C253",
    acquiredAt: "2025-12-14T14:13:24Z",
  },
  {
    date: "2025-12-14",
    product: "viirs",
    source: `${R2_BASE}/source/viirs/2025-12-14/VIIRS-Flood-1day-GLB011_v2r1_blend_s202512141821320_e202512142303116_c202512150303314.tif`,
    acquiredAt: "2025-12-14T18:21:32Z",
    periodEnd: "2025-12-14T23:03:11Z",
  },
  {
    date: "2025-12-17",
    product: "siena",
    source: `${R2_BASE}/source/siena/2025-12-17.zip`,
    signature: "20251217T015314_20251217T015339_005485_00AECC_1AE3",
    acquiredAt: "2025-12-17T01:53:14Z",
  },
  {
    date: "2025-12-17",
    product: "viirs",
    source: `${R2_BASE}/source/viirs/2025-12-17/VIIRS-Flood-1day-GLB011_v2r1_blend_s202512171844257_e202512172229098_c202512180303427.tif`,
    acquiredAt: "2025-12-17T18:44:25Z",
    periodEnd: "2025-12-17T22:29:09Z",
  },
];

function round(value, places = 2) {
  if (value === null) return null;
  return Number(value.toFixed(places));
}

function sha256(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

async function download(url, path) {
  try {
    const existing = await stat(path);
    if (existing.size > 0) return;
  } catch {
    // Download the missing source.
  }
  const response = await fetch(url, {
    headers: { "user-agent": "FloodLens-Seattle-Research/1.0" },
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) {
    throw new Error(`Download failed (${response.status}): ${url}`);
  }
  await finished(Readable.fromWeb(response.body).pipe(createWriteStream(path)));
}

function sourceProjector(geoKeys) {
  const code =
    geoKeys?.ProjectedCSTypeGeoKey ?? geoKeys?.GeographicTypeGeoKey ?? 4326;
  if (code === 4326) return (point) => point;
  if (code >= 32601 && code <= 32660) {
    const definition = `+proj=utm +zone=${code - 32600} +datum=WGS84 +units=m +no_defs`;
    return (point) => proj4("EPSG:4326", definition, point);
  }
  if (code >= 32701 && code <= 32760) {
    const definition = `+proj=utm +zone=${code - 32700} +south +datum=WGS84 +units=m +no_defs`;
    return (point) => proj4("EPSG:4326", definition, point);
  }
  throw new Error(`Unsupported source projection EPSG:${code}`);
}

function geographicGrid(bounds) {
  const points = [];
  for (let y = 0; y <= 5; y += 1) {
    for (let x = 0; x <= 5; x += 1) {
      points.push([
        bounds[0] + ((bounds[2] - bounds[0]) * x) / 5,
        bounds[1] + ((bounds[3] - bounds[1]) * y) / 5,
      ]);
    }
  }
  return points;
}

async function openRaster(product) {
  let sourcePath;
  let sourceContents;
  if (product.product === "siena") {
    const zipPath = resolve(temporaryDirectory, `${product.date}.zip`);
    await download(product.source, zipPath);
    sourceContents = await readFile(zipPath);
    const archive = await unzipper.Open.file(zipPath);
    const entry = archive.files.find(
      (candidate) =>
        candidate.path.includes(product.signature) &&
        /SIENA_2classes_RGB.*\.tif$/i.test(candidate.path),
    );
    if (!entry) throw new Error(`No SIENA scene found for ${product.date}`);
    sourcePath = resolve(temporaryDirectory, `${product.date}-siena.tif`);
    await finished(entry.stream().pipe(createWriteStream(sourcePath)));
  } else {
    sourcePath = resolve(temporaryDirectory, `${product.date}-viirs.tif`);
    await download(product.source, sourcePath);
    sourceContents = await readFile(sourcePath);
  }

  const tiff = await fromFile(sourcePath);
  const image = await tiff.getImage();
  const project = sourceProjector(image.getGeoKeys());
  const [originX, originY] = image.getOrigin();
  const [resolutionX, resolutionY] = image.getResolution();
  const projected = geographicGrid(AOI_BOUNDS).map(project);
  const pixelPoints = projected.map(([x, y]) => [
    (x - originX) / resolutionX,
    (y - originY) / resolutionY,
  ]);
  const xs = pixelPoints.map(([x]) => x);
  const ys = pixelPoints.map(([, y]) => y);
  const window = [
    Math.max(0, Math.floor(Math.min(...xs)) - 1),
    Math.max(0, Math.floor(Math.min(...ys)) - 1),
    Math.min(image.getWidth(), Math.ceil(Math.max(...xs)) + 1),
    Math.min(image.getHeight(), Math.ceil(Math.max(...ys)) + 1),
  ];
  const width = window[2] - window[0];
  const samplesPerPixel = image.getSamplesPerPixel();
  const values = await image.readRasters({ window, interleave: true });

  return {
    input: {
      date: product.date,
      product: product.product,
      sourceUrl: product.source,
      acquiredAt: product.acquiredAt,
      periodEnd: product.periodEnd ?? null,
      bytes: sourceContents.byteLength,
      sha256: sha256(sourceContents),
    },
    sample(longitude, latitude) {
      const [x, y] = project([longitude, latitude]);
      const pixelX = Math.floor((x - originX) / resolutionX);
      const pixelY = Math.floor((y - originY) / resolutionY);
      if (
        pixelX < window[0] ||
        pixelX >= window[2] ||
        pixelY < window[1] ||
        pixelY >= window[3]
      ) {
        return { inside: false, value: null };
      }
      const index =
        ((pixelY - window[1]) * width + (pixelX - window[0])) *
        samplesPerPixel;
      return { inside: true, value: Number(values[index]) };
    },
    close: () => rm(sourcePath, { force: true }),
  };
}

function analysisGrid() {
  const corners = [
    [AOI_BOUNDS[0], AOI_BOUNDS[1]],
    [AOI_BOUNDS[0], AOI_BOUNDS[3]],
    [AOI_BOUNDS[2], AOI_BOUNDS[1]],
    [AOI_BOUNDS[2], AOI_BOUNDS[3]],
  ].map((point) => proj4("EPSG:4326", UTM10, point));
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const west = Math.floor(Math.min(...xs) / COMMON_GRID_METERS) *
    COMMON_GRID_METERS;
  const east = Math.ceil(Math.max(...xs) / COMMON_GRID_METERS) *
    COMMON_GRID_METERS;
  const south = Math.floor(Math.min(...ys) / COMMON_GRID_METERS) *
    COMMON_GRID_METERS;
  const north = Math.ceil(Math.max(...ys) / COMMON_GRID_METERS) *
    COMMON_GRID_METERS;
  return { west, east, south, north };
}

function compareDate(date, sar, viirs) {
  const grid = analysisGrid();
  const accumulator = createMetricAccumulator(CELL_AREA_KM2);

  for (
    let northing = grid.south + COMMON_GRID_METERS / 2;
    northing < grid.north;
    northing += COMMON_GRID_METERS
  ) {
    for (
      let easting = grid.west + COMMON_GRID_METERS / 2;
      easting < grid.east;
      easting += COMMON_GRID_METERS
    ) {
      const [longitude, latitude] = proj4(UTM10, "EPSG:4326", [
        easting,
        northing,
      ]);
      if (
        longitude < AOI_BOUNDS[0] ||
        longitude > AOI_BOUNDS[2] ||
        latitude < AOI_BOUNDS[1] ||
        latitude > AOI_BOUNDS[3]
      ) {
        continue;
      }
      const sarSample = sar.sample(longitude, latitude);
      const viirsSample = viirs.sample(longitude, latitude);
      accumulator.add({
        sienaInside: sarSample.inside,
        sienaValue: sarSample.value,
        viirsInside: viirsSample.inside,
        viirsValue: viirsSample.value,
      });
    }
  }
  const summary = accumulator.summarize();

  const acquisitionGapHours =
    Math.abs(
      new Date(sar.input.acquiredAt).valueOf() -
        new Date(viirs.input.acquiredAt).valueOf(),
    ) / 3_600_000;
  return {
    date,
    commonGridMeters: COMMON_GRID_METERS,
    aoiAreaKm2: round(summary.aoiAreaKm2),
    sienaDetectedAreaKm2: round(summary.sienaDetectedAreaKm2),
    sienaComparableDetectedAreaKm2: round(
      summary.sienaComparableDetectedAreaKm2,
    ),
    viirsFractionalAreaKm2: round(summary.viirsFractionalAreaKm2),
    viirsDetectedAreaUnknownFractionKm2: round(
      summary.viirsDetectedAreaUnknownFractionKm2,
    ),
    coObservedAreaKm2: round(summary.coObservedAreaKm2),
    sharedDetectedAreaKm2: round(summary.sharedDetectedAreaKm2),
    unionDetectedAreaKm2: round(summary.unionDetectedAreaKm2),
    floodDetectionOverlapPercent: round(
      summary.floodDetectionOverlapPercent,
      1,
    ),
    coObservedCoveragePercent: round(summary.coObservedCoveragePercent, 2),
    acquisitionGapHours: round(acquisitionGapHours, 1),
    interpretation:
      "Overlap is intersection over union of flood detections only within co-observed valid cells. It is inter-product agreement, not accuracy.",
  };
}

async function loadHydrograph() {
  const response = await fetch(USGS_API, {
    headers: { "user-agent": "FloodLens-Seattle-Research/1.0" },
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error(`USGS returned HTTP ${response.status}`);
  const payload = await response.json();
  if (!Array.isArray(payload.features) || payload.features.length === 0) {
    throw new Error("USGS returned no Snoqualmie observations");
  }
  const raw = payload.features
    .map((feature) => ({
      time: feature.properties?.time,
      valueCfs: Number(feature.properties?.value),
      approvalStatus: feature.properties?.approval_status,
    }))
    .filter(
      (item) =>
        typeof item.time === "string" && Number.isFinite(item.valueCfs),
    )
    .sort((first, second) => first.time.localeCompare(second.time));
  const hourly = new Map();
  for (const item of raw) {
    const hour = `${item.time.slice(0, 13)}:00:00Z`;
    const existing = hourly.get(hour);
    if (!existing || item.valueCfs > existing.valueCfs) {
      hourly.set(hour, { ...item, time: hour });
    }
  }
  const peak = raw.reduce((highest, item) =>
    item.valueCfs > highest.valueCfs ? item : highest,
  );
  return {
    siteId: "USGS-12144500",
    name: "Snoqualmie River near Snoqualmie, WA",
    center: [47.5450765, -121.8423157],
    parameterCode: "00060",
    unit: "ft³/s",
    floodFlowCfs: 20_000,
    periodStart: "2025-12-07T00:00:00Z",
    periodEnd: "2025-12-19T23:59:59Z",
    aggregation: "Hourly maximum of 15-minute instantaneous observations",
    approvalStatus: [...new Set(raw.map((item) => item.approvalStatus))],
    peak: {
      time: new Date(peak.time).toISOString(),
      valueCfs: peak.valueCfs,
    },
    observations: [...hourly.values()].map((item) => ({
      time: item.time,
      valueCfs: item.valueCfs,
    })),
    sourceUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-12144500/",
    apiUrl: USGS_API,
    floodFlowSourceUrl:
      "https://www.nwrfc.noaa.gov/river/station/flowplot/flowplot.cgi?squw1=",
  };
}

await rm(temporaryDirectory, { recursive: true, force: true });
await mkdir(temporaryDirectory, { recursive: true });
try {
  const opened = new Map();
  for (const product of PRODUCTS) {
    opened.set(`${product.date}:${product.product}`, await openRaster(product));
  }
  const metrics = ["2025-12-14", "2025-12-17"].map((date) =>
    compareDate(
      date,
      opened.get(`${date}:siena`),
      opened.get(`${date}:viirs`),
    ),
  );
  const gauge = await loadHydrograph();
  const generatedAt = new Date().toISOString();
  const inputs = [...opened.values()].map((raster) => raster.input);
  const researchPackage = {
    schemaVersion: 1,
    eventId: "seattle-2025",
    generatedAt,
    analysisArea: {
      name: "Snoqualmie Valley research window",
      bounds: AOI_BOUNDS,
      crs: "EPSG:32610",
      commonGridMeters: COMMON_GRID_METERS,
      headlineComparisonMinimumCoveragePercent:
        HEADLINE_COMPARISON_MINIMUM_COVERAGE_PERCENT,
      purpose:
        "A focused comparison window around the Snoqualmie River and USGS 12144500; it is not the full western Washington event extent.",
    },
    metrics,
    gauge,
    modelReference: {
      id: "fema-nfhl-flood-hazard-zones",
      name: "FEMA National Flood Hazard Layer",
      kind: "wms",
      url: "https://hazards.fema.gov/arcgis/services/public/NFHLWMS/MapServer/WMSServer",
      layers: "12",
      bounds: AOI_BOUNDS,
      attribution: "FEMA National Flood Hazard Layer",
      sourceUrl:
        "https://www.fema.gov/flood-maps/national-flood-hazard-layer",
      description:
        "Regulatory flood-hazard zones derived from Flood Insurance Studies and hydraulic/hydrologic analyses.",
      limitation:
        "This static reference is not a December 2025 simulation, satellite observation, property determination, or ground truth.",
    },
    provenance: {
      methodVersion: "seattle-comparison-v1",
      generatedAt,
      inputs,
      steps: [
        {
          id: "scope",
          label: "Set the research scope",
          kind: "human",
          detail:
            "The Seattle archive and Snoqualmie Valley AOI were selected to connect satellite inundation with a nearby river gauge.",
        },
        {
          id: "provider-classification",
          label: "Use provider classifications",
          kind: "provider",
          detail:
            "SIENA and NOAA produced the flood classifications. FloodLens does not reclassify raw satellite imagery.",
        },
        {
          id: "alignment",
          label: "Align a common grid",
          kind: "deterministic",
          detail:
            "Source rasters are sampled onto a 100 m UTM Zone 10N grid and clipped to the documented analysis area.",
        },
        {
          id: "metrics",
          label: "Calculate transparent comparisons",
          kind: "deterministic",
          detail:
            "Cloud, shadow, snow, ice, and no-data cells are excluded from overlap; VIIRS 101–200 values retain their reported floodwater fractions.",
        },
        {
          id: "publication",
          label: "Validate and prepare for publication",
          kind: "deterministic",
          detail:
            "Schemas, source protocols, checksums, accessibility, and performance budgets are checked locally. Deployment is a separate step and is not implied by package generation.",
        },
        {
          id: "ai-boundary",
          label: "AI-assisted development",
          kind: "ai-assisted",
          detail:
            "AI tools supported code exploration, implementation, testing, and documentation; they did not create or alter provider flood classifications.",
        },
      ],
    },
  };
  const contents = `${JSON.stringify(researchPackage, null, 2)}\n`;
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, contents);
  await writeFile(checksumPath, `${sha256(contents)}  seattle-2025.json\n`);
  console.log(
    `Wrote ${outputPath} (${metrics.length} dates, ${gauge.observations.length} gauge points)`,
  );
  for (const metric of metrics) {
    const agreement =
      metric.coObservedCoveragePercent >=
      HEADLINE_COMPARISON_MINIMUM_COVERAGE_PERCENT
        ? `${metric.floodDetectionOverlapPercent}% overlap`
        : `agreement withheld (${metric.coObservedCoveragePercent}% coverage)`;
    console.log(
      `${metric.date}: SIENA ${metric.sienaDetectedAreaKm2} km², VIIRS ${metric.viirsFractionalAreaKm2} km², ${agreement}`,
    );
  }
  for (const raster of opened.values()) await raster.close();
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
