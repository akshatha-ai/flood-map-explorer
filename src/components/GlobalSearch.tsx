import { useEffect, useId, useMemo, useState } from 'react'
import type { FloodEvent, Zone } from '../types'

export interface CoordinateSearchResult {
  kind: 'coordinates'
  id: string
  label: string
  center: [latitude: number, longitude: number]
}

export interface EventSearchResult {
  kind: 'event'
  id: string
  label: string
  event: FloodEvent
}

export interface ZoneSearchResult {
  kind: 'zone'
  id: string
  label: string
  event: FloodEvent
  zone: Zone
}

export interface PlaceSearchResult {
  kind: 'place'
  id: string
  label: string
  center: [latitude: number, longitude: number]
  countryCode?: string
}

export type GlobalSearchResult =
  | CoordinateSearchResult
  | EventSearchResult
  | ZoneSearchResult
  | PlaceSearchResult

export type GlobalGeocoder = (
  query: string,
  signal: AbortSignal,
) => Promise<readonly PlaceSearchResult[]>

export interface GlobalSearchProps {
  events: readonly FloodEvent[]
  onSelect: (result: GlobalSearchResult) => void
  geocode?: GlobalGeocoder
  debounceMs?: number
  maxResults?: number
  label?: string
  placeholder?: string
  initialQuery?: string
  disabled?: boolean
  className?: string
}

interface OpenMeteoGeocodingResult {
  id: number
  name: string
  latitude: number
  longitude: number
  country?: string
  country_code?: string
  admin1?: string
}

interface OpenMeteoGeocodingResponse {
  results?: OpenMeteoGeocodingResult[]
}

const DEFAULT_MAX_RESULTS = 10

