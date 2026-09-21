import { render, screen } from '@testing-library/react'
import result from '../../public/research/central-valley/result.json'
import { CentralValleyPilot } from './CentralValleyPilot'

afterEach(() => vi.unstubAllGlobals())

function respond(body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => body,
  }))
}

it('renders the published pilot pairing and withholds comparison for its maximum gap', async () => {
  respond(result)
  render(<CentralValleyPilot />)
  expect(await screen.findByText(/Nearest VIIRS daily composite: 2026-01-13/)).toBeVisible()
  expect(screen.getByText(/9,650 of 10,609 cells/)).toBeVisible()
  expect(screen.getByText(/2.99–6.41 hours/)).toBeVisible()
  expect(screen.getByText('Headline comparison withheld:')).toBeVisible()
})

it('rejects an eligibility flag that ignores the maximum interval separation', async () => {
  respond({ ...result, timing: { ...result.timing, headlineComparisonEligible: true } })
  render(<CentralValleyPilot />)
  expect(await screen.findByText('The pilot record could not be loaded.')).toBeVisible()
})

it('shows a readable fallback for an older incompatible cached result', async () => {
  respond({ schemaVersion: 1, statistics: result.statistics, timing: { gapToCompositeHours: 17.77 } })
  render(<CentralValleyPilot />)
  expect(await screen.findByText('The pilot record could not be loaded.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Read the research proposal' })).toBeVisible()
})
