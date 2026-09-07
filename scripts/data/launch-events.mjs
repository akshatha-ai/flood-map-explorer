const R2_BASE = "https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev";
const NOAA_BASE = "https://noaa-jpss.s3.amazonaws.com";
const GFM_DATA_BASE = "https://data.eodc.eu/collections/GFM_LAYERS/flood_extent";
const GFM_TILEJSON = "https://titiler.services.eodc.eu/cog/tilejson.json";
const configuredAssetBase = process.env.FLOODLENS_ASSET_BASE?.replace(/\/$/, "");

function generatedAsset(path) {
  if (configuredAssetBase) {
    try {
      const base = new URL(`${configuredAssetBase}/`);
      if (base.protocol === "https:" && !base.username && !base.password) {
        return new URL(path, base).toString();
      }
    } catch {
      // Use the local public-data path when configuration is invalid.
    }
  }
  return `data/${path}`;
}

export const SAR_LEGEND = [
  { label: "Reference water", color: "#2251ff", value: "reference" },
  { label: "Observed flood extent", color: "#ff334f", value: "flood" },
];
export const GFM_LEGEND = [
  { label: "Observed flood extent", color: "#169eb0", value: "1–254" },
];

export const VIIRS_LEGEND = [
  { label: "Normal open water", color: "#2463eb", value: "99" },
  { label: "Lower flood fraction", color: "#60dff5", value: "101–149" },
  { label: "Higher flood fraction", color: "#ff493d", value: "150–200" },
  { label: "Flood · fraction unavailable", color: "#a832d2", value: "15" },
];

function gfmAsset(date, id) {
  return `${GFM_DATA_BASE}/AS020M/${date.slice(0, 4)}/${date.slice(5, 7)}/${date.slice(8, 10)}/${id}.tif`;
}

function gfmTileJson(asset) {
  const url = new URL(GFM_TILEJSON);
  url.searchParams.set("url", asset);
  url.searchParams.set("return_mask", "True");
  url.searchParams.set(
    "colormap",
    JSON.stringify([[[1, 254], [22, 158, 176]]]),
  );
  return url.toString();
}

const KNOWN_NEPAL_GFM = {
  "2026-08-28": [
    "ENSEMBLE_FLOOD_20260828T122051_VV_AS020M_E033N024T3",
    "ENSEMBLE_FLOOD_20260828T122116_VV_AS020M_E033N024T3",
    "ENSEMBLE_FLOOD_20260828T122116_VV_AS020M_E033N027T3",
    "ENSEMBLE_FLOOD_20260828T122141_VV_AS020M_E033N027T3",
    "ENSEMBLE_FLOOD_20260828T122206_VV_AS020M_E033N027T3",
  ],
  "2026-08-29": [
    "ENSEMBLE_FLOOD_20260829T002626_VV_AS020M_E033N027T3",
    "ENSEMBLE_FLOOD_20260829T002651_VV_AS020M_E033N027T3",
    "ENSEMBLE_FLOOD_20260829T002716_VV_AS020M_E033N024T3",
    "ENSEMBLE_FLOOD_20260829T002716_VV_AS020M_E033N027T3",
  ],
};

function knownNepalGfmObservation(date, ids) {
  const assets = ids.map((id) => gfmAsset(date, id));
  const acquiredAt = `${ids.at(-1).match(/_(\d{8})T(\d{6})_/)?.[1]}T${ids
    .at(-1)
    .match(/_(\d{8})T(\d{6})_/)?.[2]
    .replace(/(\d{2})(\d{2})(\d{2})/, "$1:$2:$3")}Z`;
  return {
    id: `nepal-2026-gfm-${date}`,
    product: "sar",
    provider: "gfm",
    label: "Copernicus GFM ensemble SAR",
    resolutionMeters: 20,
    status: "available",
    bounds: [84.85, 27.15, 85.85, 28.45],
    acquiredAt,
    sourceUrl: assets[0],
    sourceOwned: false,
    layers: assets.map((asset) => ({
      kind: "tilejson",
      url: gfmTileJson(asset),
      attribution: "Copernicus EMS Global Flood Monitoring / EODC",
    })),
    legend: GFM_LEGEND,
    qualityNote: `${ids.length} intersecting GFM products. Advisory flags and reference-water layers remain linked in each source STAC item.`,
  };
}

