import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import type { Bounds, FloodDate, ProductKey } from '../types'

interface FloodMapProps {
  entry: FloodDate
  areaBounds: Bounds
}

interface Place {
  label: string
  description: string
  center: L.LatLngExpression
  zoom: number
}

const PLACES: Place[] = [
  {
    label: 'Seattle',
    description: 'Urban shoreline',
    center: [47.6062, -122.3321],
    zoom: 10,
  },
  {
    label: 'Everett',
    description: 'Snohomish River',
    center: [47.9788, -122.2021],
    zoom: 10,
  },
  {
    label: 'Skagit Valley',
    description: 'Low-lying farmland',
    center: [48.42, -122.33],
    zoom: 10,
  },
  {
    label: 'Snoqualmie Valley',
    description: 'River floodplain',
    center: [47.55, -121.86],
    zoom: 10,
  },
]

const MAP_LABELS: Record<
  ProductKey,
  { title: string; subtitle: string; badge: string }
> = {
  siena: {
    title: 'SIENA radar map',
    subtitle: 'Fine detail from one Sentinel-1 pass',
    badge: '30 m',
  },
  viirs: {
    title: 'VIIRS daily map',
    subtitle: 'Broad optical view composited over one day',
    badge: '375 m',
  },
}

function leafletBounds(bounds: Bounds): L.LatLngBoundsExpression {
  return [
    [bounds[1], bounds[0]],
    [bounds[3], bounds[2]],
  ]
}

