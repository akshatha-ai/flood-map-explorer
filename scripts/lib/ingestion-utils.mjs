import { createHash } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export const GDACS_HOSTS = ["gdacs.org", "www.gdacs.org"];
export const NOAA_HOSTS = ["noaa-jpss.s3.amazonaws.com"];
export const EODC_HOSTS = [
  "stac.eodc.eu",
  "data.eodc.eu",
  "titiler.services.eodc.eu",
];
export const RELIEFWEB_HOSTS = ["api.reliefweb.int", "reliefweb.int"];

export function safeText(value, maximumLength = 500) {
  if (typeof value !== "string") return "";
  const bounded = value.slice(0, maximumLength * 4);
  const withoutMarkup = bounded
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  const decoded = withoutMarkup.replace(
    /&(?:amp|lt|gt|quot|apos|#39|#x27|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi,
    (entity, decimal, hexadecimal) => {
      const named = {
        "&amp;": "&",
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": '"',
        "&apos;": "'",
        "&#39;": "'",
        "&#x27;": "'",
      };
      const lower = entity.toLowerCase();
      if (named[lower]) return named[lower];
      const codePoint = Number.parseInt(decimal ?? hexadecimal, hexadecimal ? 16 : 10);
      return Number.isSafeInteger(codePoint) &&
        codePoint > 0 &&
        codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : "";
    },
  );
  const withoutControls = Array.from(decoded, (character) => {
    const codePoint = character.codePointAt(0);
    return (codePoint < 32 && ![9, 10, 13].includes(codePoint)) ||
      codePoint === 127
      ? " "
      : character;
  }).join("");
  return withoutControls
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximumLength);
}

export function safeHttpsUrl(value, allowedHosts = []) {
  if (typeof value !== "string" || value.length > 4_096) return null;
  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname.toLowerCase();
    const allowed =
      allowedHosts.length === 0 ||
      allowedHosts.some(
        (host) => hostname === host || hostname.endsWith(`.${host}`),
      );
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      !allowed
    ) {
      return null;
    }
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}

export function asIso(value, fallback = null) {
  if (typeof value !== "string" && !(value instanceof Date)) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? fallback : parsed.toISOString();
}

export function normalizeObservationTimestamps(observation) {
  if (!observation || typeof observation !== "object") return observation;
  const normalized = {
    ...observation,
    acquiredAt: asIso(observation.acquiredAt),
  };
  if (Object.hasOwn(observation, "periodEnd")) {
    normalized.periodEnd = asIso(observation.periodEnd);
  }
  return normalized;
}

export function asDate(value, fallback = null) {
  const iso = asIso(value);
  return iso ? iso.slice(0, 10) : fallback;
}

export function clampBounds(value, fallback = null) {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    value.some((coordinate) => !Number.isFinite(coordinate))
  ) {
    return fallback;
  }
  const [west, south, east, north] = value.map(Number);
  if (
    west < -180 ||
    east > 180 ||
    south < -90 ||
    north > 90 ||
    west >= east ||
    south >= north
  ) {
    return fallback;
  }
  return [west, south, east, north];
}

export function boundsIntersect(first, second) {
  return (
    first[0] <= second[2] &&
    first[2] >= second[0] &&
    first[1] <= second[3] &&
    first[3] >= second[1]
  );
}

export function padPointBounds(longitude, latitude, padding = 1.5) {
  const west = Math.max(-180, longitude - padding);
  const east = Math.min(180, longitude + padding);
  const south = Math.max(-90, latitude - padding);
  const north = Math.min(90, latitude + padding);
  return [west, south, east, north];
}

export function centerOfBounds(bounds) {
  return [(bounds[1] + bounds[3]) / 2, (bounds[0] + bounds[2]) / 2];
}

