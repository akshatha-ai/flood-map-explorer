import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import type {
  Bounds,
  EventDate,
  FloodEvent,
  Observation,
  ProductKey,
  SeattleResearchPackage,
} from '../types'

interface MapFocus {
  center: [latitude: number, longitude: number]
  zoom: number
  label: string
  hasCoverage: boolean
}

interface FloodMapProps {
  event: FloodEvent
  entry: EventDate
  focus?: MapFocus | null
  research?: SeattleResearchPackage | null
}

const PRODUCTS: ProductKey[] = ['sar', 'viirs']

function leafletBounds(bounds: Bounds): L.LatLngBoundsExpression {
  return [
    [bounds[1], bounds[0]],
    [bounds[3], bounds[2]],
  ]
}

function providerName(observation?: Observation) {
  if (!observation) return 'No observation'
  if (observation.provider === 'gfm') return 'Copernicus GFM SAR'
  if (observation.provider === 'siena') return 'SIENA radar map'
  return 'NOAA/JPSS VIIRS'
}

function productSubtitle(product: ProductKey, observation?: Observation) {
  if (!observation) return `No ${product === 'sar' ? 'radar' : 'optical'} coverage`
  if (observation.provider === 'gfm')
    return 'Near-real-time Sentinel-1 ensemble flood extent'
  if (observation.provider === 'siena')
    return 'Fine detail from a selected Sentinel-1 pass'
  return 'Broad optical floodwater fraction composited daily'
}

