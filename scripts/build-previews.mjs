#!/usr/bin/env node

import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { parseArgs } from "node:util";
import { fromFile } from "geotiff";
import { PNG } from "pngjs";
import proj4 from "proj4";
import unzipper from "unzipper";
import { pixelStyle, isFlood, sampleClass } from "./lib/raster-style.mjs";

const R2_BASE =
  "https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev";
const WESTERN_WASHINGTON = [-123.5, 46.5, -121, 49];
const NEPAL_CORRIDOR = [84.5, 26.8, 85.9, 28.6];

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const temporaryDirectory = "/tmp/flood-map-previews";

const DEFAULT_PRODUCTS = [
  {
    date: "2025-12-14",
    product: "siena",
    source: `${R2_BASE}/source/siena/2025-12-14.zip`,
    signature: "20251214T141324_20251214T141349_062312_07CD9C_C253",
    displayBounds: WESTERN_WASHINGTON,
    output: "public/data/previews/2025-12-14-siena.png",
    geographicBounds: [
      -122.55449038685873, 46.886065730103496, -118.78653619412236,
      48.92828402432376,
    ],
  },
  {
    date: "2025-12-17",
    product: "siena",
    source: `${R2_BASE}/source/siena/2025-12-17.zip`,
    signature: "20251217T015314_20251217T015339_005485_00AECC_1AE3",
    displayBounds: WESTERN_WASHINGTON,
    output: "public/data/previews/2025-12-17-siena.png",
    geographicBounds: [
      -122.70486468031191, 47.08152680216246, -118.85807309363571,
      49.12493397976767,
    ],
  },
  {
    date: "2025-12-14",
    product: "viirs",
    source: `${R2_BASE}/source/viirs/2025-12-14/VIIRS-Flood-1day-GLB011_v2r1_blend_s202512141821320_e202512142303116_c202512150303314.tif`,
    geographicBounds: [-135, 45, -120, 60],
    displayBounds: WESTERN_WASHINGTON,
    output: "public/data/previews/2025-12-14-viirs.png",
  },
  {
    date: "2025-12-17",
    product: "viirs",
    source: `${R2_BASE}/source/viirs/2025-12-17/VIIRS-Flood-1day-GLB011_v2r1_blend_s202512171844257_e202512172229098_c202512180303427.tif`,
    geographicBounds: [-135, 45, -120, 60],
    displayBounds: WESTERN_WASHINGTON,
    output: "public/data/previews/2025-12-17-viirs.png",
  },
  {
    date: "2026-08-26",
    product: "viirs",
    source:
      "https://noaa-jpss.s3.amazonaws.com/JPSS_Blended_Products/VFM_1day_GLB/TIF/2026/08/26/VIIRS-Flood-1day-GLB089_v2r1_blend_s202608260623038_e202608260910545_c202608270323124.tif",
    geographicBounds: [75, 15, 90, 30],
    displayBounds: NEPAL_CORRIDOR,
    output: "public/data/previews/nepal-2026-08-26-viirs.png",
  },
];

function intersects(point, bounds) {
  return (
    point[0] >= bounds[0] &&
    point[0] <= bounds[2] &&
    point[1] >= bounds[1] &&
    point[1] <= bounds[3]
  );
}

function latitudeToMercator(latitude) {
  return Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360));
}

function mercatorToLatitude(value) {
  return (Math.atan(Math.sinh(value)) * 180) / Math.PI;
}

