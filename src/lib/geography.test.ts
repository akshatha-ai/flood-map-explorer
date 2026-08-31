import { boundsContain, parseCoordinateQuery } from './geography'

describe('global geography helpers', () => {
  it('recognizes coordinates inside an event footprint', () => {
    expect(boundsContain([84.5, 26.8, 85.9, 28.6], 27.9, 85.3)).toBe(true)
    expect(boundsContain([84.5, 26.8, 85.9, 28.6], 47.6, -122.3)).toBe(
      false,
    )
  })

  it('parses valid latitude and longitude searches', () => {
    expect(parseCoordinateQuery('27.95, 85.32')).toEqual({
      latitude: 27.95,
      longitude: 85.32,
    })
  })

  it('rejects coordinates outside the web-map range', () => {
    expect(parseCoordinateQuery('91, 10')).toBeNull()
    expect(parseCoordinateQuery('not a coordinate')).toBeNull()
  })
})
