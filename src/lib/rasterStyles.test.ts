import {
  colorForPixel,
  formatFloodFraction,
  viirsFloodFraction,
} from './rasterStyles'

describe('rasterStyles', () => {
  it('renders only the two SIENA classes', () => {
    expect(colorForPixel('siena', 1)).toEqual([34, 81, 255, 190])
    expect(colorForPixel('siena', 3)).toEqual([255, 51, 79, 230])
    expect(colorForPixel('siena', 255)[3]).toBe(0)
  })

  it('distinguishes VIIRS normal water from flood fractions', () => {
    expect(colorForPixel('viirs', 99)).toEqual([36, 99, 235, 190])
    expect(colorForPixel('viirs', 100)[3]).toBe(0)
    expect(colorForPixel('viirs', 175)[3]).toBeGreaterThan(200)
    expect(viirsFloodFraction(175)).toBe(75)
    expect(formatFloodFraction(175)).toBe('75% floodwater')
  })

  it('does not treat VIIRS land or fill values as floodwater', () => {
    expect(viirsFloodFraction(17)).toBeNull()
    expect(colorForPixel('viirs', 17)[3]).toBe(0)
    expect(colorForPixel('viirs', 1)[3]).toBe(0)
  })
})
