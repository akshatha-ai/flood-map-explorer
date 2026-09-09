import { describe, it, expect } from 'vitest';
import { pixelStyle, isFlood, sampleClass } from './raster-style.mjs';

describe('classification overlays', () => {
  it('renders SAR flood distinctly from reference water and masks no-data', () => {
    expect(pixelStyle('siena', 3)).toEqual([255, 58, 78, 255]);
    expect(pixelStyle('siena', 1)).not.toEqual(pixelStyle('siena', 3));
    expect(pixelStyle('siena', 3, 3)[3]).toBe(0);
    for (const value of [0, 2, 255, NaN]) expect(pixelStyle('siena', value)[3]).toBe(0);
  });
  it('shows VIIRS unknown-fraction floods without turning clouds into floods', () => {
    expect(isFlood('viirs', 15)).toBe(true);
    expect(pixelStyle('viirs', 15)).toEqual([0, 0, 100, 255]);
    for (const value of [0, 1, 16, 17, 100, 255]) expect(pixelStyle('viirs', value)[3]).toBe(0);
    for (const value of [101, 150, 200]) expect(pixelStyle('viirs', value)[3]).toBe(255);
  });
  it('keeps obscured VIIRS classes visible using the supplied color reference', () => {
    for (const [value, color] of [[20, [255,255,255,255]], [27, [0,255,255,255]], [30, [200,200,200,255]], [38, [180,0,230,255]], [50, [100,100,100,255]], [99, [0,0,255,255]]]) {
      expect(pixelStyle('viirs', value)).toEqual(color);
      expect(isFlood('viirs', value)).toBe(false);
    }
    expect(pixelStyle('viirs', 30, 30)[3]).toBe(0);
  });
  it('samples native cells without blending or extending raster edges', () => {
    const values = new Uint8Array([1, 3, 15, 99]);
    const window = [10, 20, 12, 22];
    expect(sampleClass(values, window, 11.9, 20.1)).toBe(3);
    expect(sampleClass(values, window, 10.1, 21.9)).toBe(15);
    for (const [x,y] of [[9.9,20], [12,20], [10,19.9], [10,22]]) expect(sampleClass(values, window, x,y)).toBeNull();
  });
});