function ProductMiniLegend({ observation }: { observation?: Observation }) {
  if (!observation) return null
  return (
    <div className="map-mini-legend" aria-label={`${observation.label} legend`}>
      {observation.legend.slice(0, 4).map((item) => (
        <span key={`${item.label}-${item.value}`}>
          <i style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  )
}

async function addObservationLayers(
  map: L.Map,
  observation: Observation,
  opacity: number,
  signal: AbortSignal,
) {
  const layers: L.Layer[] = []
  for (const source of observation.layers) {
    if (signal.aborted) break
    if (source.kind === 'image') {
      const bounds = source.bounds ?? observation.bounds
      const image = L.imageOverlay(
        new URL(source.url, document.baseURI).href,
        leafletBounds(bounds),
        { opacity, interactive: false },
      ).addTo(map)
      layers.push(image)
      continue
    }
    const response = await fetch(source.url, { signal })
    if (!response.ok) {
      throw new Error(`Tile metadata returned HTTP ${response.status}`)
    }
    const tileJson = (await response.json()) as {
      tiles?: string[]
      attribution?: string
      minzoom?: number
      maxzoom?: number
    }
    if (!tileJson.tiles?.[0]) throw new Error('Tile metadata has no tile URL')
    const tiles = L.tileLayer(tileJson.tiles[0], {
      opacity,
      minZoom: tileJson.minzoom,
      maxZoom: tileJson.maxzoom ?? 18,
      attribution: source.attribution ?? tileJson.attribution ?? '',
      crossOrigin: true,
    }).addTo(map)
    layers.push(tiles)
  }
  return layers
}

export function FloodMap({ event, entry, focus, research }: FloodMapProps) {
  const sarContainerRef = useRef<HTMLDivElement>(null)
  const viirsContainerRef = useRef<HTMLDivElement>(null)
  const mapsRef = useRef<Partial<Record<ProductKey, L.Map>>>({})
  const layersRef = useRef<Partial<Record<ProductKey, L.Layer[]>>>({})
  const crosshairsRef = useRef<Partial<Record<ProductKey, L.CircleMarker>>>({})
  const modelLayersRef = useRef<Partial<Record<ProductKey, L.TileLayer.WMS>>>(
    {},
  )
  const [mapsReady, setMapsReady] = useState(false)
  const [mobileProduct, setMobileProduct] = useState<ProductKey>('sar')
  const [loadedObservation, setLoadedObservation] = useState<
    Record<ProductKey, string>
  >({ sar: '', viirs: '' })
  const [opacity, setOpacity] = useState<Record<ProductKey, number>>({
    sar: 0.9,
    viirs: 0.9,
  })
  const [modelVisible, setModelVisible] = useState(false)
  const [modelOpacity, setModelOpacity] = useState(0.45)

  const observations = entry.observations
  const observationKey = useMemo(
    () =>
      PRODUCTS.map((product) => observations[product]?.id ?? 'missing').join(
        '|',
      ),
    [observations],
  )

  useEffect(() => {
    if (!sarContainerRef.current || !viirsContainerRef.current) return
    const makeMap = (
      container: HTMLDivElement,
      product: ProductKey,
    ): L.Map => {
      const map = L.map(container, {
        zoomControl: product === 'sar',
        minZoom: 2,
        maxZoom: 16,
        worldCopyJump: true,
        maxBounds: [
          [-85, -180],
          [85, 180],
        ],
        maxBoundsViscosity: 0.5,
      })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap contributors',
      }).addTo(map)
      if (product === 'viirs') {
        L.control.zoom({ position: 'topright' }).addTo(map)
      }
      L.control.scale({
        imperial: false,
        position: product === 'sar' ? 'bottomleft' : 'bottomright',
      }).addTo(map)
      map.fitBounds(leafletBounds(event.bounds), { padding: [12, 12] })
      return map
    }

    const sar = makeMap(sarContainerRef.current, 'sar')
    const viirs = makeMap(viirsContainerRef.current, 'viirs')
    mapsRef.current = { sar, viirs }

    let syncing = false
    const sync = (source: L.Map, target: L.Map) => {
      if (syncing) return
      syncing = true
      target.setView(source.getCenter(), source.getZoom(), { animate: false })
      syncing = false
    }
    const syncFromSar = () => sync(sar, viirs)
    const syncFromViirs = () => sync(viirs, sar)
    sar.on('move zoom', syncFromSar)
    viirs.on('move zoom', syncFromViirs)

    const showLinkedPosition = (mapEvent: L.LeafletMouseEvent) => {
      PRODUCTS.forEach((product) => {
        const map = mapsRef.current[product]
        if (!map) return
        let marker = crosshairsRef.current[product]
        if (!marker) {
          marker = L.circleMarker(mapEvent.latlng, {
            radius: 7,
            weight: 2,
            color: '#ffffff',
            fillColor: '#164f48',
            fillOpacity: 0.9,
            interactive: false,
          }).addTo(map)
          crosshairsRef.current[product] = marker
        } else {
          marker.setLatLng(mapEvent.latlng)
        }
      })
    }
    sar.on('mousemove', showLinkedPosition)
    viirs.on('mousemove', showLinkedPosition)
    const readyFrame = window.requestAnimationFrame(() => setMapsReady(true))

    return () => {
      window.cancelAnimationFrame(readyFrame)
      sar.off('move zoom', syncFromSar)
      viirs.off('move zoom', syncFromViirs)
      sar.off('mousemove', showLinkedPosition)
      viirs.off('mousemove', showLinkedPosition)
      sar.remove()
      viirs.remove()
      mapsRef.current = {}
      layersRef.current = {}
      crosshairsRef.current = {}
      modelLayersRef.current = {}
    }
    // Maps are initialized once. Event navigation is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!mapsReady) return
    PRODUCTS.forEach((product) => {
      mapsRef.current[product]?.fitBounds(leafletBounds(event.bounds), {
        padding: [12, 12],
      })
    })
  }, [event.id, event.bounds, mapsReady])

  useEffect(() => {
    if (!mapsReady || !focus) return
    PRODUCTS.forEach((product) => {
      mapsRef.current[product]?.setView(focus.center, focus.zoom, {
        animate: true,
      })
    })
  }, [focus, mapsReady])

  useEffect(() => {
    if (!mapsReady) return
    const controller = new AbortController()
    PRODUCTS.forEach((product) => {
      layersRef.current[product]?.forEach((layer) => layer.remove())
      layersRef.current[product] = []
      const map = mapsRef.current[product]
      const observation = observations[product]
      if (!map || !observation || observation.status === 'unavailable') return
      addObservationLayers(
        map,
        observation,
        opacity[product],
        controller.signal,
      )
        .then((layers) => {
          if (controller.signal.aborted) return
          layersRef.current[product] = layers
          setLoadedObservation((current) => ({
            ...current,
            [product]: observation.id,
          }))
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setLoadedObservation((current) => ({
            ...current,
            [product]: `error:${observation.id}`,
          }))
        })
    })
    return () => {
      controller.abort()
      PRODUCTS.forEach((product) => {
        layersRef.current[product]?.forEach((layer) => layer.remove())
        layersRef.current[product] = []
      })
    }
  }, [mapsReady, observationKey, observations, opacity])

  useEffect(() => {
    Object.values(modelLayersRef.current).forEach((layer) => layer.remove())
    modelLayersRef.current = {}
    const reference = research?.modelReference
    if (!mapsReady || !modelVisible || !reference) return
    PRODUCTS.forEach((product) => {
      const map = mapsRef.current[product]
      if (!map) return
      modelLayersRef.current[product] = L.tileLayer
        .wms(reference.url, {
          layers: reference.layers,
          format: 'image/png',
          transparent: true,
          version: '1.3.0',
          crs: L.CRS.EPSG4326,
          opacity: modelOpacity,
          attribution: reference.attribution,
        })
        .addTo(map)
    })
    return () => {
      Object.values(modelLayersRef.current).forEach((layer) => layer.remove())
      modelLayersRef.current = {}
    }
  }, [mapsReady, modelOpacity, modelVisible, research])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      Object.values(mapsRef.current).forEach((map) => map.invalidateSize())
    }, 0)
    return () => window.clearTimeout(timeout)
  }, [mobileProduct])

  const goToZone = (center: [number, number], zoom: number) => {
    PRODUCTS.forEach((product) =>
      mapsRef.current[product]?.setView(center, zoom, { animate: true }),
    )
  }

  const resetMaps = () => {
    PRODUCTS.forEach((product) =>
      mapsRef.current[product]?.fitBounds(leafletBounds(event.bounds), {
        padding: [12, 12],
      }),
    )
  }

  const productLoadState = (product: ProductKey) => {
    const observation = observations[product]
    if (!observation || observation.status === 'unavailable') return 'missing'
    if (loadedObservation[product] === observation.id) return 'ready'
    if (loadedObservation[product] === `error:${observation.id}`) return 'error'
    return 'loading'
  }

  return (
    <section className="comparison-card" aria-label="Linked flood map comparison">
      <div className="comparison-toolbar">
        <div>
          <span className="linked-badge">
            <i />
            Maps are linked
          </span>
          <p>Move or zoom either map—the other follows the same place.</p>
        </div>
        <button type="button" className="reset-button" onClick={resetMaps}>
          Reset to {event.region}
        </button>
      </div>

      {focus && !focus.hasCoverage && (
        <div className="no-coverage-banner" role="status">
          <strong>{focus.label}</strong> is outside this event package. Both maps
          moved there, but no flood observations are being substituted.
        </div>
      )}

      <div className="place-shortcuts" aria-label="Explore event locations">
        <span>Event zones</span>
        {event.zones.map((zone) => (
          <button
            type="button"
            key={zone.id}
            onClick={() => goToZone(zone.center, zone.zoom)}
            title={zone.description}
          >
            <strong>{zone.name}</strong>
            <small>{zone.description}</small>
          </button>
        ))}
      </div>

      {research && (
        <div className="model-reference-control">
          <div>
            <label>
              <input
                type="checkbox"
                checked={modelVisible}
                onChange={(changeEvent) =>
                  setModelVisible(changeEvent.target.checked)
                }
              />
              <strong>Show FEMA static flood-hazard reference</strong>
            </label>
            <p>
              {research.modelReference.limitation}{' '}
              <a
                href={research.modelReference.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                About the NFHL ↗
              </a>
            </p>
          </div>
          <div className="model-opacity-control">
            <label htmlFor="model-opacity">Reference opacity</label>
            <input
              id="model-opacity"
              type="range"
              min="0.1"
              max="0.8"
              step="0.1"
              disabled={!modelVisible}
              value={modelOpacity}
              onChange={(changeEvent) =>
                setModelOpacity(Number(changeEvent.target.value))
              }
            />
            <span>{Math.round(modelOpacity * 100)}%</span>
          </div>
        </div>
      )}

      <div className="mobile-product-tabs" aria-label="Choose map product">
        {PRODUCTS.map((product) => (
          <button
            type="button"
            key={product}
            className={mobileProduct === product ? 'active' : ''}
            onClick={() => setMobileProduct(product)}
            aria-pressed={mobileProduct === product}
          >
            {providerName(observations[product])}
          </button>
        ))}
      </div>

      <div className="linked-maps">
        {PRODUCTS.map((product) => {
          const observation = observations[product]
          const state = productLoadState(product)
          return (
            <article
              className={`map-panel map-panel-${product} ${
                mobileProduct === product ? 'mobile-active' : ''
              }`}
              key={product}
            >
              <header>
                <span className={`product-mark ${product}`}>
                  {product === 'sar' ? 'SAR' : 'V'}
                </span>
                <div>
                  <h2>{providerName(observation)}</h2>
                  <p>{productSubtitle(product, observation)}</p>
                </div>
                <span className="resolution-badge">
                  {observation ? `${observation.resolutionMeters} m` : '—'}
                </span>
              </header>
              <div className="opacity-control">
                <label htmlFor={`${product}-opacity`}>Overlay</label>
                <input
                  id={`${product}-opacity`}
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={opacity[product]}
                  onChange={(changeEvent) =>
                    setOpacity((current) => ({
                      ...current,
                      [product]: Number(changeEvent.target.value),
                    }))
                  }
                />
                <span>{Math.round(opacity[product] * 100)}%</span>
              </div>
              <div className="single-map-stage">
                <div
                  ref={
                    product === 'sar'
                      ? sarContainerRef
                      : viirsContainerRef
                  }
                  className="single-map"
                  aria-label={`${providerName(observation)} interactive map`}
                />
                <ProductMiniLegend observation={observation} />
                {state === 'loading' && (
                  <span className="map-status" role="status">
                    Loading observation…
                  </span>
                )}
                {state === 'error' && (
                  <span className="map-status error" role="alert">
                    Observation could not be loaded
                  </span>
                )}
                {state === 'missing' && (
                  <div className="map-empty-state" role="status">
                    <strong>No {product === 'sar' ? 'SAR' : 'VIIRS'} coverage</strong>
                    <span>
                      This event is published, but this observation is not yet
                      available.
                    </span>
                  </div>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
