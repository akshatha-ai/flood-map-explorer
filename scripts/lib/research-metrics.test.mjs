import { describe, expect, it } from 'vitest'
import {
  createMetricAccumulator,
  viirsFraction,
  viirsIsFlood,
  viirsIsValid,
} from './research-metrics.mjs'

describe('VIIRS class handling', () => {
  it('keeps fractional flood values and excludes obscured classes', () => {
    expect(viirsFraction(101)).toBeCloseTo(0.01)
    expect(viirsFraction(150)).toBeCloseTo(0.5)
    expect(viirsFraction(200)).toBe(1)
    expect(viirsIsFlood(100)).toBe(false)
    expect(viirsIsFlood(101)).toBe(true)
    expect(viirsIsValid(99)).toBe(true)
    expect(viirsIsValid(30)).toBe(false)
    expect(viirsIsValid(20)).toBe(false)
    expect(viirsIsValid(27)).toBe(false)
    expect(viirsIsValid(0)).toBe(false)
  })
})

describe('area and agreement calculations', () => {
  it('excludes invalid optical cells from the comparison denominator', () => {
    const accumulator = createMetricAccumulator(0.01)
    accumulator.add({
      sienaInside: true,
      sienaValue: 3,
      viirsInside: true,
      viirsValue: 150,
    })
    accumulator.add({
      sienaInside: true,
      sienaValue: 3,
      viirsInside: true,
      viirsValue: 16,
    })
    accumulator.add({
      sienaInside: true,
      sienaValue: 0,
      viirsInside: true,
      viirsValue: 200,
    })
    accumulator.add({
      sienaInside: true,
      sienaValue: 3,
      viirsInside: true,
      viirsValue: 30,
    })

    const metric = accumulator.summarize()
    expect(metric.sienaDetectedAreaKm2).toBeCloseTo(0.03)
    expect(metric.viirsFractionalAreaKm2).toBeCloseTo(0.015)
    expect(metric.sharedDetectedAreaKm2).toBeCloseTo(0.01)
    expect(metric.unionDetectedAreaKm2).toBeCloseTo(0.03)
    expect(metric.floodDetectionOverlapPercent).toBeCloseTo(100 / 3)
    expect(metric.coObservedCoveragePercent).toBe(75)
  })

  it('reports no overlap ratio when no valid detection union exists', () => {
    const accumulator = createMetricAccumulator(0.01)
    accumulator.add({
      sienaInside: true,
      sienaValue: 0,
      viirsInside: true,
      viirsValue: 16,
    })
    expect(accumulator.summarize().floodDetectionOverlapPercent).toBeNull()
  })
})
