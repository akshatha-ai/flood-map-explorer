import type { ProductKey } from '../types'

export type Rgba = [red: number, green: number, blue: number, alpha: number]

const TRANSPARENT: Rgba = [0, 0, 0, 0]

function mix(start: Rgba, end: Rgba, amount: number): Rgba {
  const t = Math.max(0, Math.min(1, amount))
  return [
    Math.round(start[0] + (end[0] - start[0]) * t),
    Math.round(start[1] + (end[1] - start[1]) * t),
    Math.round(start[2] + (end[2] - start[2]) * t),
    Math.round(start[3] + (end[3] - start[3]) * t),
  ]
}

export function viirsFloodFraction(value: number): number | null {
  return value >= 100 && value <= 200 ? value - 100 : null
}

export function colorForPixel(product: ProductKey, value: number): Rgba {
  if (product === 'siena') {
    if (value === 1) return [34, 81, 255, 190]
    if (value === 3) return [255, 51, 79, 230]
    return TRANSPARENT
  }

  if (value === 99) return [36, 99, 235, 190]
  if (value > 100 && value <= 200) {
    const fraction = (value - 100) / 100
    return fraction < 0.5
      ? mix([96, 223, 245, 190], [255, 211, 71, 220], fraction * 2)
      : mix([255, 211, 71, 220], [255, 73, 61, 240], (fraction - 0.5) * 2)
  }
  if (value === 15) return [23, 190, 187, 205]
  if (value === 20) return [245, 247, 250, 135]
  if (value === 27) return [117, 230, 235, 150]
  if (value === 30) return [167, 173, 184, 75]
  if (value === 38) return [165, 110, 224, 165]
  if (value === 50) return [47, 55, 67, 75]
  return TRANSPARENT
}

export function formatFloodFraction(value: number): string | null {
  const fraction = viirsFloodFraction(value)
  return fraction === null ? null : `${fraction}% floodwater`
}
