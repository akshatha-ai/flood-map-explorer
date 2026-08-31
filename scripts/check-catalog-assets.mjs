#!/usr/bin/env node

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

if (errors.length > 0) {
  throw new Error(`Catalog integrity failed:\n- ${errors.join("\n- ")}`);
}
console.log(
  `Catalog integrity passed (${catalog.events.length} events, ${relativeLayers} bundled layers).`,
);