function sourceProjection(geoKeys) {
  const code = geoKeys?.ProjectedCSTypeGeoKey;
  if (!code || code === 4326) return (point) => point;
  if (code >= 32601 && code <= 32660) {
    const definition = `+proj=utm +zone=${code - 32600} +datum=WGS84 +units=m +no_defs`;
    return (point) => proj4("EPSG:4326", definition, point);
  }
  if (code >= 32701 && code <= 32760) {
    const definition = `+proj=utm +zone=${code - 32700} +south +datum=WGS84 +units=m +no_defs`;
    return (point) => proj4("EPSG:4326", definition, point);
  }
  throw new Error(`Unsupported projection EPSG:${code}`);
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

function overlap(first, second) {
  return [
    Math.max(first[0], second[0]),
    Math.max(first[1], second[1]),
    Math.min(first[2], second[2]),
    Math.min(first[3], second[3]),
  ];
}

async function download(url, path) {
  try {
    const existing = await stat(path);
    if (existing.size > 0) return;
  } catch {
    // Download the missing source.
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  await finished(Readable.fromWeb(response.body).pipe(createWriteStream(path)));
}

async function openSiena(product) {
  const zipPath = product.localArchive ?? `${temporaryDirectory}/${product.date}.zip`;
  if (!product.localArchive) await download(product.source, zipPath);
  const archive = await unzipper.Open.file(zipPath);
  const entry = archive.files.find(
    (candidate) =>
      candidate.path.includes(product.signature) &&
      /SIENA_2classes_RGB.*\.tif$/i.test(candidate.path),
  );
  if (!entry) throw new Error(`No matching SIENA scene for ${product.date}`);
  const tiffPath = `${temporaryDirectory}/${product.date}-siena.tif`;
  await finished(entry.stream().pipe(createWriteStream(tiffPath)));
  const tiff = await fromFile(tiffPath);
  return { tiff, cleanup: () => rm(tiffPath, { force: true }) };
}

async function openProduct(product) {
  if (product.product === "siena") return openSiena(product);
  const tiffPath = `${temporaryDirectory}/${product.output.split("/").pop()}.tif`;
  await download(product.source, tiffPath);
  const tiff = await fromFile(tiffPath);
  return { tiff, cleanup: () => rm(tiffPath, { force: true }) };
}

async function render(product) {
  const { tiff, cleanup } = await openProduct(product);
  try {
    const width = product.width ?? 2000;
    const height = product.height ?? 2800;
    const areaBounds = product.displayBounds;
    const image = await tiff.getImage();
    const project = sourceProjection(image.getGeoKeys());
    const [originX, originY] = image.getOrigin();
    const [resolutionX, resolutionY] = image.getResolution();
    const sampleBounds = overlap(areaBounds, product.geographicBounds);
    if (sampleBounds[0] >= sampleBounds[2] || sampleBounds[1] >= sampleBounds[3]) {
      throw new Error('Display bounds do not intersect source coverage');
    }
    const sourcePoints = geographicGrid(sampleBounds).map(project);
    const pixelPoints = sourcePoints.map(([x, y]) => [
      (x - originX) / resolutionX,
      (y - originY) / resolutionY,
    ]);
    const xs = pixelPoints.map(([x]) => x);
    const ys = pixelPoints.map(([, y]) => y);
    const window = [
      Math.max(0, Math.floor(Math.min(...xs))),
      Math.max(0, Math.floor(Math.min(...ys))),
      Math.min(image.getWidth(), Math.ceil(Math.max(...xs))),
      Math.min(image.getHeight(), Math.ceil(Math.max(...ys))),
    ];
    if (window[0] >= window[2] || window[1] >= window[3]) {
      throw new Error('Display bounds do not intersect source raster');
    }
    const noData = image.getGDALNoData();
    // Read the classification band at native resolution, then sample directly
    // into Web Mercator. Downsampling first loses narrow flood detections.
    const values = await image.readRasters({ window, samples: [0], interleave: true });
    const png = new PNG({ width, height });
    const north = latitudeToMercator(areaBounds[3]);
    const south = latitudeToMercator(areaBounds[1]);
    let floodPixels = 0;

    for (let outputY = 0; outputY < height; outputY += 1) {
      const latitude = mercatorToLatitude(
        north + (south - north) * ((outputY + 0.5) / height),
      );
      for (let outputX = 0; outputX < width; outputX += 1) {
        const longitude =
          areaBounds[0] +
          (areaBounds[2] - areaBounds[0]) * ((outputX + 0.5) / width);
        const outputIndex = outputY * width + outputX;
        if (!intersects([longitude, latitude], product.geographicBounds)) continue;
        const [x, y] = project([longitude, latitude]);
        const pixelX = (x - originX) / resolutionX;
        const pixelY = (y - originY) / resolutionY;
        const value = sampleClass(values, window, pixelX, pixelY);
        const style = pixelStyle(product.product, value, noData);
        const pngIndex = outputIndex * 4;
        png.data[pngIndex] = style[0];
        png.data[pngIndex + 1] = style[1];
        png.data[pngIndex + 2] = style[2];
        png.data[pngIndex + 3] = style[3];
        if (style[3] > 0 && isFlood(product.product, value)) {
          floodPixels += 1;
        }
      }
    }


    const outputPath = resolve(
      root,
      product.output,
    );
    await mkdir(dirname(outputPath), { recursive: true });
    const contents = PNG.sync.write(png, { colorType: 6, deflateLevel: 9 });
    await writeFile(outputPath, contents);
    console.log(
      `${product.date} ${product.product}: ${floodPixels} flood pixels -> ${outputPath}`,
    );
    return {
      date: product.date,
      product: product.product,
      source: product.source,
      output: product.output.replace(/^public\//, ""),
      bounds: areaBounds,
      floodPixels,
      ...(product.product === "viirs" ? { colorReference: "data/reference/VIIRs_375_tile_color.clr", transparentClasses: [0, 1, 16, 17, 100, 255] } : {}),
      width,
      height,
      projection: "EPSG:3857",
      resampling: "nearest native cell; no dilation",
      bytes: contents.byteLength,
      sha256: createHash("sha256").update(contents).digest("hex"),
    };
  } finally {
    await tiff.close();
    await cleanup();
  }
}

const { values } = parseArgs({
  options: {
    config: { type: "string" },
  },
});
const products = values.config
  ? JSON.parse(await readFile(resolve(process.cwd(), values.config), "utf8"))
  : DEFAULT_PRODUCTS;
if (!Array.isArray(products) || products.length === 0) {
  throw new Error("Preview configuration must contain at least one product.");
}
await mkdir(temporaryDirectory, { recursive: true });
let previousPreviews = [];
try { previousPreviews = JSON.parse(await readFile(resolve(root, "public/data/previews/index.json"), "utf8")).previews ?? []; }
catch (error) { if (error.code !== "ENOENT") throw error; }
const generated = [];
for (const product of products) generated.push(await render(product));
const indexPath = resolve(root, "public/data/previews/index.json");
await mkdir(dirname(indexPath), { recursive: true });
await writeFile(
  indexPath,
  `${JSON.stringify(
    { generatedAt: new Date().toISOString(), previews: [...previousPreviews.filter((old) => !generated.some((item) => item.output === old.output)), ...generated] },
    null,
    2,
  )}\n`,
);
// Keep the checksum inventory consistent with regenerated bundled assets.
const assetsPath = resolve(root, 'public/data/assets.json');
let inventory = { assets: [] };
try { inventory = JSON.parse(await readFile(assetsPath, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const assets = new Map(inventory.assets.map((asset) => [asset.path, asset]));
for (const preview of generated) {
  const path = preview.output.replace(/^data\//, '');
  assets.set(path, { path, bytes: preview.bytes, sha256: preview.sha256 });
}
await writeFile(assetsPath, JSON.stringify({
  generatedAt: new Date().toISOString(),
  assets: [...assets.values()].sort((a,b) => a.path.localeCompare(b.path)),
}, null, 2) + '\n');
await rm(temporaryDirectory, { recursive: true, force: true });
