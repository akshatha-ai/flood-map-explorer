import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseResearchPackage } from './research'

describe('published Seattle research package', () => {
  async function loadFixture() {
    const contents = await readFile(
      resolve(process.cwd(), 'public/data/research/seattle-2025.json'),
      'utf8',
    )
    return { contents, research: parseResearchPackage(JSON.parse(contents)) }
  }

  it('validates scientific metrics and acquisition gaps', async () => {
    const { research } = await loadFixture()
    expect(research.eventId).toBe('seattle-2025')
    expect(research.analysisArea.commonGridMeters).toBe(100)
    expect(
      research.analysisArea.headlineComparisonMinimumCoveragePercent,
    ).toBe(50)
    expect(research.metrics.map((metric) => metric.date)).toEqual([
      '2025-12-14',
      '2025-12-17',
    ])

    for (const metric of research.metrics) {
      expect(metric.aoiAreaKm2).toBeGreaterThan(0)
      expect(metric.sienaDetectedAreaKm2).toBeGreaterThanOrEqual(0)
      expect(metric.sienaComparableDetectedAreaKm2).toBeGreaterThanOrEqual(0)
      expect(metric.sienaComparableDetectedAreaKm2).toBeLessThanOrEqual(
        metric.sienaDetectedAreaKm2,
      )
      expect(metric.viirsFractionalAreaKm2).toBeGreaterThanOrEqual(0)
      expect(metric.coObservedAreaKm2).toBeGreaterThanOrEqual(0)
      expect(metric.coObservedAreaKm2).toBeLessThanOrEqual(metric.aoiAreaKm2)
      expect(metric.coObservedCoveragePercent).toBeGreaterThanOrEqual(0)
      expect(metric.coObservedCoveragePercent).toBeLessThanOrEqual(100)
      expect(metric.sharedDetectedAreaKm2).toBeLessThanOrEqual(
        metric.unionDetectedAreaKm2,
      )
      expect(metric.unionDetectedAreaKm2).toBeLessThanOrEqual(
        metric.coObservedAreaKm2,
      )
      expect(metric.coObservedAreaKm2).toBeCloseTo(
        metric.aoiAreaKm2 * (metric.coObservedCoveragePercent / 100),
        1,
      )
      const [sar, viirs] = research.provenance.inputs.filter(
        (input) => input.date === metric.date,
      )
      expect(sar.product).toBe('siena')
      expect(viirs.product).toBe('viirs')
      const gap =
        Math.abs(
          Date.parse(sar.acquiredAt) - Date.parse(viirs.acquiredAt),
        ) / 3_600_000
      expect(metric.acquisitionGapHours).toBeCloseTo(gap, 1)
    }

    const [nearZeroCoverage, limitedCoverage] = research.metrics
    expect(nearZeroCoverage.coObservedCoveragePercent).toBeLessThan(0.1)
    expect(nearZeroCoverage.coObservedAreaKm2).toBeGreaterThan(0)
    expect(nearZeroCoverage.floodDetectionOverlapPercent).toBeNull()
    for (const metric of [nearZeroCoverage, limitedCoverage]) {
      expect(metric.coObservedCoveragePercent).toBeLessThan(
        research.analysisArea.headlineComparisonMinimumCoveragePercent,
      )
    }
  })

  it('contains ordered hourly gauge timestamps and the event peak', async () => {
    const { research } = await loadFixture()
    const observations = research.gauge.observations
    const times = observations.map((item) => Date.parse(item.time))
    expect(times).toEqual([...times].sort((first, second) => first - second))
    expect(new Set(times).size).toBe(times.length)
    expect(
      observations.every((item) => item.time.endsWith(':00:00Z')),
    ).toBe(true)
    expect(Math.max(...observations.map((item) => item.valueCfs))).toBe(
      research.gauge.peak.valueCfs,
    )
    expect(research.gauge.approvalStatus.length).toBeGreaterThan(0)
  })

  it('matches the published SHA-256 sidecar', async () => {
    const { contents } = await loadFixture()
    const sidecar = await readFile(
      resolve(process.cwd(), 'public/data/research/seattle-2025.json.sha256'),
      'utf8',
    )
    const digest = createHash('sha256').update(contents).digest('hex')
    expect(sidecar).toContain(digest)
  })
})
