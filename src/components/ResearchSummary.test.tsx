import { render, screen } from '@testing-library/react'
import type {
  EventDate,
  ResearchMetric,
  SeattleResearchPackage,
} from '../types'
import { ResearchSummary } from './ResearchSummary'

const entry: EventDate = {
  date: '2025-12-14',
  label: 'December 14',
  observations: {},
}

const baseMetric: ResearchMetric = {
  date: entry.date,
  commonGridMeters: 100,
  aoiAreaKm2: 100,
  sienaDetectedAreaKm2: 6,
  sienaComparableDetectedAreaKm2: 0,
  viirsFractionalAreaKm2: 0,
  viirsDetectedAreaUnknownFractionKm2: 0,
  coObservedAreaKm2: 0,
  sharedDetectedAreaKm2: 0,
  unionDetectedAreaKm2: 0,
  floodDetectionOverlapPercent: null,
  coObservedCoveragePercent: 0,
  acquisitionGapHours: 4.1,
  interpretation: 'Preliminary inter-product comparison.',
}

function researchWith(metric: ResearchMetric) {
  return {
    analysisArea: {
      commonGridMeters: 100,
      headlineComparisonMinimumCoveragePercent: 50,
      purpose: 'Exploratory analysis area.',
    },
    metrics: [metric],
  } as SeattleResearchPackage
}

describe('ResearchSummary coverage states', () => {
  it('marks VIIRS and agreement not estimable with no comparable area', () => {
    render(
      <ResearchSummary entry={entry} research={researchWith(baseMetric)} />,
    )

    expect(screen.getByText('Not estimable')).toBeVisible()
    expect(
      screen.getByText('Comparison unavailable—no valid co-observed cells.'),
    ).toBeVisible()
    expect(screen.queryByText('Different detections')).not.toBeInTheDocument()
  })

  it('withholds headline agreement below the predefined threshold', () => {
    render(
      <ResearchSummary
        entry={entry}
        research={researchWith({
          ...baseMetric,
          sienaComparableDetectedAreaKm2: 0.18,
          coObservedAreaKm2: 15.1,
          unionDetectedAreaKm2: 0.18,
          floodDetectionOverlapPercent: 0,
          coObservedCoveragePercent: 15.1,
        })}
      />,
    )

    expect(screen.getByText(/Headline agreement withheld/)).toBeVisible()
    expect(screen.queryByText('Different detections')).not.toBeInTheDocument()
  })

  it('shows agreement metrics when coverage reaches the threshold', () => {
    render(
      <ResearchSummary
        entry={entry}
        research={researchWith({
          ...baseMetric,
          sienaComparableDetectedAreaKm2: 3,
          viirsFractionalAreaKm2: 2,
          coObservedAreaKm2: 60,
          sharedDetectedAreaKm2: 1,
          unionDetectedAreaKm2: 4,
          floodDetectionOverlapPercent: 25,
          coObservedCoveragePercent: 60,
        })}
      />,
    )

    expect(screen.getByText('Different detections')).toBeVisible()
    expect(screen.getByText('Detection overlap')).toBeVisible()
    expect(screen.getByText('25.0%')).toBeVisible()
  })
})
