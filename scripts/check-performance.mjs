#!/usr/bin/env node

import { gzipSync } from "node:zlib";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const assetDirectory = resolve(root, "dist/assets");
const publicData = resolve(root, "public/data");
const budgets = {
  javascriptGzip: 135_000,
  lazyJavascriptGzip: 180_000,
  cssGzip: 19_000, // National navigation and evidence inspector; +1 KB over the event-only UI.
  catalog: 1_000_000,
  researchPackage: 150_000,
  overlay: 900_000,
};

const files = await readdir(assetDirectory);
let javascriptGzip = 0;
let lazyJavascriptGzip = 0;
const manifest=JSON.parse(await readFile(resolve(root,'dist/.vite/manifest.json'),'utf8'));
const initial=new Set();
function visit(key) { const entry=manifest[key];if(!entry||initial.has(entry.file))return;initial.add(entry.file);for(const child of entry.imports??[])visit(child) }
for(const [key,entry] of Object.entries(manifest))if(entry.isEntry)visit(key);
let cssGzip = 0;
for (const filename of files) {
  const contents = await readFile(join(assetDirectory, filename));
  if (filename.endsWith(".js")) {
    if(initial.has('assets/'+filename))javascriptGzip+=gzipSync(contents).byteLength;
    else lazyJavascriptGzip+=gzipSync(contents).byteLength;
  }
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
  lazyJavascriptGzip,
  cssGzip,
  catalog,
  researchPackage,
  overlay: largestOverlay.bytes,
};
const failures = Object.entries(measurements).filter(
  ([name, bytes]) => bytes > budgets[name],
);
console.log(
  `Performance budgets: JS ${javascriptGzip} B gzip, lazy JS ${lazyJavascriptGzip} B gzip, CSS ${cssGzip} B gzip, catalog ${catalog} B, research ${researchPackage} B, largest overlay ${largestOverlay.bytes} B`,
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