function ProductMiniLegend({ product }: { product: ProductKey }) {
  const items =
    product === 'siena'
      ? [
          ['#ff3a4e', 'Detected flood'],
          ['#255df5', 'Earlier water'],
        ]
      : [
          ['#ff5339', 'Higher flood fraction'],
          ['#4cdaef', 'Lower flood fraction'],
          ['#2563eb', 'Normal water'],
        ]
  return (
    <div className="map-mini-legend" aria-label={`${MAP_LABELS[product].title} legend`}>
      {items.map(([color, label]) => (
        <span key={label}>
          <i style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  )
}

export function FloodMap({ entry, areaBounds }: FloodMapProps) {
  const sienaContainerRef = useRef<HTMLDivElement>(null)
  const viirsContainerRef = useRef<HTMLDivElement>(null)
  const mapsRef = useRef<Partial<Record<ProductKey, L.Map>>>({})
  const overlaysRef = useRef<Partial<Record<ProductKey, L.ImageOverlay>>>({})
  const crosshairsRef = useRef<Partial<Record<ProductKey, L.CircleMarker>>>({})
  const [mapsReady, setMapsReady] = useState(false)
  const [mobileProduct, setMobileProduct] = useState<ProductKey>('siena')
  const [loadedPreview, setLoadedPreview] = useState<Record<ProductKey, string>>({
    siena: '',
    viirs: '',
  })

  useEffect(() => {
    if (!sienaContainerRef.current || !viirsContainerRef.current) return

    const limits: L.LatLngBoundsExpression = [
      [45.5, -125.5],
      [50.2, -116.5],
    ]
    const makeMap = (
      container: HTMLDivElement,
      product: ProductKey,
    ): L.Map => {
      const map = L.map(container, {
        zoomControl: product === 'siena',
        minZoom: 6,
        maxZoom: 14,
        maxBounds: limits,
        maxBoundsViscosity: 1,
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
        position: product === 'siena' ? 'bottomleft' : 'bottomright',
      }).addTo(map)
      map.fitBounds(leafletBounds(areaBounds), { padding: [12, 12] })
      return map
    }

    const siena = makeMap(sienaContainerRef.current, 'siena')
    const viirs = makeMap(viirsContainerRef.current, 'viirs')
    mapsRef.current = { siena, viirs }

    let syncing = false
    const sync = (source: L.Map, target: L.Map) => {
      if (syncing) return
      syncing = true
      target.setView(source.getCenter(), source.getZoom(), { animate: false })
      syncing = false
    }
    const syncFromSiena = () => sync(siena, viirs)
    const syncFromViirs = () => sync(viirs, siena)
    siena.on('move zoom', syncFromSiena)
    viirs.on('move zoom', syncFromViirs)

    const showLinkedPosition = (event: L.LeafletMouseEvent) => {
      ;(['siena', 'viirs'] as ProductKey[]).forEach((product) => {
        const map = mapsRef.current[product]
        if (!map) return
        let marker = crosshairsRef.current[product]
        if (!marker) {
          marker = L.circleMarker(event.latlng, {
            radius: 7,
            weight: 2,
            color: '#ffffff',
            fillColor: '#164f48',
            fillOpacity: 0.9,
            interactive: false,
          }).addTo(map)
          crosshairsRef.current[product] = marker
        } else {
          marker.setLatLng(event.latlng)
        }
      })
    }
    siena.on('mousemove', showLinkedPosition)
    viirs.on('mousemove', showLinkedPosition)
    const readyFrame = window.requestAnimationFrame(() => setMapsReady(true))

    return () => {
      window.cancelAnimationFrame(readyFrame)
      siena.off('move zoom', syncFromSiena)
      viirs.off('move zoom', syncFromViirs)
      siena.off('mousemove', showLinkedPosition)
      viirs.off('mousemove', showLinkedPosition)
      siena.remove()
      viirs.remove()
      mapsRef.current = {}
      overlaysRef.current = {}
      crosshairsRef.current = {}
    }
  }, [areaBounds])

  useEffect(() => {
    if (!mapsReady) return
    ;(['siena', 'viirs'] as ProductKey[]).forEach((product) => {
      overlaysRef.current[product]?.remove()
      const map = mapsRef.current[product]
      if (!map) return
      const previewUrl = new URL(entry[product].previewUrl, document.baseURI).href
      const overlay = L.imageOverlay(
        previewUrl,
        leafletBounds(entry[product].bounds),
        {
          opacity: 0.9,
          interactive: false,
        },
      )
      overlay.on('load', () =>
        setLoadedPreview((current) => ({
          ...current,
          [product]: entry[product].previewUrl,
        })),
      )
      overlay.on('error', () =>
        setLoadedPreview((current) => ({
          ...current,
          [product]: `error:${entry[product].previewUrl}`,
        })),
      )
      overlay.addTo(map)
      overlaysRef.current[product] = overlay
    })
  }, [entry, mapsReady])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      Object.values(mapsRef.current).forEach((map) => map.invalidateSize())
    }, 0)
    return () => window.clearTimeout(timeout)
  }, [mobileProduct])

  const goToPlace = (place: Place) => {
    Object.values(mapsRef.current).forEach((map) =>
      map.setView(place.center, place.zoom, { animate: true }),
    )
  }

  const resetMaps = () => {
    Object.values(mapsRef.current).forEach((map) =>
      map.fitBounds(leafletBounds(areaBounds), { padding: [12, 12] }),
    )
  }

  const productLoadState = (product: ProductKey) => {
    if (loadedPreview[product] === entry[product].previewUrl) return 'ready'
    if (loadedPreview[product] === `error:${entry[product].previewUrl}`)
      return 'error'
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
          Reset to Washington
        </button>
      </div>

      <div className="place-shortcuts" aria-label="Explore featured locations">
        <span>Jump to</span>
        {PLACES.map((place) => (
          <button
            type="button"
            key={place.label}
            onClick={() => goToPlace(place)}
            title={place.description}
          >
            <strong>{place.label}</strong>
            <small>{place.description}</small>
          </button>
        ))}
      </div>

      <div className="mobile-product-tabs" aria-label="Choose map product">
        {(['siena', 'viirs'] as ProductKey[]).map((product) => (
          <button
            type="button"
            key={product}
            className={mobileProduct === product ? 'active' : ''}
            onClick={() => setMobileProduct(product)}
            aria-pressed={mobileProduct === product}
          >
            {MAP_LABELS[product].title}
          </button>
        ))}
      </div>

      <div className="linked-maps">
        {(['siena', 'viirs'] as ProductKey[]).map((product) => (
          <article
            className={`map-panel map-panel-${product} ${
              mobileProduct === product ? 'mobile-active' : ''
            }`}
            key={product}
          >
            <header>
              <span className={`product-mark ${product}`}>{product === 'siena' ? 'S1' : 'V'}</span>
              <div>
                <h2>{MAP_LABELS[product].title}</h2>
                <p>{MAP_LABELS[product].subtitle}</p>
              </div>
              <span className="resolution-badge">{MAP_LABELS[product].badge}</span>
            </header>
            <div className="single-map-stage">
              <div
                ref={product === 'siena' ? sienaContainerRef : viirsContainerRef}
                className="single-map"
                aria-label={`${MAP_LABELS[product].title} interactive map`}
              />
              <ProductMiniLegend product={product} />
              {productLoadState(product) === 'loading' && (
                <span className="map-status" role="status">
                  Loading map overlay…
                </span>
              )}
              {productLoadState(product) === 'error' && (
                <span className="map-status error" role="alert">
                  Overlay unavailable
                </span>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