const seattleDates = [
  {
    date: "2025-12-14",
    label: "Early event",
    sar: {
      archive: "2025-12-14.zip",
      filename:
        "SIENA_2classes_RGB_S1A_IW_GRDH_1SDV_20251214T141324_20251214T141349_062312_07CD9C_C253_sigma0_vv_30m.tif",
      acquiredAt: "2025-12-14T14:13:24Z",
    },
    viirs: {
      filename:
        "VIIRS-Flood-1day-GLB011_v2r1_blend_s202512141821320_e202512142303116_c202512150303314.tif",
      acquiredAt: "2025-12-14T18:21:32Z",
      periodEnd: "2025-12-14T23:03:11Z",
    },
  },
  {
    date: "2025-12-17",
    label: "Later event",
    sar: {
      archive: "2025-12-17.zip",
      filename:
        "SIENA_2classes_RGB_S1C_IW_GRDH_1SDV_20251217T015314_20251217T015339_005485_00AECC_1AE3_sigma0_vv_30m.tif",
      acquiredAt: "2025-12-17T01:53:14Z",
    },
    viirs: {
      filename:
        "VIIRS-Flood-1day-GLB011_v2r1_blend_s202512171844257_e202512172229098_c202512180303427.tif",
      acquiredAt: "2025-12-17T18:44:25Z",
      periodEnd: "2025-12-17T22:29:09Z",
    },
  },
].map((entry) => ({
  date: entry.date,
  label: entry.label,
  observations: {
    sar: {
      id: `seattle-2025-siena-${entry.date}`,
      product: "sar",
      provider: "siena",
      label: "SIENA Sentinel-1 SAR",
      resolutionMeters: 30,
      status: "available",
      bounds: [-123.5, 46.5, -121, 49],
      acquiredAt: entry.sar.acquiredAt,
      sourceUrl: `${R2_BASE}/source/siena/${entry.sar.archive}`,
      sourceOwned: true,
      layers: [
        {
          kind: "image",
          url: generatedAsset(`previews/${entry.date}-siena.png`),
          bounds: [-123.5, 46.5, -121, 49],
          attribution: "SIENA / Copernicus Sentinel-1",
        },
      ],
      legend: SAR_LEGEND,
      qualityNote: `Archived classification: ${entry.sar.filename}`,
    },
    viirs: {
      id: `seattle-2025-viirs-${entry.date}`,
      product: "viirs",
      provider: "viirs",
      label: "NOAA/JPSS VIIRS 1-day composite",
      resolutionMeters: 375,
      status: "available",
      bounds: [-123.5, 46.5, -121, 49],
      acquiredAt: entry.viirs.acquiredAt,
      periodEnd: entry.viirs.periodEnd,
      sourceUrl: `${R2_BASE}/source/viirs/${entry.date}/${entry.viirs.filename}`,
      sourceOwned: true,
      layers: [
        {
          kind: "image",
          url: generatedAsset(`previews/${entry.date}-viirs.png`),
          bounds: [-123.5, 46.5, -121, 49],
          attribution: "NOAA/JPSS VIIRS",
        },
      ],
      legend: VIIRS_LEGEND,
      qualityNote:
        "Daily optical composite; clouds, snow, terrain shadow, and mixed pixels can obscure or mimic flooding.",
    },
  },
}));

const nepalViirsFilename =
  "VIIRS-Flood-1day-GLB089_v2r1_blend_s202608260623038_e202608260910545_c202608270323124.tif";
const nepalViirsObservation = {
  id: "nepal-2026-viirs-2026-08-26",
  product: "viirs",
  provider: "viirs",
  label: "NOAA/JPSS VIIRS 1-day composite",
  resolutionMeters: 375,
  status: "available",
  bounds: [84.5, 26.8, 85.9, 28.6],
  acquiredAt: "2026-08-26T06:23:03Z",
  periodEnd: "2026-08-26T09:10:54Z",
  sourceUrl: `${NOAA_BASE}/JPSS_Blended_Products/VFM_1day_GLB/TIF/2026/08/26/${nepalViirsFilename}`,
  sourceOwned: false,
  layers: [
    {
      kind: "image",
      url: "data/previews/nepal-2026-08-26-viirs.png",
      bounds: [84.5, 26.8, 85.9, 28.6],
      attribution: "NOAA/JPSS VIIRS",
    },
  ],
  legend: VIIRS_LEGEND,
  qualityNote:
    "Cloud and no-observation classes dominate much of this mountain view. Orange pixels are detections, while blank or gray pixels must not be interpreted as dry.",
};

