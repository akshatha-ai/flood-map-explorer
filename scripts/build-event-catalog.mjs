#!/usr/bin/env node
import { attachNational } from './lib/national-catalog.mjs';

import { readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GFM_LEGEND,
  LAUNCH_EVENTS,
  VIIRS_LEGEND,
} from "./data/launch-events.mjs";
import {
  EODC_HOSTS,
  GDACS_HOSTS,
  NOAA_HOSTS,
  RELIEFWEB_HOSTS,
  asDate,
  asIso,
  atomicWriteJson,
  boundsFromGeoJson,
  boundsIntersect,
  centerOfBounds,
  clampBounds,
  fetchJson,
  fetchText,
  mapLimit,
  normalizeObservationTimestamps,
  padPointBounds,
  safeHttpsUrl,
  safeText,
  validateCatalog,
} from "./lib/ingestion-utils.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const outputDirectory = resolve(
  root,
  process.env.FLOODLENS_DATA_DIR || "public/data",
);
const tileIndexPath = resolve(here, "data/viirs-tile-footprints.json");

const GDACS_SEARCH =
  "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH";
const NOAA_BASE = "https://noaa-jpss.s3.amazonaws.com";
const NOAA_PREFIX = "JPSS_Blended_Products/VFM_1day_GLB/TIF";
const EODC_SEARCH = "https://stac.eodc.eu/api/v1/search";
const RELIEFWEB_REPORTS = "https://api.reliefweb.int/v2/reports";

const MAX_EVENTS = boundedInteger(process.env.FLOODLENS_MAX_EVENTS, 16, 2, 30);
const EVENT_LOOKBACK_DAYS = boundedInteger(
  process.env.FLOODLENS_EVENT_LOOKBACK_DAYS,
  60,
  7,
  180,
);
const OBSERVATION_DAYS = boundedInteger(
  process.env.FLOODLENS_OBSERVATION_DAYS,
  4,
  2,
  7,
);
const MAX_GFM_LAYERS_PER_DATE = 12;
const MAX_VIIRS_TILES_PER_EVENT = 4;
const DAY_MS = 86_400_000;

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed)
    ? Math.max(minimum, Math.min(maximum, parsed))
    : fallback;
}

function buildTime() {
  const epoch = Number(process.env.SOURCE_DATE_EPOCH);
  const date = Number.isFinite(epoch) && epoch > 0
    ? new Date(epoch * 1_000)
    : new Date();
  if (Number.isNaN(date.valueOf())) throw new Error("Invalid build timestamp");
  return date;
}

function dateOffset(date, days) {
  return new Date(date.valueOf() + days * DAY_MS).toISOString().slice(0, 10);
}

function severityRank(severity) {
  return { red: 0, orange: 1, green: 2, unknown: 3 }[severity] ?? 3;
}

function statusRank(status) {
  return { active: 0, monitoring: 1, archive: 2 }[status] ?? 3;
}

function zoomForBounds(bounds) {
  const span = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]);
  if (span >= 30) return 3;
  if (span >= 15) return 4;
  if (span >= 7) return 5;
  if (span >= 3) return 6;
  return 7;
}

function cleanId(value, fallback) {
  const id = safeText(String(value ?? ""), 100)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return id || fallback;
}

function sortNews(items) {
  const unique = new Map();
  for (const item of items) {
    if (item?.id && !unique.has(item.id)) unique.set(item.id, item);
  }
  return [...unique.values()].sort(
    (first, second) =>
      second.publishedAt.localeCompare(first.publishedAt) ||
      first.id.localeCompare(second.id),
  );
}

function sortDates(dates) {
  const byDate = new Map();
  for (const entry of dates) {
    if (!entry?.date) continue;
    const existing = byDate.get(entry.date);
    byDate.set(entry.date, existing ? mergeDate(existing, entry) : entry);
  }
  return [...byDate.values()]
    .map((entry) => ({
      date: entry.date,
      label: safeText(entry.label, 100) || "Satellite observation",
      observations: {
        ...(entry.observations?.sar
          ? { sar: normalizeObservationTimestamps(entry.observations.sar) }
          : {}),
        ...(entry.observations?.viirs
          ? {
              viirs: normalizeObservationTimestamps(
                entry.observations.viirs,
              ),
            }
          : {}),
      },
    }))
    .sort((first, second) => first.date.localeCompare(second.date));
}

