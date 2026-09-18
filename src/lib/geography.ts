import type { Bounds, FloodEvent } from '../types'

export function boundsContain(
  bounds: Bounds,
  latitude: number,
  longitude: number,
) {
  return (
    longitude >= bounds[0] &&
    longitude <= bounds[2] &&
    latitude >= bounds[1] &&
    latitude <= bounds[3]
  )
}

export function eventAtPoint(
  events: FloodEvent[],
  latitude: number,
  longitude: number,
) {
  return events.find((event) =>
    (event.domains ?? [event.bounds]).some(bounds => boundsContain(bounds, latitude, longitude)),
  )
}

export function parseCoordinateQuery(value: string) {
  const match = value
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/)
  if (!match) return null
  const latitude = Number(match[1])
  const longitude = Number(match[2])
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -85 ||
    latitude > 85 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null
  }
  return { latitude, longitude }
}
