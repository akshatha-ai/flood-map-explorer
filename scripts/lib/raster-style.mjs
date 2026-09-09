import colors from '../data/viirs-colors.json' with { type: 'json' };

// Preserve provider classes and colors; dry land/background and missing data are transparent.
export function pixelStyle(product, value, noData = null) {
  if (!Number.isFinite(value) || value === noData) return [0, 0, 0, 0];
  if (product === 'siena') {
    if (value === 1) return [37, 93, 245, 125];
    if (value === 3) return [255, 58, 78, 255];
    return [0, 0, 0, 0];
  }
  if ([15, 20, 27, 30, 38, 50, 99].includes(value) || (value > 100 && value <= 200)) {
    return colors[value];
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
