import { fireEvent, render, screen, within } from '@testing-library/react'
import result from '../../public/research/flood-loss/result.json'
import { money } from '../lib/money'
import { FloodLossModel } from './FloodLossModel'

afterEach(() => vi.unstubAllGlobals())

function respond(body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => body }))
}

const king = result.regions.find((r) => r.region === 'king')!
const passaic = result.regions.find((r) => r.region === 'passaic')!

it('shows the selected region and switches regions without refetching', async () => {
  respond(result)
  render(<FloodLossModel initialRegion="king" />)
  const kingButton = await screen.findByRole('button', { name: 'King County, WA' })
  expect(kingButton).toHaveAttribute('aria-pressed', 'true')
  const tile = (label: string) =>
    screen.getByText(label, { selector: 'article > span' }).closest('article') as HTMLElement
  expect(within(tile('Expected annual loss')).getByText(money(king.simulation.metrics.expectedAnnualLoss))).toBeVisible()
  expect(screen.getByText(/Snoqualmie River near Snoqualmie/)).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'Passaic basin, NJ' }))
  expect(screen.getByRole('button', { name: 'Passaic basin, NJ' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(/Passaic River at Little Falls/)).toBeVisible()
  expect(within(tile('Worst year on record')).getByText(money(passaic.data.largestYear.loss))).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('lists the basis-risk years and the count-model check', async () => {
  respond(result)
  render(<FloodLossModel initialRegion="passaic" />)
  const missed = await screen.findByText('Missed')
  expect(missed.parentElement).toHaveTextContent(passaic.parametric.misses.join(', '))
  const table = screen.getByRole('table', { name: /Years by number of paid claims/ })
  expect(within(table).getAllByRole('row')).toHaveLength(1 + passaic.frequency.check.length)
})

it('gives every historical year a keyboard-reachable description', async () => {
  respond(result)
  render(<FloodLossModel initialRegion="king" />)
  const worst = await screen.findByRole('img', {
    name: new RegExp(`Water year ${king.data.largestYear.waterYear}: `),
  })
  fireEvent.focus(worst)
  expect(worst).toHaveAttribute('tabindex', '0')
})

it('falls back to the first region for an unknown initial region', async () => {
  respond(result)
  render(<FloodLossModel initialRegion="nowhere" />)
  expect(await screen.findByRole('button', { name: result.regions[0].shortName })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

it('rejects a result with a malformed loss curve', async () => {
  const broken = structuredClone(result)
  broken.regions[0].simulation.curve[3].loss = Number.NaN
  respond(broken)
  render(<FloodLossModel />)
  expect(await screen.findByText('The loss model results could not be loaded.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Read how the model works' })).toBeVisible()
})

it('formats money compactly', () => {
  expect(money(950)).toBe('$950')
  expect(money(12_345)).toBe('$12k')
  expect(money(1_640_000)).toBe('$1.6M')
  expect(money(389_210_000)).toBe('$389M')
  expect(money(1_620_000_000)).toBe('$1.62B')
})
