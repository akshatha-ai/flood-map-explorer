#!/usr/bin/env node

import { createWriteStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { fromFile } from "geotiff";
import { PNG } from "pngjs";
import proj4 from "proj4";
import unzipper from "unzipper";

const R2_BASE =
  "https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev";
const AREA_BOUNDS = [-123.5, 46.5, -121, 49];
const WIDTH = 1000;
const HEIGHT = 1400;
const OUTLINE_RADIUS = 3;
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const temporaryDirectory = "/tmp/flood-map-previews";

const PRODUCTS = [
  {
    date: "2025-12-14",
    product: "siena",
    source: `${R2_BASE}/source/siena/2025-12-14.zip`,
    signature: "20251214T141324_20251214T141349_062312_07CD9C_C253",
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
  },
  {
    date: "2025-12-17",
    product: "viirs",
    source: `${R2_BASE}/source/viirs/2025-12-17/VIIRS-Flood-1day-GLB011_v2r1_blend_s202512171844257_e202512172229098_c202512180303427.tif`,
    geographicBounds: [-135, 45, -120, 60],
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
  const zipPath = `${temporaryDirectory}/${product.date}.zip`;
  await download(product.source, zipPath);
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
  const tiffPath = `${temporaryDirectory}/${product.date}-viirs.tif`;
  await download(product.source, tiffPath);
  const tiff = await fromFile(tiffPath);
  return { tiff, cleanup: () => rm(tiffPath, { force: true }) };
}

function mix(start, end, amount) {
  const t = Math.max(0, Math.min(1, amount));
  return start.map((value, index) =>
    Math.round(value + (end[index] - value) * t),
  );
}

function pixelStyle(product, value) {
  if (product === "siena") {
    if (value === 1) return [37, 93, 245, 125];
    if (value === 3) return [255, 58, 78, 205];
    return [0, 0, 0, 0];
  }
  if (value === 99) return [37, 99, 235, 135];
  if (value > 100 && value <= 200) {
    const fraction = (value - 100) / 100;
    return fraction < 0.5
      ? mix([76, 218, 239, 190], [255, 205, 55, 220], fraction * 2)
      : mix([255, 205, 55, 220], [255, 64, 52, 235], (fraction - 0.5) * 2);
  }
  if (value === 30) return [128, 137, 145, 50];
  if (value === 20 || value === 27) return [215, 241, 244, 70];
  return [0, 0, 0, 0];
}

function isFlood(product, value) {
  return product === "siena"
    ? value === 3
    : value > 100 && value <= 200;
}

function applyFloodOutline(png, mask, product) {
  const outline =
    product === "siena" ? [116, 6, 27, 255] : [130, 45, 5, 255];
  const outlined = new Uint8Array(mask.length);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      if (!mask[y * WIDTH + x]) continue;
      for (let offsetY = -OUTLINE_RADIUS; offsetY <= OUTLINE_RADIUS; offsetY += 1) {
        for (let offsetX = -OUTLINE_RADIUS; offsetX <= OUTLINE_RADIUS; offsetX += 1) {
          if (offsetX * offsetX + offsetY * offsetY > OUTLINE_RADIUS ** 2) continue;
          const targetX = x + offsetX;
          const targetY = y + offsetY;
          if (
            targetX >= 0 &&
            targetX < WIDTH &&
            targetY >= 0 &&
            targetY < HEIGHT
          ) {
            outlined[targetY * WIDTH + targetX] = 1;
          }
        }
      }
    }
  }
  for (let index = 0; index < outlined.length; index += 1) {
    if (!outlined[index] || mask[index]) continue;
    const output = index * 4;
    png.data[output] = outline[0];
    png.data[output + 1] = outline[1];
    png.data[output + 2] = outline[2];
    png.data[output + 3] = outline[3];
  }
}

async function render(product) {
  const { tiff, cleanup } = await openProduct(product);
  try {
    const image = await tiff.getImage();
    const project = sourceProjection(image.getGeoKeys());
    const [originX, originY] = image.getOrigin();
    const [resolutionX, resolutionY] = image.getResolution();
    const sampleBounds = overlap(AREA_BOUNDS, product.geographicBounds);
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
    const values = await image.readRasters({
      window,
      width: WIDTH,
      height: HEIGHT,
      interleave: true,
    });
    const png = new PNG({ width: WIDTH, height: HEIGHT });
    const floodMask = new Uint8Array(WIDTH * HEIGHT);
    const north = latitudeToMercator(AREA_BOUNDS[3]);
    const south = latitudeToMercator(AREA_BOUNDS[1]);
    let floodPixels = 0;

    for (let outputY = 0; outputY < HEIGHT; outputY += 1) {
      const latitude = mercatorToLatitude(
        north + (south - north) * ((outputY + 0.5) / HEIGHT),
      );
      for (let outputX = 0; outputX < WIDTH; outputX += 1) {
        const longitude =
          AREA_BOUNDS[0] +
          (AREA_BOUNDS[2] - AREA_BOUNDS[0]) * ((outputX + 0.5) / WIDTH);
        const outputIndex = outputY * WIDTH + outputX;
        if (!intersects([longitude, latitude], product.geographicBounds)) continue;
        const [x, y] = project([longitude, latitude]);
        const pixelX = (x - originX) / resolutionX;
        const pixelY = (y - originY) / resolutionY;
        const readX = Math.max(
          0,
          Math.min(
            WIDTH - 1,
            Math.round(
              ((pixelX - window[0]) / (window[2] - window[0])) * (WIDTH - 1),
            ),
          ),
        );
        const readY = Math.max(
          0,
          Math.min(
            HEIGHT - 1,
            Math.round(
              ((pixelY - window[1]) / (window[3] - window[1])) * (HEIGHT - 1),
            ),
          ),
        );
        const value = values[readY * WIDTH + readX];
        const style = pixelStyle(product.product, value);
        const pngIndex = outputIndex * 4;
        png.data[pngIndex] = style[0];
        png.data[pngIndex + 1] = style[1];
        png.data[pngIndex + 2] = style[2];
        png.data[pngIndex + 3] = style[3];
        if (isFlood(product.product, value)) {
          floodMask[outputIndex] = 1;
          floodPixels += 1;
        }
      }
    }

    applyFloodOutline(png, floodMask, product.product);

    const outputPath = resolve(
      root,
      `public/data/previews/${product.date}-${product.product}.png`,
    );
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(
      outputPath,
      PNG.sync.write(png, { colorType: 6, deflateLevel: 9 }),
    );
    console.log(
      `${product.date} ${product.product}: ${floodPixels} flood pixels -> ${outputPath}`,
    );
  } finally {
    await tiff.close();
    await cleanup();
  }
}

await mkdir(temporaryDirectory, { recursive: true });
for (const product of PRODUCTS) await render(product);
await rm(temporaryDirectory, { recursive: true, force: true });