export function boundsFromGeoJson(value, maximumCoordinates = 100_000) {
  const stack = [value?.type === "FeatureCollection" ? value.features : value];
  let count = 0;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;

  while (stack.length > 0 && count <= maximumCoordinates) {
    const item = stack.pop();
    if (!item) continue;
    if (Array.isArray(item)) {
      if (
        item.length >= 2 &&
        Number.isFinite(item[0]) &&
        Number.isFinite(item[1])
      ) {
        const [longitude, latitude] = item;
        if (
          longitude >= -180 &&
          longitude <= 180 &&
          latitude >= -90 &&
          latitude <= 90
        ) {
          west = Math.min(west, longitude);
          south = Math.min(south, latitude);
          east = Math.max(east, longitude);
          north = Math.max(north, latitude);
          count += 1;
        }
      } else {
        for (const child of item) stack.push(child);
      }
      continue;
    }
    if (typeof item === "object") {
      if (item.type === "Feature") stack.push(item.geometry);
      else if (item.type === "FeatureCollection") stack.push(item.features);
      else if (item.type === "GeometryCollection") stack.push(item.geometries);
      else if (item.coordinates) stack.push(item.coordinates);
    }
  }

  if (count === 0 || count > maximumCoordinates) return null;
  if (west === east) {
    west = Math.max(-180, west - 0.25);
    east = Math.min(180, east + 0.25);
  }
  if (south === north) {
    south = Math.max(-90, south - 0.25);
    north = Math.min(90, north + 0.25);
  }
  return clampBounds([west, south, east, north]);
}

function requestLabel(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "remote provider";
  }
}