async function geocodeWithOpenMeteo(
  query: string,
  signal: AbortSignal,
): Promise<readonly PlaceSearchResult[]> {
  const params = new URLSearchParams({
    name: query,
    count: '6',
    language: 'en',
    format: 'json',
    countryCode: 'US',
  })
  const response = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`,
    { signal },
  )

  if (!response.ok) {
    throw new Error(`Geocoding request failed with status ${response.status}`)
  }

  const payload = (await response.json()) as OpenMeteoGeocodingResponse
  return (payload.results ?? [])
    .filter(
      (place) =>
        place.country_code === 'US' &&
        Number.isFinite(place.latitude) &&
        Number.isFinite(place.longitude) &&
        place.latitude >= -90 &&
        place.latitude <= 90 &&
        place.longitude >= -180 &&
        place.longitude <= 180,
    )
    .map<PlaceSearchResult>((place) => {
      const context = [place.admin1, place.country].filter(Boolean).join(', ')
      return {
        kind: 'place',
        id: `place-${place.id}`,
        label: context ? `${place.name}, ${context}` : place.name,
        center: [place.latitude, place.longitude],
        countryCode: place.country_code,
      }
    })
}

function parseCoordinates(query: string): CoordinateSearchResult | null {
  const match = query
    .trim()
    .match(
      /^(?:lat(?:itude)?\s*[:=]?\s*)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[,;/ ]\s*(?:lon(?:gitude)?\s*[:=]?\s*)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/i,
    )
  if (!match) return null

  const latitude = Number(match[1])
  const longitude = Number(match[2])
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null
  }

  const label = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
  return {
    kind: 'coordinates',
    id: `coordinates-${latitude}-${longitude}`,
    label,
    center: [latitude, longitude],
  }
}

function localResults(
  events: readonly FloodEvent[],
  normalizedQuery: string,
): Array<EventSearchResult | ZoneSearchResult> {
  if (!normalizedQuery) return []

  const results: Array<EventSearchResult | ZoneSearchResult> = []
  for (const event of events) {
    const eventText =
      `${event.name} ${event.country} ${event.region} ${event.summary}`.toLowerCase()
    if (eventText.includes(normalizedQuery)) {
      results.push({
        kind: 'event',
        id: `event-${event.id}`,
        label: `${event.name} — ${event.region}, ${event.country}`,
        event,
      })
    }

    for (const zone of event.zones) {
      const zoneText =
        `${zone.name} ${zone.description} ${(zone.keywords ?? []).join(' ')}`.toLowerCase()
      if (zoneText.includes(normalizedQuery)) {
        results.push({
          kind: 'zone',
          id: `zone-${event.id}-${zone.id}`,
          label: `${zone.name} — ${event.name}`,
          event,
          zone,
        })
      }
    }
  }
  return results
}

function resultTypeLabel(result: GlobalSearchResult) {
  switch (result.kind) {
    case 'coordinates':
      return 'Coordinates'
    case 'event':
      return 'Flood event'
    case 'zone':
      return 'Event zone'
    case 'place':
      return 'Place'
  }
}

export function GlobalSearch({
  events,
  onSelect,
  geocode = geocodeWithOpenMeteo,
  debounceMs = 350,
  maxResults = DEFAULT_MAX_RESULTS,
  label = 'Search flood events, zones, or places',
  placeholder = 'Search a place or enter latitude, longitude',
  initialQuery = '',
  disabled = false,
  className,
}: GlobalSearchProps) {
  const inputId = useId()
  const listboxId = useId()
  const statusId = useId()
  const [query, setQuery] = useState(initialQuery)
  const [remoteResults, setRemoteResults] = useState<
    readonly PlaceSearchResult[]
  >([])
  const [isFocused, setIsFocused] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [geocodingUnavailable, setGeocodingUnavailable] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  const normalizedQuery = query.trim().toLowerCase()
  const coordinateResult = useMemo(() => parseCoordinates(query), [query])
  const catalogResults = useMemo(
    () => localResults(events, normalizedQuery),
    [events, normalizedQuery],
  )
  const results = useMemo(() => {
    const combined: GlobalSearchResult[] = []
    if (coordinateResult) combined.push(coordinateResult)
    combined.push(...catalogResults, ...remoteResults)
    return combined.slice(0, Math.max(1, maxResults))
  }, [catalogResults, coordinateResult, maxResults, remoteResults])
  const effectiveActiveIndex =
    activeIndex >= results.length ? results.length - 1 : activeIndex

  useEffect(() => {
    const resetFrame = window.requestAnimationFrame(() => {
      setRemoteResults([])
      setGeocodingUnavailable(false)
    })

    if (disabled || coordinateResult || normalizedQuery.length < 2) {
      const idleFrame = window.requestAnimationFrame(() => setIsLoading(false))
      return () => {
        window.cancelAnimationFrame(resetFrame)
        window.cancelAnimationFrame(idleFrame)
      }
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setIsLoading(true)
      void geocode(query.trim(), controller.signal)
        .then((places) => {
          if (!controller.signal.aborted) setRemoteResults(places)
        })
        .catch(() => {
          if (!controller.signal.aborted) setGeocodingUnavailable(true)
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLoading(false)
        })
    }, Math.max(0, debounceMs))

    return () => {
      window.cancelAnimationFrame(resetFrame)
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [
    coordinateResult,
    debounceMs,
    disabled,
    geocode,
    normalizedQuery,
    query,
  ])

  const selectResult = (result: GlobalSearchResult) => {
    setQuery(result.label)
    setIsFocused(false)
    setActiveIndex(-1)
    onSelect(result)
  }

  const showListbox =
    isFocused &&
    normalizedQuery.length > 0 &&
    (results.length > 0 || isLoading || geocodingUnavailable)

  return (
    <div className={['global-search', className].filter(Boolean).join(' ')}>
      <label htmlFor={inputId}>{label}</label>
      <div className="global-search__field">
        <input
          id={inputId}
          type="search"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder={placeholder}
          disabled={disabled}
          aria-autocomplete="list"
          aria-expanded={showListbox}
          aria-controls={showListbox ? listboxId : undefined}
          aria-activedescendant={
            effectiveActiveIndex >= 0
              ? `${listboxId}-option-${effectiveActiveIndex}`
              : undefined
          }
          aria-describedby={statusId}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(-1)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && results.length > 0) {
              event.preventDefault()
              setIsFocused(true)
              setActiveIndex((index) => (index + 1) % results.length)
            } else if (event.key === 'ArrowUp' && results.length > 0) {
              event.preventDefault()
              setIsFocused(true)
              setActiveIndex((index) =>
                index <= 0 ? results.length - 1 : index - 1,
              )
            } else if (event.key === 'Enter' && results.length > 0) {
              event.preventDefault()
              const result =
                results[effectiveActiveIndex >= 0 ? effectiveActiveIndex : 0]
              if (result) selectResult(result)
            } else if (event.key === 'Escape') {
              setIsFocused(false)
              setActiveIndex(-1)
            }
          }}
        />
      </div>

      <div id={statusId} className="global-search__status" aria-live="polite">
        {isLoading
          ? 'Searching places…'
          : geocodingUnavailable
            ? 'Online place search is unavailable. Event, zone, and coordinate search still work.'
            : showListbox
              ? `${results.length} result${results.length === 1 ? '' : 's'} available.`
              : ''}
      </div>

      {showListbox && (
        <ul id={listboxId} className="global-search__results" role="listbox">
          {results.map((result, index) => (
            <li
              id={`${listboxId}-option-${index}`}
              key={result.id}
              role="option"
              aria-selected={index === effectiveActiveIndex}
              className={
                index === effectiveActiveIndex
                  ? 'global-search__option global-search__option--active'
                  : 'global-search__option'
              }
              onMouseDown={(event) => {
                event.preventDefault()
                selectResult(result)
              }}
              onMouseEnter={() => setActiveIndex(index)}
            >
              <span>{result.label}</span>
              <small>{resultTypeLabel(result)}</small>
            </li>
          ))}
          {results.length === 0 && geocodingUnavailable && (
            <li className="global-search__empty">
              No local matches. Try coordinates such as “38.5816, -121.4944”.
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
