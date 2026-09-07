// Classified values remain discrete. Unknown/no-data/obscured pixels are transparent.
export function pixelStyle(product, value, noData = null) {
  if (!Number.isFinite(value) || value === noData) return [0, 0, 0, 0];
  if (product === 'siena') {
    if (value === 1) return [37, 93, 245, 125];
    if (value === 3) return [255, 58, 78, 255];
    return [0, 0, 0, 0];
  }
  if (value === 99) return [37, 99, 235, 135];
  if (value === 15) return [168, 50, 210, 255];
  if (value > 100 && value <= 200) {
    const fraction = (value - 100) / 100;
    const from = fraction < 0.5 ? [76, 218, 239] : [255, 205, 55];
    const to = fraction < 0.5 ? [255, 205, 55] : [255, 64, 52];
    const t = fraction < 0.5 ? fraction * 2 : (fraction - 0.5) * 2;
    return [...from.map((v, i) => Math.round(v + (to[i] - v) * t)), 255];
  }
  return [0, 0, 0, 0];
}

export function isFlood(product, value) {
  return product === 'siena' ? value === 3 : value === 15 || (value > 100 && value <= 200);
}

// No edge clamping: outside the raster window must never repeat edge classes.
export function sampleClass(values, window, pixelX, pixelY) {
  const x = Math.floor(pixelX), y = Math.floor(pixelY);
  if (x < window[0] || x >= window[2] || y < window[1] || y >= window[3]) return null;
  return Number(values[(y - window[1]) * (window[2] - window[0]) + x - window[0]]);
}
