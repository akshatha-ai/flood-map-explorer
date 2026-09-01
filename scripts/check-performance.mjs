#!/usr/bin/env node

import { gzipSync } from "node:zlib";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const assetDirectory = resolve(root, "dist/assets");
const publicData = resolve(root, "public/data");
const budgets = {
  javascriptGzip: 135_000,
  cssGzip: 18_000,
  catalog: 1_000_000,
  researchPackage: 150_000,
  overlay: 900_000,
};

const files = await readdir(assetDirectory);
let javascriptGzip = 0;
let cssGzip = 0;
for (const filename of files) {
  const contents = await readFile(join(assetDirectory, filename));
  if (filename.endsWith(".js")) javascriptGzip += gzipSync(contents).byteLength;
  if (filename.endsWith(".css")) cssGzip += gzipSync(contents).byteLength;
}
const catalog = (await readFile(resolve(publicData, "catalog.json"))).byteLength;
const researchPackage = (
  await readFile(resolve(publicData, "research/seattle-2025.json"))
).byteLength;

let largestOverlay = { path: "", bytes: 0 };
async function inspectOverlays(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await inspectOverlays(path);
    } else if (/\.(?:png|webp)$/i.test(entry.name)) {
      const bytes = (await readFile(path)).byteLength;
      if (bytes > largestOverlay.bytes) largestOverlay = { path, bytes };
    }
  }
}
await inspectOverlays(publicData);

const measurements = {
  javascriptGzip,
  cssGzip,
  catalog,
  researchPackage,
  overlay: largestOverlay.bytes,
};
const failures = Object.entries(measurements).filter(
  ([name, bytes]) => bytes > budgets[name],
);
console.log(
  `Performance budgets: JS ${javascriptGzip} B gzip, CSS ${cssGzip} B gzip, catalog ${catalog} B, research ${researchPackage} B, largest overlay ${largestOverlay.bytes} B`,
);
if (failures.length > 0) {
  throw new Error(
    failures
      .map(
        ([name, bytes]) =>
          `${name} is ${bytes} bytes (budget ${budgets[name]} bytes)`,
      )
      .join("; "),
  );
}
