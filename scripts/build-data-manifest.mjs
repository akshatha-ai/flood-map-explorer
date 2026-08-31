#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fromUrl } from "geotiff";

const NOAA_BASE = "https://noaa-jpss.s3.amazonaws.com";
const NOAA_PREFIX = "JPSS_Blended_Products/VFM_1day_GLB/TIF";
const S3_NAMESPACE = "http://s3.amazonaws.com/doc/2006-03-01/";
const TARGET_BOUNDS = [-123.5, 46.5, -121, 49];

const SIENA_SCENES = {
  "2025-12-14": {
    filename:
      "SIENA_2classes_RGB_S1A_IW_GRDH_1SDV_20251214T141324_20251214T141349_062312_07CD9C_C253_sigma0_vv_30m_cog.tif",
    url: "https://floodtrace-cogs.s3.us-east-2.amazonaws.com/2025-12-14/SIENA_2classes_RGB_S1A_IW_GRDH_1SDV_20251214T141324_20251214T141349_062312_07CD9C_C253_sigma0_vv_30m_cog.tif",
    bounds: [-122.55449038685873, 46.886065730103496, -118.78653619412236, 48.92828402432376],
    acquiredAt: "2025-12-14T14:13:24Z",
  },
  "2025-12-17": {
    filename:
      "SIENA_2classes_RGB_S1C_IW_GRDH_1SDV_20251217T015314_20251217T015339_005485_00AECC_1AE3_sigma0_vv_30m_cog.tif",
    url: "https://floodtrace-cogs.s3.us-east-2.amazonaws.com/2025-12-17/SIENA_2classes_RGB_S1C_IW_GRDH_1SDV_20251217T015314_20251217T015339_005485_00AECC_1AE3_sigma0_vv_30m_cog.tif",
    bounds: [-122.70486468031191, 47.08152680216246, -118.85807309363571, 49.12493397976767],
    acquiredAt: "2025-12-17T01:53:14Z",
  },
};

function intersects(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function readXmlValues(xml, tagName) {
  const matcher = new RegExp(
    `<(?:\\w+:)?${tagName}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tagName}>`,
    "g",
  );
  return [...xml.matchAll(matcher)].map((match) =>
    match[1]
      .replaceAll("&amp;", "&")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">"),
  );
}

async function listNoaaTiffs(date) {
  const [year, month, day] = date.split("-");
  const prefix = `${NOAA_PREFIX}/${year}/${month}/${day}/`;
  const url = `${NOAA_BASE}/?list-type=2&prefix=${encodeURIComponent(prefix)}&max-keys=1000`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`NOAA listing failed (${response.status})`);
  const xml = await response.text();
  if (!xml.includes(S3_NAMESPACE)) {
    throw new Error("Unexpected NOAA S3 listing format");
  }
  return readXmlValues(xml, "Key")
    .filter((key) => key.toLowerCase().endsWith(".tif"))
    .map((key) => `${NOAA_BASE}/${key}`);
}

async function inspectTiff(url) {
  const tiff = await fromUrl(url, { cacheSize: 65536, blockSize: 65536 });
  const image = await tiff.getImage();
  const bounds = image.getBoundingBox();
  await tiff.close();
  return {
    url,
    filename: url.slice(url.lastIndexOf("/") + 1),
    bounds,
    width: image.getWidth(),
    height: image.getHeight(),
  };
}

async function findSeattleViirs(date) {
  const urls = await listNoaaTiffs(date);
  process.stdout.write(`Inspecting ${urls.length} VIIRS tiles for ${date}`);

  for (let index = 0; index < urls.length; index += 8) {
    const batch = urls.slice(index, index + 8);
    const results = await Promise.allSettled(batch.map(inspectTiff));
    const match = results
      .filter((result) => result.status === "fulfilled")
      .map((result) => result.value)
      .find((tile) => intersects(tile.bounds, TARGET_BOUNDS));
    process.stdout.write(".");
    if (match) {
      process.stdout.write(` ${match.filename}\n`);
      return match;
    }
  }

  process.stdout.write("\n");
  throw new Error(`No VIIRS tile intersects Seattle for ${date}`);
}

function viirsAcquisition(filename) {
  const match = filename.match(/_s(\d{8})(\d{6})\d?/);
  if (!match) return null;
  const [, day, time] = match;
  return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}Z`;
}

async function main() {
  const dates = Object.keys(SIENA_SCENES);
  const viirsTiles = await Promise.all(dates.map(findSeattleViirs));
  const manifest = {
    generatedAt: new Date().toISOString(),
    area: {
      name: "Seattle and western Washington",
      center: [47.6062, -122.3321],
      bounds: TARGET_BOUNDS,
    },
    dates: dates.map((date, index) => ({
      date,
      eventLabel: date === "2025-12-14" ? "Early event" : "Later event",
      siena: {
        product: "SIENA Sentinel-1 SAR",
        resolutionMeters: 30,
        ...SIENA_SCENES[date],
      },
      viirs: {
        product: "NOAA/JPSS VIIRS 1-day composite",
        resolutionMeters: 375,
        ...viirsTiles[index],
        acquiredAt: viirsAcquisition(viirsTiles[index].filename),
      },
    })),
    legends: {
      siena: [
        { label: "Pre-event water", color: "#2251ff", value: "1" },
        { label: "Flood inundation", color: "#ff334f", value: "3" },
      ],
      viirs: [
        { label: "Normal open water", color: "#2463eb", value: "99" },
        { label: "Lower flood fraction", color: "#60dff5", value: "101–149" },
        { label: "Higher flood fraction", color: "#ff493d", value: "150–200" },
        { label: "Cloud / no observation", color: "#a7adb8", value: "30" },
      ],
    },
  };

  const here = dirname(fileURLToPath(import.meta.url));
  const output = resolve(here, "../public/data/manifest.json");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Wrote ${output}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
