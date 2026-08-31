import { useCallback, useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { renderRaster, type RenderedRaster } from '../lib/rasterRenderer'
import type { Bounds, FloodDate, ProductKey, ViewMode } from '../types'

interface FloodMapProps {
  entry: FloodDate
  areaBounds: Bounds
  mode: ViewMode
  onModeChange: (mode: ViewMode) => void
}

type LoadState = Record<ProductKey, 'idle' | 'loading' | 'ready' | 'error'>

const PRODUCT_LABELS: Record<ProductKey, string> = {
  siena: 'SIENA · 30 m',
  viirs: 'VIIRS · 375 m',
}

function leafletBounds(bounds: Bounds): L.LatLngBoundsExpression {
  return [
    [bounds[1], bounds[0]],
    [bounds[3], bounds[2]],
  ]
}

export function FloodMap({
  entry,
  areaBounds,
  mode,
  onModeChange,
}: FloodMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layersRef = useRef<Partial<Record<ProductKey, L.ImageOverlay>>>({})
  const renderedRef = useRef<Partial<Record<ProductKey, RenderedRaster>>>({})
  const modeRef = useRef(mode)
  const splitRef = useRef(50)
  const [mapReady, setMapReady] = useState(false)
  const [split, setSplit] = useState(50)
  const [loadState, setLoadState] = useState<LoadState>({
    siena: 'idle',
    viirs: 'idle',
  })
  const [errors, setErrors] = useState<Partial<Record<ProductKey, string>>>({})

  const updateClips = useCallback(() => {
    const map = mapRef.current
    if (!map) return
    const divider = map.containerPointToLayerPoint([
      (map.getSize().x * splitRef.current) / 100,
      0,
    ]).x

    ;(['siena', 'viirs'] as ProductKey[]).forEach((product) => {
      const layer = layersRef.current[product]
      const image = layer?.getElement()
      const rendered = renderedRef.current[product]
      if (!layer || !image || !rendered) return

      image.style.display =
        modeRef.current === 'compare' || modeRef.current === product ? '' : 'none'
      if (modeRef.current !== 'compare') {
        image.style.clipPath = 'none'
        return
      }

      const west = map.latLngToLayerPoint([
        rendered.bounds[3],
        rendered.bounds[0],
      ]).x
      const east = map.latLngToLayerPoint([
        rendered.bounds[3],
        rendered.bounds[2],
      ]).x
      const width = Math.max(1, east - west)
      const localDivider = Math.max(0, Math.min(width, divider - west))
      image.style.clipPath =
        product === 'siena'
          ? `inset(0 ${width - localDivider}px 0 0)`
          : `inset(0 0 0 ${localDivider}px)`
    })
  }, [])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, {
      zoomControl: true,
      minZoom: 6,
      maxZoom: 14,
      maxBoundsViscosity: 0.7,
    })
    map.createPane('sienaPane')
    map.createPane('viirsPane')
    const sienaPane = map.getPane('sienaPane')
    const viirsPane = map.getPane('viirsPane')
    if (sienaPane) sienaPane.style.zIndex = '430'
    if (viirsPane) viirsPane.style.zIndex = '440'
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors',
    }).addTo(map)
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map)
    map.fitBounds(leafletBounds(areaBounds), { padding: [18, 18] })
    map.on('move zoom resize zoomend moveend', updateClips)
    mapRef.current = map
    setMapReady(true)

    return () => {
      map.off('move zoom resize zoomend moveend', updateClips)
      map.remove()
      mapRef.current = null
    }
  }, [areaBounds, updateClips])

  useEffect(() => {
    modeRef.current = mode
    splitRef.current = split
    updateClips()
  }, [mode, split, updateClips])

  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return
    const controller = new AbortController()

    Object.values(layersRef.current).forEach((layer) => layer.remove())
    Object.values(renderedRef.current).forEach((raster) =>
      URL.revokeObjectURL(raster.objectUrl),
    )
    layersRef.current = {}
    renderedRef.current = {}
    setErrors({})
    setLoadState({ siena: 'loading', viirs: 'loading' })

    const loadProduct = async (product: ProductKey) => {
      try {
        const rendered = await renderRaster(
          entry[product],
          product,
          areaBounds,
          controller.signal,
        )
        if (controller.signal.aborted) {
          URL.revokeObjectURL(rendered.objectUrl)
          return
        }
        const layer = L.imageOverlay(
          rendered.objectUrl,
          leafletBounds(rendered.bounds),
          {
            pane: product === 'siena' ? 'sienaPane' : 'viirsPane',
            opacity: 1,
            interactive: false,
          },
        ).addTo(map)
        renderedRef.current[product] = rendered
        layersRef.current[product] = layer
        setLoadState((current) => ({ ...current, [product]: 'ready' }))
        requestAnimationFrame(updateClips)
      } catch (error) {
        if (controller.signal.aborted) return
        const message =
          error instanceof Error ? error.message : 'Unknown raster loading error'
        setErrors((current) => ({ ...current, [product]: message }))
        setLoadState((current) => ({ ...current, [product]: 'error' }))
      }
    }

    void loadProduct('siena')
    void loadProduct('viirs')

    return () => {
      controller.abort()
      Object.values(layersRef.current).forEach((layer) => layer.remove())
      Object.values(renderedRef.current).forEach((raster) =>
        URL.revokeObjectURL(raster.objectUrl),
      )
      layersRef.current = {}
      renderedRef.current = {}
    }
  }, [areaBounds, entry, mapReady, updateClips])

  const isLoading =
    loadState.siena === 'loading' || loadState.viirs === 'loading'
  const progress =
    (Number(loadState.siena === 'ready') + Number(loadState.viirs === 'ready')) *
    50

  return (
    <section className="map-card" aria-label="Interactive flood map comparison">
      <div className="map-toolbar">
        <div className="mode-switcher" aria-label="Map display mode">
          {(['compare', 'siena', 'viirs'] as ViewMode[]).map((option) => (
            <button
              className={mode === option ? 'active' : ''}
              key={option}
              type="button"
              onClick={() => onModeChange(option)}
              aria-pressed={mode === option}
            >
              {option === 'compare'
                ? 'Swipe compare'
                : option === 'siena'
                  ? 'SIENA only'
                  : 'VIIRS only'}
            </button>
          ))}
        </div>
        <button
          className="reset-button"
          type="button"
          onClick={() =>
            mapRef.current?.fitBounds(leafletBounds(areaBounds), {
              padding: [18, 18],
            })
          }
        >
          Reset view
        </button>
      </div>

      <div className="map-stage">
        <div ref={containerRef} className="map" />

        {mode === 'compare' && (
          <>
            <span className="product-chip product-chip-left">
              {PRODUCT_LABELS.siena}
            </span>
            <span className="product-chip product-chip-right">
              {PRODUCT_LABELS.viirs}
            </span>
            <div
              className="swipe-line"
              style={{ left: `${split}%` }}
              aria-hidden="true"
            >
              <span>↔</span>
            </div>
            <input
              className="swipe-input"
              type="range"
              min="5"
              max="95"
              value={split}
              onChange={(event) => setSplit(Number(event.target.value))}
              aria-label="Move the SIENA and VIIRS comparison divider"
              aria-valuetext={`${split}% SIENA, ${100 - split}% VIIRS`}
            />
          </>
        )}

        {isLoading && (
          <div className="map-loading" role="status">
            <span className="spinner" aria-hidden="true" />
            <strong>Preparing satellite layers</strong>
            <span>
              {progress === 0
                ? 'Reading remote GeoTIFFs…'
                : 'One product ready; finishing the comparison…'}
            </span>
          </div>
        )}

        {Object.keys(errors).length > 0 && (
          <div className="map-error" role="alert">
            {(['siena', 'viirs'] as ProductKey[])
              .filter((product) => errors[product])
              .map((product) => (
                <span key={product}>
                  <strong>{PRODUCT_LABELS[product]}</strong>: {errors[product]}
                </span>
              ))}
          </div>
        )}
      </div>
    </section>
  )
}