export const LAUNCH_EVENTS = [
  {
    id: "seattle-2025",
    name: "Seattle and western Washington floods",
    country: "United States",
    region: "Washington",
    status: "archive",
    severity: "unknown",
    source: "FloodLens archive",
    sourceUrl: `${R2_BASE}/source/siena/2025-12-14.zip`,
    updatedAt: "2025-12-18T03:03:42Z",
    startDate: "2025-12-14",
    endDate: "2025-12-17",
    bounds: [-123.5, 46.5, -121, 49],
    center: [48.0, -122.35],
    zoom: 9,
    summary:
      "Archived paired SIENA Sentinel-1 and NOAA VIIRS observations for Seattle and western Washington.",
    caveat:
      "These satellite classifications are not emergency warnings. Sensor timing, clouds, terrain, vegetation, and reference water can cause omissions or false detections.",
    zones: [
      {
        id: "seattle",
        name: "Seattle",
        description: "Seattle metropolitan area",
        center: [47.6062, -122.3321],
        zoom: 10,
        keywords: ["King County", "Puget Sound"],
      },
      {
        id: "snoqualmie",
        name: "Snoqualmie Valley",
        description: "Snoqualmie River floodplain",
        center: [47.53, -121.83],
        zoom: 10,
        keywords: ["Carnation", "Duvall"],
      },
    ],
    dates: seattleDates,
    news: [
      {
        id: "seattle-noaa-archive",
        title: "NOAA JPSS VIIRS flood product archive",
        source: "NOAA",
        url: "https://www.ssec.wisc.edu/flood-map-demo/archive-and-training-links/",
        publishedAt: "2025-12-18T00:00:00Z",
        kind: "official",
      },
    ],
  },
  {
    id: "gdacs-fl-1104124",
    name: "Nepal floods",
    country: "Nepal",
    region: "Bagmati Province",
    status: "active",
    severity: "orange",
    source: "GDACS",
    sourceUrl:
      "https://www.gdacs.org/report.aspx?eventid=1104124&episodeid=1&eventtype=FL",
    updatedAt: "2026-08-31T01:10:56Z",
    startDate: "2026-08-26",
    endDate: "2026-08-28",
    bounds: [84.85, 27.15, 85.85, 28.45],
    center: [27.9, 85.3],
    zoom: 8,
    summary:
      "GDACS-reported flood event in Nepal with satellite coverage along the Bhote Koshi–Trishuli corridor and downstream context.",
    caveat:
      "A fast, debris-heavy mountain flood can peak and recede between overpasses. VIIRS pixels are coarse, and these maps do not show casualties, damage, trapped people, road safety, or peak water height.",
    zones: [
      {
        id: "rasuwa",
        name: "Rasuwa",
        description: "Upper Trishuli and mountain corridor",
        center: [28.12, 85.28],
        zoom: 10,
        keywords: ["Trishuli", "Bhote Koshi", "Syabrubesi"],
      },
      {
        id: "nuwakot",
        name: "Nuwakot",
        description: "Downstream Trishuli context",
        center: [27.91, 85.16],
        zoom: 10,
        keywords: ["Bidur", "Trishuli River"],
      },
    ],
    dates: [
      {
        date: "2026-08-26",
        label: "First available VIIRS composite",
        observations: {
          viirs: nepalViirsObservation,
        },
      },
      ...Object.entries(KNOWN_NEPAL_GFM).map(([date, ids]) => ({
        date,
        label:
          date === "2026-08-29"
            ? "Latest SAR compared with Aug 26 VIIRS"
            : "Copernicus GFM SAR observation",
        observations: {
          sar: knownNepalGfmObservation(date, ids),
          ...(date === "2026-08-29" ? { viirs: nepalViirsObservation } : {}),
        },
      })),
    ],
    news: [
      {
        id: "gdacs-fl-1104124-report",
        title: "GDACS flood report for Nepal",
        source: "GDACS",
        url: "https://www.gdacs.org/report.aspx?eventid=1104124&episodeid=1&eventtype=FL",
        publishedAt: "2026-08-31T01:10:56Z",
        kind: "official",
      },
    ],
  },
];
