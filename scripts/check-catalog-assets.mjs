#!/usr/bin/env node

import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { validateCatalog } from "./lib/ingestion-utils.mjs";

const root = resolve(import.meta.dirname, "..");
const publicDirectory = resolve(root, "public");
const dataDirectory = resolve(publicDirectory, "data");
const catalog = JSON.parse(
  await readFile(resolve(dataDirectory, "catalog.json"), "utf8"),
);
const errors = validateCatalog(catalog);
const requireEventManifests =
  process.env.FLOODLENS_REQUIRE_EVENT_MANIFESTS === "1";
let relativeLayers = 0;

for (const event of catalog.events) {
  try {
    await access(resolve(dataDirectory, "events", event.id, "manifest.json"));
  } catch {
    if (requireEventManifests) {
      errors.push(`${event.id}: per-event manifest is missing`);
    }
  }
  for (const entry of event.dates) {
    for (const observation of Object.values(entry.observations)) {
      for (const layer of observation.layers) {
        if (!layer.url.startsWith("data/")) continue;
        relativeLayers += 1;
        const localPath = resolve(publicDirectory, layer.url);
        if (!localPath.startsWith(`${publicDirectory}/`)) {
          errors.push(`${observation.id}: local layer escapes public directory`);
          continue;
        }
        try {
          await access(localPath);
        } catch {
          errors.push(`${observation.id}: missing local layer ${layer.url}`);
        }
      }
    }
  }
}

if (catalog.events.some((event) => event.id === "seattle-2025")) {
  try {
    const researchPath = resolve(
      dataDirectory,
      "research",
      "seattle-2025.json",
    );
    const contents = await readFile(researchPath, "utf8");
    const research = JSON.parse(contents);
    const sidecar = await readFile(`${researchPath}.sha256`, "utf8");
    const digest = createHash("sha256").update(contents).digest("hex");
    if (
      research.schemaVersion !== 1 ||
      research.eventId !== "seattle-2025" ||
      !Array.isArray(research.metrics) ||
      research.metrics.length < 2 ||
      !Array.isArray(research.gauge?.observations) ||
      research.gauge.observations.length < 2
    ) {
      errors.push("seattle-2025: research package structure is invalid");
    }
    if (!sidecar.includes(digest)) {
      errors.push("seattle-2025: research package checksum does not match");
    }
  } catch (error) {
    errors.push(
      `seattle-2025: research package is missing or unreadable (${error instanceof Error ? error.message : error})`,
    );
  }
}

// Every bundled national asset must match its immutable processing record.
for (const day of catalog.events.find(event=>event.id==='us-daily')?.dates??[]) {
  let manifest;
  try { manifest=JSON.parse(await readFile(resolve(dataDirectory,'national',day.date,'manifest.json'),'utf8')); }
  catch (error) { if(error.code==='ENOENT' && Object.values(day.observations).every(o=>o.layers.every(l=>l.url.startsWith('https://'))))continue;errors.push(`${day.date}: missing national manifest`);continue; }
  for (const source of Object.values(manifest.sources).flat()) {
    const path=resolve(publicDirectory,source.url);
    if(!path.startsWith(publicDirectory+'/')){errors.push('Invalid national asset path');continue;}
    try {
      const bytes=await readFile(path);
      if(bytes.length!==source.bytes || createHash('sha256').update(bytes).digest('hex')!==source.sha256 || source.losslessVerified!==true)errors.push(`${source.sourceFile}: raster provenance mismatch`);
    } catch {errors.push(`${source.sourceFile}: missing raster`);}
  }
}

if (errors.length > 0) {
  throw new Error(`Catalog integrity failed:\n- ${errors.join("\n- ")}`);
}
console.log(
  `Catalog integrity passed (${catalog.events.length} events, ${relativeLayers} bundled layers).`,
);
