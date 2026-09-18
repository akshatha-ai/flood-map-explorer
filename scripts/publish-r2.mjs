#!/usr/bin/env node

import { verifyRasterHost } from "./verify-raster-host.mjs";
import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const sourceDirectory = resolve(root, "public/data");
const bucket = process.env.R2_BUCKET || "flood-map-data";
const prefix = (process.env.R2_PREFIX || "derived").replace(/^\/|\/$/g, "");

const contentTypes = {
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".tif": "image/tiff; application=geotiff; profile=cloud-optimized",
};

async function filesIn(directory) {
  const files = [];
  async function visit(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (!entry.name.startsWith(".")) files.push(path);
    }
  }
  await visit(directory);
  return files;
}

function putObject(file) {
  const relativePath = relative(sourceDirectory, file).replaceAll("\\", "/");
  const key = `${prefix}/${relativePath}`;
  const contentType = contentTypes[extname(file)] || "application/octet-stream";
  const cacheControl =
    relativePath === "catalog.json" || relativePath === "health.json"
      ? "no-cache, max-age=0"
      : "public, max-age=3600";
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.platform === "win32" ? "npx.cmd" : "npx",
      [
        "--yes",
        "wrangler@4",
        "r2",
        "object",
        "put",
        `${bucket}/${key}`,
        "--file",
        file,
        "--content-type",
        contentType,
        "--cache-control",
        cacheControl,
        "--remote",
      ],
      { cwd: root, stdio: "inherit" },
    );
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`Failed to upload ${relativePath}`));
    });
  });
}

const files = await filesIn(sourceDirectory);
files.sort((first, second) => {
  const firstCatalog = first.endsWith("/catalog.json");
  const secondCatalog = second.endsWith("/catalog.json");
  if (firstCatalog !== secondCatalog) return firstCatalog ? 1 : -1;
  return first.localeCompare(second);
});

for (const [index, file] of files.entries()) {
  console.log(`[${index + 1}/${files.length}] ${relative(sourceDirectory, file)}`);
  if (file.endsWith("/catalog.json")) await verifyRasterHost();
  await putObject(file);
}
console.log(`Published ${files.length} artifacts to r2://${bucket}/${prefix}/`);
