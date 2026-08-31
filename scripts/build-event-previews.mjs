#!/usr/bin/env node

import { spawn } from "node:child_process";
import { access, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  atomicWriteJson,
  safeHttpsUrl,
  sha256,
  validateCatalog,
} from "./lib/ingestion-utils.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const dataDirectory = resolve(
  root,
  process.env.FLOODLENS_DATA_DIR || "public/data",
);
const catalogPath = resolve(dataDirectory, "catalog.json");
const previewSourcesPath = resolve(dataDirectory, ".preview-sources.json");
const tileIndexPath = resolve(
  root,
  "scripts/data/viirs-tile-footprints.json",
);
const maximumPreviews = Math.max(
  1,
  Math.min(64, Number(process.env.FLOODLENS_MAX_PREVIEWS) || 6),
);
const assetBase = (process.env.FLOODLENS_ASSET_BASE || "").replace(/\/$/, "");

function outputUrl(relativePath) {
  return assetBase ? `${assetBase}/${relativePath}` : `data/${relativePath}`;
}

function normalizePublishedLayerUrls(catalog) {
  if (!assetBase) return false;
  let changed = false;
  for (const event of catalog.events) {
    for (const entry of event.dates) {
      for (const observation of Object.values(entry.observations ?? {})) {
        for (const layer of observation.layers ?? []) {
          if (!layer.url.startsWith("data/events/")) continue;
          layer.url = `${assetBase}/${layer.url.slice("data/".length)}`;
          changed = true;
        }
      }
    }
  }
  return changed;
}

async function needsPreview(observation) {
  if (observation?.status === "processing") return true;
  if (observation?.status !== "available" || observation.layers?.length === 0) {
    return false;
  }
  for (const layer of observation.layers) {
    if (!layer.url.startsWith("data/events/")) continue;
    try {
      await access(resolve(root, "public", layer.url));
    } catch {
      return true;
    }
  }
  return false;
}

function runPreviewBuilder(configurationPath) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      ["scripts/build-previews.mjs", "--config", configurationPath],
      {
        cwd: root,
        stdio: "inherit",
      },
    );
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`Preview renderer exited with status ${code}`));
    });
  });
}

async function imageChecksums(directory) {
  const assets = [];
  async function visit(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
      } else if (/\.(?:png|webp)$/i.test(entry.name)) {
        const contents = await readFile(path);
        assets.push({
          path: relative(dataDirectory, path).replaceAll("\\", "/"),
          bytes: contents.byteLength,
          sha256: sha256(contents),
        });
      }
    }
  }
  await visit(directory);
  return assets.sort((first, second) => first.path.localeCompare(second.path));
}

const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
const normalizedPublishedUrls = normalizePublishedLayerUrls(catalog);
let previewSources = [];
try {
  const payload = JSON.parse(await readFile(previewSourcesPath, "utf8"));
  if (Array.isArray(payload?.observations)) previewSources = payload.observations;
} catch {
  // Catalogs created before the source sidecar use their primary source URL.
}
const previewSourcesByObservation = new Map(
  previewSources.map((entry) => [
    `${entry.eventId}:${entry.date}`,
    entry.candidates,
  ]),
);
const tileRows = JSON.parse(await readFile(tileIndexPath, "utf8"));
const tileBounds = new Map(
  tileRows.map(([tile, west, south, east, north]) => [
    tile,
    [west, south, east, north],
  ]),
);
const jobs = [];

for (const event of catalog.events) {
  if (event.status === "archive") continue;
  for (const entry of event.dates) {
    const observation = entry.observations?.viirs;
    if (!(await needsPreview(observation))) {
      continue;
    }
    const sidecarCandidates = previewSourcesByObservation.get(
      `${event.id}:${entry.date}`,
    );
    const candidates =
      sidecarCandidates?.length > 0
        ? sidecarCandidates
        : [
            {
              tile: observation.sourceUrl.match(/-(GLB\d{3})_/)?.[1],
              url: observation.sourceUrl,
            },
          ];
    for (const [index, candidate] of candidates.entries()) {
      if (jobs.length >= maximumPreviews) break;
      const source = safeHttpsUrl(candidate.url, [
        "noaa-jpss.s3.amazonaws.com",
      ]);
      const geographicBounds = candidate.bounds ?? tileBounds.get(candidate.tile);
      if (!source || !geographicBounds) continue;
      const relativePath = `events/${event.id}/${entry.date}-viirs-${index + 1}.png`;
      jobs.push({
        event,
        entry,
        observation,
        relativePath,
        product: {
          date: entry.date,
          product: "viirs",
          source,
          geographicBounds,
          displayBounds: event.bounds,
          width: 1_000,
          height: 1_000,
          output: `public/data/${relativePath}`,
        },
      });
    }
    if (jobs.length >= maximumPreviews) break;
  }
  if (jobs.length >= maximumPreviews) break;
}

if (jobs.length === 0) {
  await rm(previewSourcesPath, { force: true });
  if (normalizedPublishedUrls) {
    const errors = validateCatalog(catalog);
    if (errors.length > 0) {
      throw new Error(`Preview catalog validation failed:\n- ${errors.join("\n- ")}`);
    }
    await atomicWriteJson(catalogPath, catalog);
    for (const event of catalog.events) {
      await atomicWriteJson(
        resolve(dataDirectory, "events", event.id, "manifest.json"),
        event,
      );
    }
  }
  await atomicWriteJson(resolve(dataDirectory, "assets.json"), {
    generatedAt: new Date().toISOString(),
    assets: await imageChecksums(dataDirectory),
  });
  console.log("No VIIRS event previews require processing.");
  process.exit(0);
}

const configurationPath = resolve(
  dataDirectory,
  `.event-preview-jobs-${process.pid}.json`,
);
await writeFile(
  configurationPath,
  `${JSON.stringify(jobs.map((job) => job.product), null, 2)}\n`,
);
try {
  await runPreviewBuilder(configurationPath);
} finally {
  await rm(configurationPath, { force: true });
}

const completed = new Map();
for (const job of jobs) {
  const key = `${job.event.id}:${job.entry.date}`;
  const layers = completed.get(key) ?? [];
  layers.push({
    kind: "image",
    url: outputUrl(job.relativePath),
    bounds: job.event.bounds,
    attribution: "NOAA/JPSS VIIRS",
  });
  completed.set(key, layers);
}

for (const event of catalog.events) {
  for (const entry of event.dates) {
    const layers = completed.get(`${event.id}:${entry.date}`);
    if (!layers || !entry.observations?.viirs) continue;
    entry.observations.viirs.status = "available";
    entry.observations.viirs.layers = layers;
    entry.observations.viirs.qualityNote =
      `${layers.length} NOAA VIIRS source tile${layers.length === 1 ? "" : "s"} rendered for this event area. Clouds, terrain, and mixed pixels remain visible limitations.`;
  }
}

catalog.generatedAt = new Date().toISOString();
const errors = validateCatalog(catalog);
if (errors.length > 0) {
  throw new Error(`Preview catalog validation failed:\n- ${errors.join("\n- ")}`);
}
await atomicWriteJson(catalogPath, catalog);
for (const event of catalog.events) {
  await atomicWriteJson(
    resolve(dataDirectory, "events", event.id, "manifest.json"),
    event,
  );
}
await rm(previewSourcesPath, { force: true });
await atomicWriteJson(resolve(dataDirectory, "assets.json"), {
  generatedAt: new Date().toISOString(),
  assets: await imageChecksums(dataDirectory),
});
console.log(`Published ${jobs.length} VIIRS event preview layer(s).`);
