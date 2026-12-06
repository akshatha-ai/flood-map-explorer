/** Compact dollar amounts for loss figures: $950, $12k, $1.6M, $389M, $1.62B. */
export function money(value: number) {
  const abs = Math.abs(value)
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`
  if (abs >= 1e7) return `$${Math.round(value / 1e6)}M`
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`
  if (abs >= 1e3) return `$${Math.round(value / 1e3)}k`
  return `$${Math.round(value)}`
}