async function boundedText(response, maximumBytes) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maximumBytes) {
    throw new Error(`Response exceeded ${maximumBytes} bytes`);
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximumBytes) {
      await reader.cancel();
      throw new Error(`Response exceeded ${maximumBytes} bytes`);
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

function retryDelay(response, attempt) {
  const retryAfter = Number(response?.headers?.get("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter >= 0) {
    return Math.min(10_000, retryAfter * 1_000);
  }
  return Math.min(8_000, 500 * 2 ** attempt);
}

export async function fetchText(
  url,
  {
    allowedHosts = [],
    attempts = 3,
    maximumBytes = 5_000_000,
    method = "GET",
    headers = {},
    body,
    timeoutMs = 20_000,
  } = {},
) {
  const safeUrl = safeHttpsUrl(url, allowedHosts);
  if (!safeUrl) throw new Error("Refused unsafe provider URL");
  let lastError;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let response;
    try {
      response = await fetch(safeUrl, {
        body,
        headers: {
          accept: "application/json, application/geo+json, application/xml, text/xml",
          "user-agent": "FloodLens-catalog/1.0",
          ...headers,
        },
        method,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!safeHttpsUrl(response.url, allowedHosts)) {
        throw new Error("Provider redirected to an untrusted host");
      }
      if (!response.ok) {
        const error = new Error(
          `${requestLabel(safeUrl)} returned HTTP ${response.status}`,
        );
        error.status = response.status;
        throw error;
      }
      return await boundedText(response, maximumBytes);
    } catch (error) {
      lastError = error;
      const retryable =
        attempt + 1 < attempts &&
        (!error.status || RETRYABLE_STATUS.has(error.status));
      if (!retryable) break;
      await new Promise((resolve) =>
        setTimeout(resolve, retryDelay(response, attempt)),
      );
    }
  }
  throw lastError ?? new Error(`${requestLabel(safeUrl)} request failed`);
}

export async function fetchJson(url, options = {}) {
  const text = await fetchText(url, options);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${requestLabel(url)} returned invalid JSON`);
  }
}

export async function mapLimit(values, concurrency, worker) {
  const results = new Array(values.length);
  let nextIndex = 0;
  const runners = Array.from(
    { length: Math.min(Math.max(1, concurrency), values.length) },
    async () => {
      while (nextIndex < values.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await worker(values[index], index);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export async function atomicWriteJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${process.pid}.tmp`;
  const payload = `${JSON.stringify(value, null, 2)}\n`;
  await writeFile(temporaryPath, payload, { encoding: "utf8", mode: 0o644 });
  try {
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
  return sha256(payload);
}

function assert(condition, path, message, errors) {
  if (!condition) errors.push(`${path}: ${message}`);
}

function validateKeys(value, allowedKeys, path, errors) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(value)) {
    assert(allowed.has(key), `${path}.${key}`, "is not part of the catalog schema", errors);
  }
}

function validateUrl(value, path, errors) {
  assert(Boolean(safeHttpsUrl(value)), path, "must be a safe HTTPS URL", errors);
}

function validateLayerUrl(value, path, errors) {
  const localDataPath =
    typeof value === "string" &&
    value.startsWith("data/") &&
    !value.includes("..") &&
    !value.includes("\\");
  assert(
    localDataPath || Boolean(safeHttpsUrl(value)),
    path,
    "must be a safe HTTPS URL or local data path",
    errors,
  );
}

function validateBounds(value, path, errors) {
  assert(Boolean(clampBounds(value)), path, "must be valid WGS84 bounds", errors);
}

function validateCenter(value, path, errors) {
  assert(
    Array.isArray(value) &&
      value.length === 2 &&
      Number.isFinite(value[0]) &&
      Number.isFinite(value[1]) &&
      value[0] >= -90 &&
      value[0] <= 90 &&
      value[1] >= -180 &&
      value[1] <= 180,
    path,
    "must be a valid [latitude, longitude]",
    errors,
  );
}

function validateObservation(observation, path, errors) {
  assert(observation && typeof observation === "object", path, "must be an object", errors);
  if (!observation || typeof observation !== "object") return;
  validateKeys(
    observation,
    [
      "id",
      "product",
      "provider",
      "label",
      "resolutionMeters",
      "status",
      "bounds",
      "acquiredAt",
      "periodEnd",
      "sourceUrl",
      "sourceOwned",
      "layers",
      "legend",
      "qualityNote",
    ],
    path,
    errors,
  );
  assert(typeof observation.id === "string" && observation.id.length > 0, `${path}.id`, "is required", errors);
  assert(["sar", "viirs"].includes(observation.product), `${path}.product`, "is invalid", errors);
  assert(["siena", "gfm", "viirs"].includes(observation.provider), `${path}.provider`, "is invalid", errors);
  assert(
    (observation.product === "sar" &&
      ["siena", "gfm"].includes(observation.provider)) ||
      (observation.product === "viirs" && observation.provider === "viirs"),
    `${path}.provider`,
    "does not match the product",
    errors,
  );
  assert(typeof observation.label === "string" && observation.label.length > 0, `${path}.label`, "is required", errors);
  assert(Number.isFinite(observation.resolutionMeters) && observation.resolutionMeters > 0, `${path}.resolutionMeters`, "must be positive", errors);
  assert(["available", "processing", "stale", "unavailable"].includes(observation.status), `${path}.status`, "is invalid", errors);
  validateBounds(observation.bounds, `${path}.bounds`, errors);
  assert(observation.acquiredAt === null || ISO_DATETIME.test(observation.acquiredAt), `${path}.acquiredAt`, "must be an ISO timestamp or null", errors);
  if ("periodEnd" in observation) {
    assert(observation.periodEnd === null || ISO_DATETIME.test(observation.periodEnd), `${path}.periodEnd`, "must be an ISO timestamp or null", errors);
  }
  validateUrl(observation.sourceUrl, `${path}.sourceUrl`, errors);
  assert(typeof observation.sourceOwned === "boolean", `${path}.sourceOwned`, "must be boolean", errors);
  assert(Array.isArray(observation.layers), `${path}.layers`, "must be an array", errors);
  for (const [index, layer] of (observation.layers ?? []).entries()) {
    const layerPath = `${path}.layers[${index}]`;
    validateKeys(layer, ["kind", "url", "bounds", "attribution", "crs", "noData", "acquiredAt", "periodEnd", "sourceUrl", "sourceFile", "bytes", "encoding"], layerPath, errors);
    assert(["image", "tilejson", "cog"].includes(layer.kind), `${layerPath}.kind`, "is invalid", errors);
    validateLayerUrl(layer.url, `${layerPath}.url`, errors);
    if (layer.bounds) validateBounds(layer.bounds, `${layerPath}.bounds`, errors);
    if (layer.encoding !== undefined) {
      const encodings = observation.product === "sar" ? ["siena-rgb-flood-2", "siena-rgb-flood-3"] : ["noaa-vfm-packed"];
      assert(encodings.includes(layer.encoding), `${layerPath}.encoding`, "unsupported product encoding", errors);
    }
    if (layer.kind === "cog") {
      validateBounds(layer.bounds, `${layerPath}.bounds`, errors);
      assert(Number.isInteger(layer.crs) && (layer.crs===4326 || layer.crs===3857 || (layer.crs>=32601&&layer.crs<=32660)), `${layerPath}.crs`, "unsupported native projection", errors);
      assert(Number.isInteger(layer.noData) && layer.noData>=0 && layer.noData<=255, `${layerPath}.noData`, "must identify native missing data", errors);
      assert(Number.isInteger(layer.bytes) && layer.bytes>0, `${layerPath}.bytes`, "must give source object length", errors);
      validateUrl(layer.sourceUrl, `${layerPath}.sourceUrl`, errors);
      assert(typeof layer.sourceFile === 'string' && layer.sourceFile.length>0, `${layerPath}.sourceFile`, "required", errors);
      assert(Number.isFinite(Date.parse(layer.acquiredAt)) && Number.isFinite(Date.parse(layer.periodEnd)) && layer.acquiredAt<=layer.periodEnd, `${layerPath}.acquiredAt`, "invalid source interval", errors);
    }
    if ("attribution" in layer) {
      assert(typeof layer.attribution === "string", `${layerPath}.attribution`, "must be text", errors);
    }
  }
  assert(Array.isArray(observation.legend), `${path}.legend`, "must be an array", errors);
  for (const [index, item] of (observation.legend ?? []).entries()) {
    const legendPath = `${path}.legend[${index}]`;
    validateKeys(item, ["label", "color", "value"], legendPath, errors);
    for (const field of ["label", "color", "value"]) {
      assert(typeof item?.[field] === "string" && item[field].length > 0, `${legendPath}.${field}`, "is required", errors);
    }
  }
  if ("qualityNote" in observation) {
    assert(typeof observation.qualityNote === "string", `${path}.qualityNote`, "must be text", errors);
  }
}

function validateEvent(event, path, errors) {
  assert(event && typeof event === "object", path, "must be an object", errors);
  if (!event || typeof event !== "object") return;
  validateKeys(
    event,
    [
      "id",
      "name",
      "country",
      "region",
      "status",
      "severity",
      "source",
      "sourceUrl",
      "updatedAt",
      "startDate",
      "endDate",
      "bounds",
      "center",
      "zoom",
      "summary",
      "caveat",
      "zones",
      "mode",
      "minZoom",
      "domains",
      "dates",
      "news",
    ],
    path,
    errors,
  );
  for (const field of ["id", "name", "country", "region", "source", "summary", "caveat"]) {
    assert(typeof event[field] === "string" && event[field].length > 0, `${path}.${field}`, "is required", errors);
  }
  assert(["active", "monitoring", "archive"].includes(event.status), `${path}.status`, "is invalid", errors);
  assert(["green", "orange", "red", "unknown"].includes(event.severity), `${path}.severity`, "is invalid", errors);
  validateUrl(event.sourceUrl, `${path}.sourceUrl`, errors);
  assert(ISO_DATETIME.test(event.updatedAt), `${path}.updatedAt`, "must be an ISO timestamp", errors);
  assert(ISO_DATE.test(event.startDate), `${path}.startDate`, "must be an ISO date", errors);
  if ("endDate" in event) {
    assert(event.endDate === null || ISO_DATE.test(event.endDate), `${path}.endDate`, "must be an ISO date or null", errors);
  }
  validateBounds(event.bounds, `${path}.bounds`, errors);
  validateCenter(event.center, `${path}.center`, errors);
  assert(Number.isFinite(event.zoom), `${path}.zoom`, "must be numeric", errors);
  assert(Array.isArray(event.zones), `${path}.zones`, "must be an array", errors);
  const zoneIds = new Set();
  for (const [index, zone] of (event.zones ?? []).entries()) {
    const zonePath = `${path}.zones[${index}]`;
    validateKeys(zone, ["id", "name", "description", "center", "zoom", "keywords"], zonePath, errors);
    for (const field of ["id", "name", "description"]) {
      assert(typeof zone?.[field] === "string" && zone[field].length > 0, `${zonePath}.${field}`, "is required", errors);
    }
    assert(!zoneIds.has(zone.id), `${zonePath}.id`, "must be unique within the event", errors);
    zoneIds.add(zone.id);
    validateCenter(zone.center, `${zonePath}.center`, errors);
    assert(Number.isFinite(zone.zoom), `${zonePath}.zoom`, "must be numeric", errors);
    if ("keywords" in zone) {
      assert(Array.isArray(zone.keywords) && zone.keywords.every((keyword) => typeof keyword === "string"), `${zonePath}.keywords`, "must be an array of text", errors);
    }
  }
  assert(Array.isArray(event.dates), `${path}.dates`, "must be an array", errors);
  const eventDates = new Set();
  for (const [index, date] of (event.dates ?? []).entries()) {
    const datePath = `${path}.dates[${index}]`;
    validateKeys(date, ["date", "label", "observations", "revision", "preparedAt", "manifestUrl", "provisional"], datePath, errors);
    if (date.revision !== undefined) assert(/^[a-f0-9]{24}$/.test(date.revision), `${datePath}.revision`, "must be an immutable source fingerprint", errors);
    if (date.preparedAt !== undefined) assert(ISO_DATETIME.test(date.preparedAt), `${datePath}.preparedAt`, "must be an ISO timestamp", errors);
    if (date.manifestUrl !== undefined) validateLayerUrl(date.manifestUrl, `${datePath}.manifestUrl`, errors);
    if (date.provisional !== undefined) assert(typeof date.provisional === "boolean", `${datePath}.provisional`, "must be boolean", errors);
    assert(ISO_DATE.test(date.date), `${datePath}.date`, "must be an ISO date", errors);
    assert(!eventDates.has(date.date), `${datePath}.date`, "must be unique within the event", errors);
    eventDates.add(date.date);
    assert(typeof date.label === "string" && date.label.length > 0, `${datePath}.label`, "is required", errors);
    assert(date.observations && typeof date.observations === "object", `${datePath}.observations`, "must be an object", errors);
    for (const [key, observation] of Object.entries(date.observations ?? {})) {
      assert(["sar", "viirs"].includes(key), `${datePath}.observations.${key}`, "has an invalid product key", errors);
      validateObservation(observation, `${datePath}.observations.${key}`, errors);
      assert(observation.product === key, `${datePath}.observations.${key}.product`, "must match its product key", errors);
    }
  }
  assert(Array.isArray(event.news), `${path}.news`, "must be an array", errors);
  const newsIds = new Set();
  for (const [index, item] of (event.news ?? []).entries()) {
    const newsPath = `${path}.news[${index}]`;
    validateKeys(item, ["id", "title", "source", "url", "publishedAt", "kind"], newsPath, errors);
    assert(typeof item.id === "string" && item.id.length > 0, `${newsPath}.id`, "is required", errors);
    assert(!newsIds.has(item.id), `${newsPath}.id`, "must be unique within the event", errors);
    newsIds.add(item.id);
    assert(typeof item.title === "string" && item.title.length > 0, `${newsPath}.title`, "is required", errors);
    assert(typeof item.source === "string" && item.source.length > 0, `${newsPath}.source`, "is required", errors);
    validateUrl(item.url, `${newsPath}.url`, errors);
    assert(ISO_DATETIME.test(item.publishedAt), `${newsPath}.publishedAt`, "must be an ISO timestamp", errors);
    assert(["official", "humanitarian", "news"].includes(item.kind), `${newsPath}.kind`, "is invalid", errors);
  }
}

export function validateCatalog(catalog) {
  const errors = [];
  assert(catalog && typeof catalog === "object", "catalog", "must be an object", errors);
  if (!catalog || typeof catalog !== "object") return errors;
  validateKeys(catalog, ["schemaVersion", "generatedAt", "health", "events"], "catalog", errors);
  assert(catalog.schemaVersion === 1, "schemaVersion", "must equal 1", errors);
  assert(ISO_DATETIME.test(catalog.generatedAt), "generatedAt", "must be an ISO timestamp", errors);
  assert(catalog.health && typeof catalog.health === "object", "health", "must be an object", errors);
  if (catalog.health) {
    validateKeys(catalog.health, ["status", "checkedAt", "lastSuccessfulUpdate", "message"], "health", errors);
    assert(["healthy", "degraded", "stale"].includes(catalog.health.status), "health.status", "is invalid", errors);
    assert(ISO_DATETIME.test(catalog.health.checkedAt), "health.checkedAt", "must be an ISO timestamp", errors);
    assert(ISO_DATETIME.test(catalog.health.lastSuccessfulUpdate), "health.lastSuccessfulUpdate", "must be an ISO timestamp", errors);
    if ("message" in catalog.health) {
      assert(typeof catalog.health.message === "string", "health.message", "must be text", errors);
    }
  }
  assert(Array.isArray(catalog.events), "events", "must be an array", errors);
  const ids = new Set();
  for (const [index, event] of (catalog.events ?? []).entries()) {
    validateEvent(event, `events[${index}]`, errors);
    assert(!ids.has(event.id), `events[${index}].id`, "must be unique", errors);
    ids.add(event.id);
  }
  return errors;
}