function mergeDate(base, incoming) {
  const observations = { ...base.observations };
  for (const [product, observation] of Object.entries(
    incoming.observations ?? {},
  )) {
    const existing = observations[product];
    observations[product] =
      existing?.status === "available" && observation?.status === "processing"
        ? existing
        : observation;
  }
  return {
    date: incoming.date,
    label: incoming.label || base.label,
    observations,
  };
}

function mergeEventDates(event, incomingDates) {
  return {
    ...event,
    dates: sortDates([...(event.dates ?? []), ...incomingDates]),
  };
}

async function loadPreviousCatalog() {
  try {
    const parsed = JSON.parse(
      await readFile(resolve(outputDirectory, "catalog.json"), "utf8"),
    );
    return validateCatalog(parsed).length === 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function loadTileIndex() {
  const rows = JSON.parse(await readFile(tileIndexPath, "utf8"));
  if (
    !Array.isArray(rows) ||
    rows.length !== 134 ||
    rows.some(
      (row) =>
        !Array.isArray(row) ||
        row.length !== 5 ||
        !/^GLB\d{3}$/.test(row[0]) ||
        !clampBounds(row.slice(1)),
    )
  ) {
    throw new Error("VIIRS tile footprint index is invalid");
  }
  return rows.map(([id, west, south, east, north]) => ({
    id,
    bounds: [west, south, east, north],
  }));
}

function pointFromFeature(feature) {
  const coordinates = feature?.geometry?.coordinates;
  return feature?.geometry?.type === "Point" &&
    Array.isArray(coordinates) &&
    Number.isFinite(coordinates[0]) &&
    Number.isFinite(coordinates[1])
    ? [coordinates[0], coordinates[1]]
    : null;
}

async function gdacsGeometry(feature) {
  const geometryUrl = safeHttpsUrl(feature?.properties?.url?.geometry, GDACS_HOSTS);
  if (!geometryUrl) return null;
  try {
    const geometry = await fetchJson(geometryUrl, {
      allowedHosts: GDACS_HOSTS,
      attempts: 2,
      maximumBytes: 3_000_000,
      timeoutMs: 15_000,
    });
    return boundsFromGeoJson(geometry);
  } catch {
    return null;
  }
}

function gdacsSeverity(value) {
  const normalized = safeText(value, 20).toLowerCase();
  return ["green", "orange", "red"].includes(normalized)
    ? normalized
    : "unknown";
}

function gdacsEvent(feature, geometryBounds, now, previous) {
  const properties = feature?.properties ?? {};
  const numericId = Number.parseInt(properties.eventid, 10);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return null;

  const point = pointFromFeature(feature);
  const featureBounds = clampBounds(feature?.bbox);
  const fallbackBounds = point
    ? padPointBounds(point[0], point[1])
    : [-180, -60, 180, 75];
  const bounds = geometryBounds ?? featureBounds ?? fallbackBounds;
  const center = point ? [point[1], point[0]] : centerOfBounds(bounds);
  const episodeId = Number.parseInt(properties.episodeid, 10);
  const reportFallback = new URL("https://www.gdacs.org/report.aspx");
  reportFallback.searchParams.set("eventid", String(numericId));
  reportFallback.searchParams.set("eventtype", "FL");
  if (Number.isSafeInteger(episodeId)) {
    reportFallback.searchParams.set("episodeid", String(episodeId));
  }
  const sourceUrl =
    safeHttpsUrl(properties?.url?.report, GDACS_HOSTS) ??
    reportFallback.toString();
  const updatedAt =
    asIso(properties.datemodified) ??
    asIso(properties.todate) ??
    asIso(properties.fromdate) ??
    now.toISOString();
  const startDate = asDate(properties.fromdate, now.toISOString().slice(0, 10));
  const endDate = asDate(properties.todate);
  const country = safeText(properties.country, 80) || "Unknown country";
  const name =
    safeText(properties.name || properties.description, 120) ||
    `Flood in ${country}`;
  const summary =
    safeText(properties.description || properties.htmldescription, 500) ||
    `GDACS-reported flood event in ${country}.`;
  const isCurrent =
    String(properties.iscurrent).toLowerCase() === "true" ||
    (endDate && endDate >= now.toISOString().slice(0, 10));
  const id = `gdacs-fl-${numericId}`;

  return {
    id,
    name,
    country,
    region: country,
    status: isCurrent ? "active" : "monitoring",
    severity: gdacsSeverity(properties.alertlevel),
    source: "GDACS",
    sourceUrl,
    updatedAt,
    startDate,
    endDate,
    bounds,
    center,
    zoom: zoomForBounds(bounds),
    summary,
    caveat:
      "Satellite flood classifications are not emergency warnings and can miss short-lived flooding or produce false detections. Follow local authorities for safety decisions.",
    zones: [
      {
        id: "reported-area",
        name: safeText(properties.polygonlabel, 80) || "Reported area",
        description: `GDACS event area for ${country}`,
        center,
        zoom: Math.min(10, zoomForBounds(bounds) + 2),
        keywords: [
          safeText(properties.iso3, 10),
          safeText(properties.glide, 40),
        ].filter(Boolean),
      },
    ],
    dates: sortDates(previous?.dates ?? []),
    news: sortNews([
      ...(previous?.news ?? []),
      {
        id: `${id}-report`,
        title: `GDACS flood report: ${name}`,
        source: "GDACS",
        url: sourceUrl,
        publishedAt: updatedAt,
        kind: "official",
      },
    ]),
  };
}

async function fetchGdacsEvents(now, previousById, diagnostics) {
  const url = new URL(GDACS_SEARCH);
  url.searchParams.set("eventlist", "FL");
  url.searchParams.set("fromdate", dateOffset(now, -EVENT_LOOKBACK_DAYS));
  url.searchParams.set("todate", dateOffset(now, 1));
  url.searchParams.set("alertlevel", "Green;Orange;Red");

  const payload = await fetchJson(url.toString(), {
    allowedHosts: GDACS_HOSTS,
    maximumBytes: 6_000_000,
    timeoutMs: 25_000,
  });
  if (payload?.type !== "FeatureCollection" || !Array.isArray(payload.features)) {
    throw new Error("GDACS returned an unexpected event collection");
  }

  const deduplicated = new Map();
  for (const feature of payload.features.slice(0, 100)) {
    const properties = feature?.properties;
    if (properties?.eventtype !== "FL") continue;
    const id = Number.parseInt(properties.eventid, 10);
    if (!Number.isSafeInteger(id)) continue;
    const existing = deduplicated.get(id);
    if (
      !existing ||
      String(properties.datemodified ?? "") >
        String(existing.properties?.datemodified ?? "")
    ) {
      deduplicated.set(id, feature);
    }
  }

  const candidates = [...deduplicated.values()]
    .filter((feature) => {
      const properties = feature.properties ?? {};
      const endDate = asDate(properties.todate);
      return (
        String(properties.iscurrent).toLowerCase() === "true" ||
        !endDate ||
        endDate >= dateOffset(now, -2)
      );
    })
    .sort((first, second) => {
      const severity =
        severityRank(gdacsSeverity(first.properties?.alertlevel)) -
        severityRank(gdacsSeverity(second.properties?.alertlevel));
      if (severity !== 0) return severity;
      return (
        String(second.properties?.fromdate ?? "").localeCompare(
          String(first.properties?.fromdate ?? ""),
        ) ||
        Number(first.properties?.eventid) - Number(second.properties?.eventid)
      );
    })
    .slice(0, MAX_EVENTS);

  const geometries = await mapLimit(candidates, 4, gdacsGeometry);
  const events = candidates
    .map((feature, index) => {
      const id = `gdacs-fl-${Number.parseInt(feature.properties?.eventid, 10)}`;
      return gdacsEvent(
        feature,
        geometries[index],
        now,
        previousById.get(id),
      );
    })
    .filter(Boolean);
  diagnostics.gdacs = { ok: true, events: events.length };
  return events;
}

function decodeXml(value) {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

function xmlValue(block, name) {
  const match = block.match(
    new RegExp(`<(?:\\w+:)?${name}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`),
  );
  return match ? decodeXml(match[1].trim()) : "";
}

function viirsTimes(filename) {
  const match = filename.match(
    /_s(\d{8})(\d{6})\d?_e(\d{8})(\d{6})\d?_/,
  );
  if (!match) return { acquiredAt: null, periodEnd: null };
  const timestamp = (date, time) =>
    `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}Z`;
  return {
    acquiredAt: timestamp(match[1], match[2]),
    periodEnd: timestamp(match[3], match[4]),
  };
}

function noaaObjectUrl(key) {
  return `${NOAA_BASE}/${key
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/")}`;
}

async function listNoaaDate(date) {
  const [year, month, day] = date.split("-");
  const prefix = `${NOAA_PREFIX}/${year}/${month}/${day}/`;
  const url = new URL(NOAA_BASE);
  url.searchParams.set("list-type", "2");
  url.searchParams.set("prefix", prefix);
  url.searchParams.set("max-keys", "1000");
  const xml = await fetchText(url.toString(), {
    allowedHosts: NOAA_HOSTS,
    maximumBytes: 2_000_000,
    timeoutMs: 20_000,
  });
  if (!xml.includes("<ListBucketResult")) {
    throw new Error("NOAA returned an unexpected listing");
  }
  return [...xml.matchAll(/<(?:\w+:)?Contents>([\s\S]*?)<\/(?:\w+:)?Contents>/g)]
    .map((match) => {
      const key = xmlValue(match[1], "Key");
      const filename = key.slice(key.lastIndexOf("/") + 1);
      const tile = filename.match(/-(GLB\d{3})_/)?.[1];
      const times = viirsTimes(filename);
      return {
        key,
        filename,
        tile,
        etag: xmlValue(match[1], "ETag").replaceAll('"', ""),
        lastModified: asIso(xmlValue(match[1], "LastModified")),
        size: Number(xmlValue(match[1], "Size")) || null,
        ...times,
      };
    })
    .filter(
      (item) =>
        item.tile &&
        item.key.startsWith(prefix) &&
        item.key.toLowerCase().endsWith(".tif"),
    )
    .sort((first, second) => first.filename.localeCompare(second.filename));
}

function observationDates(now) {
  return Array.from({ length: OBSERVATION_DAYS }, (_, index) =>
    dateOffset(now, -index - 1),
  );
}

async function addNoaaObservations(
  events,
  now,
  tileIndex,
  diagnostics,
  previewSources,
) {
  const dates = observationDates(now);
  const results = await mapLimit(dates, 2, async (date) => {
    try {
      return { date, items: await listNoaaDate(date), error: null };
    } catch (error) {
      return { date, items: [], error };
    }
  });
  const failures = results.filter((result) => result.error);
  diagnostics.noaa = {
    ok: failures.length === 0,
    dates: dates.length,
    failedDates: failures.map((result) => result.date),
  };

  return events.map((event) => {
    if (event.status === "archive") return event;
    const tileIds = new Set(
      tileIndex
        .filter((tile) => boundsIntersect(tile.bounds, event.bounds))
        .map((tile) => tile.id),
    );
    const additions = [];
    for (const result of results) {
      const matches = result.items
        .filter((item) => tileIds.has(item.tile))
        .sort((first, second) => {
          const distance = (item) => {
            const bounds = tileIndex.find((tile) => tile.id === item.tile)?.bounds;
            if (!bounds) return Number.POSITIVE_INFINITY;
            const latitude = (bounds[1] + bounds[3]) / 2;
            const longitude = (bounds[0] + bounds[2]) / 2;
            return (
              (latitude - event.center[0]) ** 2 +
              (longitude - event.center[1]) ** 2
            );
          };
          return distance(first) - distance(second);
        })
        .slice(0, MAX_VIIRS_TILES_PER_EVENT);
      if (matches.length === 0) continue;
      const sourceCandidates = matches.map((item) => ({
        tile: item.tile,
        url: noaaObjectUrl(item.key),
        bounds: tileIndex.find((tile) => tile.id === item.tile)?.bounds,
      }));
      previewSources.push({
        eventId: event.id,
        date: result.date,
        candidates: sourceCandidates,
      });
      const acquiredAt = matches
        .map((item) => item.acquiredAt)
        .filter(Boolean)
        .sort()[0] ?? null;
      const periodEnd = matches
        .map((item) => item.periodEnd)
        .filter(Boolean)
        .sort()
        .at(-1) ?? null;
      additions.push({
        date: result.date,
        label: "NOAA VIIRS daily composite",
        observations: {
          viirs: {
            id: `${event.id}-viirs-${result.date}`,
            product: "viirs",
            provider: "viirs",
            label: "NOAA/JPSS VIIRS 1-day composite",
            resolutionMeters: 375,
            status: "processing",
            bounds: event.bounds,
            acquiredAt,
            periodEnd,
            sourceUrl: noaaObjectUrl(matches[0].key),
            sourceOwned: false,
            layers: [],
            legend: VIIRS_LEGEND,
            qualityNote: `${matches.length} intersecting NOAA VFM tile${matches.length === 1 ? "" : "s"} found (${matches.map((item) => item.tile).join(", ")}). A display preview is not yet published.`,
          },
        },
      });
    }
    return mergeEventDates(event, additions);
  });
}

function stacAsset(item, name) {
  return safeHttpsUrl(item?.assets?.[name]?.href, EODC_HOSTS);
}

function stacSourceUrl(item) {
  const self = item?.links?.find((link) => link?.rel === "self")?.href;
  return (
    safeHttpsUrl(self, EODC_HOSTS) ??
    stacAsset(item, "ensemble_flood_extent")
  );
}

function gfmTileJson(ensembleUrl) {
  const url = new URL("https://titiler.services.eodc.eu/cog/tilejson.json");
  url.searchParams.set("url", ensembleUrl);
  url.searchParams.set("return_mask", "True");
  url.searchParams.set(
    "colormap",
    JSON.stringify([[[1, 254], [22, 158, 176]]]),
  );
  return url.toString();
}

async function queryGfm(event, now) {
  const earliest = dateOffset(now, -OBSERVATION_DAYS - 1);
  const startDate = event.startDate > earliest ? event.startDate : earliest;
  const payload = await fetchJson(EODC_SEARCH, {
    allowedHosts: EODC_HOSTS,
    attempts: 2,
    body: JSON.stringify({
      bbox: event.bounds,
      collections: ["GFM"],
      datetime: `${startDate}T00:00:00Z/${now.toISOString()}`,
      limit: 100,
    }),
    headers: { "content-type": "application/json" },
    maximumBytes: 12_000_000,
    method: "POST",
    timeoutMs: 35_000,
  });
  if (payload?.type !== "FeatureCollection" || !Array.isArray(payload.features)) {
    throw new Error("EODC returned an unexpected STAC collection");
  }

  const groups = new Map();
  for (const item of payload.features.slice(0, 100)) {
    const acquiredAt = asIso(item?.properties?.datetime);
    const bounds = clampBounds(item?.bbox);
    const sourceUrl = stacSourceUrl(item);
    const ensemble = stacAsset(item, "ensemble_flood_extent");
    if (!acquiredAt || !bounds || !sourceUrl || !ensemble) continue;
    const date = acquiredAt.slice(0, 10);
    const values = groups.get(date) ?? [];
    values.push({
      acquiredAt,
      advisory: Boolean(stacAsset(item, "advisory_flags")),
      bounds,
      reference: Boolean(stacAsset(item, "reference_water_mask")),
      sourceUrl,
      tilejson: gfmTileJson(ensemble),
    });
    groups.set(date, values);
  }

  return [...groups.entries()]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([date, rawItems]) => {
      const items = rawItems
        .sort(
          (first, second) =>
            first.acquiredAt.localeCompare(second.acquiredAt) ||
            first.sourceUrl.localeCompare(second.sourceUrl),
        )
        .slice(-MAX_GFM_LAYERS_PER_DATE);
      const latest = items.at(-1);
      return {
        date,
        label: "Copernicus GFM SAR observation",
        observations: {
          sar: {
            id: `${event.id}-gfm-${date}`,
            product: "sar",
            provider: "gfm",
            label: "Copernicus GFM ensemble SAR",
            resolutionMeters: 20,
            status: "available",
            bounds: event.bounds,
            acquiredAt: latest.acquiredAt,
            sourceUrl: latest.sourceUrl,
            sourceOwned: false,
            layers: items.map((item) => ({
              kind: "tilejson",
              url: item.tilejson,
              attribution: "Copernicus EMS Global Flood Monitoring / EODC",
            })),
            legend: GFM_LEGEND,
            qualityNote: `${items.length} intersecting GFM product${items.length === 1 ? "" : "s"}; ${items.filter((item) => item.advisory).length} include advisory flags and ${items.filter((item) => item.reference).length} include reference-water assets.`,
          },
        },
      };
    });
}

async function addGfmObservations(events, now, diagnostics) {
  const candidates = events.filter((event) => event.status !== "archive");
  const results = await mapLimit(candidates, 3, async (event) => {
    try {
      return { event, dates: await queryGfm(event, now), error: null };
    } catch (error) {
      return { event, dates: [], error };
    }
  });
  const resultById = new Map(results.map((result) => [result.event.id, result]));
  const failures = results.filter((result) => result.error);
  diagnostics.gfm = {
    ok: failures.length === 0,
    events: candidates.length,
    failedEvents: failures.map((result) => result.event.id).sort(),
  };
  return events.map((event) => {
    const result = resultById.get(event.id);
    return result ? mergeEventDates(event, result.dates) : event;
  });
}

function reliefWebNews(item) {
  const fields = item?.fields ?? {};
  const url = safeHttpsUrl(fields.url, RELIEFWEB_HOSTS);
  const publishedAt =
    asIso(fields?.date?.original) ??
    asIso(fields?.date?.created) ??
    asIso(fields?.date?.changed);
  const title = safeText(fields.title, 180);
  const sourceField = Array.isArray(fields.source)
    ? fields.source[0]?.name
    : fields.source?.name;
  const source = safeText(sourceField, 100) || "ReliefWeb";
  if (!url || !publishedAt || !title) return null;
  return {
    id: `reliefweb-${cleanId(item.id, title)}`,
    title,
    source,
    url,
    publishedAt,
    kind: "humanitarian",
  };
}

async function queryReliefWeb(event, appName, now) {
  const url = new URL(RELIEFWEB_REPORTS);
  url.searchParams.set("appname", appName);
  const earliest = dateOffset(now, -90);
  const from = event.startDate > earliest ? event.startDate : earliest;
  const payload = await fetchJson(url.toString(), {
    allowedHosts: RELIEFWEB_HOSTS,
    attempts: 2,
    body: JSON.stringify({
      fields: {
        include: ["title", "url", "source.name", "date"],
      },
      filter: {
        operator: "AND",
        conditions: [
          { field: "country", value: [event.country] },
          {
            field: "date.created",
            value: { from: `${from}T00:00:00+00:00` },
          },
        ],
      },
      limit: 5,
      preset: "latest",
      profile: "list",
      query: { fields: ["title"], operator: "AND", value: "flood" },
    }),
    headers: { "content-type": "application/json" },
    maximumBytes: 2_000_000,
    method: "POST",
    timeoutMs: 20_000,
  });
  return Array.isArray(payload?.data)
    ? payload.data.map(reliefWebNews).filter(Boolean)
    : [];
}

async function addReliefWebNews(events, now, diagnostics) {
  const appName = safeText(process.env.RELIEFWEB_APP_NAME, 100);
  if (!appName) {
    diagnostics.reliefWeb = { ok: true, configured: false, events: 0 };
    return events;
  }
  const candidates = events
    .filter((event) => event.status !== "archive")
    .slice(0, 10);
  const results = await mapLimit(candidates, 2, async (event) => {
    try {
      return { event, news: await queryReliefWeb(event, appName, now), error: null };
    } catch (error) {
      return { event, news: [], error };
    }
  });
  const resultById = new Map(results.map((result) => [result.event.id, result]));
  const failures = results.filter((result) => result.error);
  diagnostics.reliefWeb = {
    ok: failures.length === 0,
    configured: true,
    events: candidates.length,
    failedEvents: failures.map((result) => result.event.id).sort(),
  };
  return events.map((event) => {
    const result = resultById.get(event.id);
    return result
      ? { ...event, news: sortNews([...event.news, ...result.news]) }
      : event;
  });
}

function mergeLaunchAndDiscovered(
  launchEvents,
  discoveredEvents,
  previousEvents = [],
) {
  const previousById = new Map(previousEvents.map((event) => [event.id, event]));
  const result = new Map(
    launchEvents.map((event) => {
      const launch = structuredClone(event);
      const previous = previousById.get(event.id);
      return [
        event.id,
        previous
          ? {
              ...launch,
              dates: sortDates([...previous.dates, ...launch.dates]),
              news: sortNews([...previous.news, ...launch.news]),
            }
          : launch,
      ];
    }),
  );
  for (const discovered of discoveredEvents) {
    const curated = result.get(discovered.id);
    if (!curated) {
      result.set(discovered.id, discovered);
      continue;
    }
    result.set(discovered.id, {
      ...discovered,
      name: curated.name,
      region: curated.region,
      bounds: curated.bounds,
      center: curated.center,
      zoom: curated.zoom,
      summary: curated.summary,
      caveat: curated.caveat,
      zones: curated.zones,
      dates: sortDates([...discovered.dates, ...curated.dates]),
      news: sortNews([...curated.news, ...discovered.news]),
    });
  }
  return [...result.values()];
}

function normalizeEvents(events) {
  return events
    .map((event) => ({
      ...event,
      dates: sortDates(event.dates),
      news: sortNews(event.news),
    }))
    .sort(
      (first, second) =>
        statusRank(first.status) - statusRank(second.status) ||
        severityRank(first.severity) - severityRank(second.severity) ||
        second.startDate.localeCompare(first.startDate) ||
        first.id.localeCompare(second.id),
    );
}

function healthForBuild(now, previous, diagnostics, messages) {
  const providers = Object.values(diagnostics);
  const healthy = providers.every((provider) => provider.ok);
  const previousSuccess = asIso(previous?.health?.lastSuccessfulUpdate);
  const lastSuccessfulUpdate = healthy
    ? now.toISOString()
    : previousSuccess ?? now.toISOString();
  const age = now.valueOf() - new Date(lastSuccessfulUpdate).valueOf();
  const status = healthy ? "healthy" : age > DAY_MS ? "stale" : "degraded";
  const message = healthy
    ? "GDACS, NOAA VFM, and EODC GFM ingestion completed."
    : safeText(messages.join(" "), 300) ||
      "One or more providers were unavailable; retained observations remain published.";
  return {
    status,
    checkedAt: now.toISOString(),
    lastSuccessfulUpdate,
    message,
  };
}

async function promoteCatalog(catalog, previewSources) {
  for (const event of catalog.events) {
    await atomicWriteJson(
      resolve(outputDirectory, "events", event.id, "manifest.json"),
      event,
    );
  }
  await atomicWriteJson(
    resolve(outputDirectory, ".preview-sources.json"),
    {
      schemaVersion: 1,
      generatedAt: catalog.generatedAt,
      observations: previewSources.sort(
        (first, second) =>
          first.eventId.localeCompare(second.eventId) ||
          first.date.localeCompare(second.date),
      ),
    },
  );
  await atomicWriteJson(resolve(outputDirectory, "health.json"), catalog.health);
  // Publish the catalog last. A failed preparation leaves the previous
  // catalog addressable while existing preview assets remain untouched.
  await atomicWriteJson(resolve(outputDirectory, "catalog.json"), catalog);
}

async function writeCatalog(catalog, previewSources) {
  const stagingDirectory = resolve(
    outputDirectory,
    `.catalog-build-${process.pid}`,
  );
  await rm(stagingDirectory, { recursive: true, force: true });
  try {
    for (const event of catalog.events) {
      await atomicWriteJson(
        resolve(stagingDirectory, "events", event.id, "manifest.json"),
        event,
      );
    }
    await atomicWriteJson(resolve(stagingDirectory, "health.json"), catalog.health);
    await atomicWriteJson(resolve(stagingDirectory, "catalog.json"), catalog);
    const staged = JSON.parse(
      await readFile(resolve(stagingDirectory, "catalog.json"), "utf8"),
    );
    const errors = validateCatalog(staged);
    if (errors.length > 0) {
      throw new Error(`Catalog validation failed:\n- ${errors.join("\n- ")}`);
    }
    await promoteCatalog(staged, previewSources);
  } finally {
    await rm(stagingDirectory, { recursive: true, force: true });
  }
}

async function validateExistingCatalog() {
  const path = resolve(outputDirectory, "catalog.json");
  const catalog = JSON.parse(await readFile(path, "utf8"));
  const errors = validateCatalog(catalog);
  if (errors.length > 0) {
    throw new Error(`Catalog validation failed:\n- ${errors.join("\n- ")}`);
  }
  console.log(`Validated ${path} (${catalog.events.length} events)`);
}

async function main() {
  if (process.argv.includes("--validate-only")) {
    await validateExistingCatalog();
    return;
  }

  const now = buildTime();
  const previous = await loadPreviousCatalog();
  const previousById = new Map(
    (previous?.events ?? []).map((event) => [event.id, event]),
  );
  const diagnostics = {};
  const messages = [];
  const previewSources = [];
  const tileIndex = await loadTileIndex();

  let discovered;
  try {
    discovered = await fetchGdacsEvents(now, previousById, diagnostics);
  } catch (error) {
    diagnostics.gdacs = { ok: false, events: 0 };
    messages.push(
      "GDACS was unavailable; the previous event set and launch events were retained.",
    );
    discovered = previous?.events ?? [];
    console.warn(`GDACS ingestion degraded: ${safeText(error.message, 180)}`);
  }

  let events = mergeLaunchAndDiscovered(
    LAUNCH_EVENTS,
    discovered,
    previous?.events,
  );
  events = events.filter(event => event.country === 'United States' && event.id !== 'us-daily');
  events = await addNoaaObservations(
    events,
    now,
    tileIndex,
    diagnostics,
    previewSources,
  );
  if (!diagnostics.noaa.ok) {
    messages.push("Some NOAA VFM daily listings were unavailable.");
  }
  events = await addGfmObservations(events, now, diagnostics);
  if (!diagnostics.gfm.ok) {
    messages.push("Some EODC GFM searches were unavailable.");
  }
  events = await addReliefWebNews(events, now, diagnostics);
  if (!diagnostics.reliefWeb.ok) {
    messages.push("Some configured ReliefWeb searches were unavailable.");
  }

  const catalog = {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    health: healthForBuild(now, previous, diagnostics, messages),
    events: (await attachNational({events: [...normalizeEvents(events), ...(previous?.events??[]).filter(event=>event.id==='us-daily')]}, outputDirectory, now)).events,
  };
  const errors = validateCatalog(catalog);
  if (errors.length > 0) {
    throw new Error(`Catalog validation failed:\n- ${errors.join("\n- ")}`);
  }
  await writeCatalog(catalog, previewSources);

  const observationCount = catalog.events.reduce(
    (total, event) =>
      total +
      event.dates.reduce(
        (dateTotal, entry) =>
          dateTotal + Object.keys(entry.observations).length,
        0,
      ),
    0,
  );
  console.log(
    `Wrote ${resolve(outputDirectory, "catalog.json")} (${catalog.events.length} events, ${observationCount} observations, ${catalog.health.status})`,
  );
}

main().catch((error) => {
  console.error(safeText(error?.stack || error?.message || String(error), 4_000));
  process.exitCode = 1;
});
