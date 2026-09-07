import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('opens the Seattle comparison with paired product maps', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'Main sections' })).toBeVisible()
  await expect(page.locator('.app-sidebar select')).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Seattle and western Washington floods' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: /SIENA radar map/i })).toBeVisible()
  const viirsTab = page.getByRole('button', {
    name: 'NOAA/JPSS VIIRS',
    exact: true,
  })
  if (await viirsTab.isVisible()) await viirsTab.click()
  await expect(
    page.getByRole('heading', { name: 'NOAA/JPSS VIIRS', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Seattle research summary' })).toHaveCount(0)
})

test('links Seattle metrics and gauge markers to the selected date', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Research', exact: true }).click()
  const summary = page.getByRole('region', {
    name: 'Seattle research summary',
  })
  await expect(summary).toBeVisible()
  await page.getByLabel('Observation date', { exact: true }).selectOption('2025-12-14')
  await expect(page).toHaveURL(/date=2025-12-14/)
  await expect(summary.getByText('6.00 km²')).toBeVisible()
  const viirsMetric = summary
    .locator('article')
    .filter({ hasText: 'VIIRS · valid optical coverage' })
  await expect(viirsMetric.locator('strong')).toHaveText('0.00 km²')
  await expect(
    summary.getByText(/Headline agreement withheld\. Only .*<0\.1%/),
  ).toBeVisible()
  await expect(summary.getByText('Different detections')).toHaveCount(0)
  await expect(
    page.getByText('Selected satellite date 2025-12-14'),
  ).toBeVisible()
  await expect(page.locator('.hydrograph__acquisition')).toHaveCount(2)

  await page.getByLabel('Observation date', { exact: true }).selectOption('2025-12-17')
  await expect(
    summary.getByText(/Headline agreement withheld\. Only .*15\.1%/),
  ).toBeVisible()
  await expect(summary.getByText('Different detections')).toHaveCount(0)
})

test('shows the FEMA reference on both maps with its limitation', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('.map-options > summary').click()
  const toggle = page.getByRole('checkbox', {
    name: 'Show FEMA static flood-hazard reference',
  })
  await expect(toggle).toBeVisible()
  await expect(page.getByText(/not a December 2025 simulation/i)).toBeVisible()
  await toggle.check()
  await expect(
    page.locator('.map-panel-sar img[src*="hazards.fema.gov"]').first(),
  ).toBeAttached()
  await expect(
    page.locator('.map-panel-viirs img[src*="hazards.fema.gov"]').first(),
  ).toBeAttached()
  await expect(
    page.getByRole('slider', { name: 'Reference opacity' }),
  ).toBeEnabled()
})

test('discloses processing steps and the AI boundary by keyboard', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Sources & methods', exact: true }).click()
  const summary = page.locator('.processing-provenance summary')
  await summary.focus()
  await summary.press('Enter')
  await expect(page.getByText('What AI did—and did not do')).toBeVisible()
  await expect(
    page.getByText(/No generative AI model labeled flood pixels/i),
  ).toBeVisible()
  await expect(page.getByText('Reproducible code').first()).toBeVisible()
})

test('switches from Seattle to the active Nepal event using search', async ({
  page,
}) => {
  await page.goto('/')
  const search = page.getByRole('combobox', {
    name: 'Search flood events, zones, or places',
  })
  await search.fill('Nepal')
  await page
    .getByRole('option', {
      name: 'Nepal floods — Bagmati Province, Nepal Flood event',
      exact: true,
    })
    .click()
  await expect(page.getByRole('heading', { name: 'Nepal floods' })).toBeVisible()
  await expect(page).toHaveURL(/event=gdacs-fl-1104124/)
})

test('moves both maps without inventing coverage for an arbitrary place', async ({
  page,
}) => {
  await page.goto('/')
  const search = page.getByRole('combobox', {
    name: 'Search flood events, zones, or places',
  })
  await search.fill('51.5074, -0.1278')
  await search.press('Enter')
  await expect(page.getByText(/outside this event package/i)).toBeVisible()
})

test('opens the novice guide from a shareable hash', async ({ page }) => {
  await page.goto('/#how-to-read')
  await expect(
    page.getByRole('heading', { name: 'How to read this map' }),
  ).toBeVisible()
  await expect(page.getByText('Searchable glossary')).toBeVisible()
})

test('has no automatically detectable accessibility violations', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Seattle and western Washington floods' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Seattle research summary' })).toHaveCount(0)
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze()
  expect(results.violations).toEqual([])
})


test('sections retain the selected date and reveal only their own content', async ({ page }) => {
  await page.goto('/?event=seattle-2025&date=2025-12-14')
  await expect(page.locator('.comparison-card')).toBeVisible()
  await page.getByRole('button', { name: 'Research', exact: true }).click()
  await expect(page).toHaveURL(/view=research/)
  await expect(page.getByRole('heading', { name: 'Seattle research summary' })).toBeVisible()
  await expect(page.locator('.comparison-card')).toBeHidden()
  await expect(page).toHaveURL(/date=2025-12-14/)
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'How to read this map' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Explore maps', exact: true }).click()
  await expect(page.locator('.comparison-card')).toBeVisible()
  await expect(page.getByLabel('Observation date', { exact: true })).toHaveValue('2025-12-14')
})

test('opens a shared section directly and handles events without research', async ({ page }) => {
  await page.goto('/?event=gdacs-fl-1104124&view=research')
  await expect(page.getByRole('heading', { name: 'No research package for this event' })).toBeVisible()
  await page.getByRole('button', { name: 'View Seattle research' }).click()
  await expect(page.getByRole('heading', { name: 'Seattle research summary' })).toBeVisible()
  await page.getByRole('button', { name: 'Sources & methods', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Two sensors, one event area' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Seattle research summary' })).toBeVisible()
})


test('lists events newest first and opens the selected map', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Events', exact: true }).click()
  const dates = await page.locator('.event-directory-row time').evaluateAll(elements => elements.map(element => element.getAttribute('datetime')!))
  expect(dates.length).toBeGreaterThan(1)
  expect(dates).toEqual([...dates].sort().reverse())
  await expect(page.locator('.app-sidebar')).not.toContainText('Data stale')
  await expect(page.locator('.app-sidebar')).not.toContainText('United States')
  await page.locator('.event-directory-row').filter({ hasText: 'Seattle and western Washington floods' }).click()
  await expect(page.locator('.comparison-card')).toBeVisible()
  await expect(page).toHaveURL(/view=maps/)
})

test('filters observations by range and preserves an empty range on reload', async ({ page }) => {
  await page.goto('/?event=seattle-2025&date=2025-12-14')
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('2025-12-14')
  await expect(page.getByLabel('To', { exact: true })).toHaveValue('2025-12-19')
  await page.getByLabel('From', { exact: true }).fill('2025-12-15')
  await expect(page.getByLabel('Observation date', { exact: true })).toHaveValue('2025-12-17')
  await page.getByLabel('To', { exact: true }).fill('2025-12-16')
  await expect(page.getByText('No observations in this date range.', { exact: true })).toBeVisible()
  await expect(page.locator('img.flood-classification')).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('2025-12-15')
  await expect(page.getByLabel('To', { exact: true })).toHaveValue('2025-12-16')
  await expect(page.getByLabel('Observation date', { exact: true })).toBeDisabled()
  await page.getByLabel('From', { exact: true }).fill('2025-12-14')
  await expect(page.getByLabel('Observation date', { exact: true })).toHaveValue('2025-12-14')
})
