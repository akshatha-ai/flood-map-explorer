import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('opens the Seattle comparison with paired product maps', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Explore floods anywhere they are reported.' }),
  ).toBeVisible()
  await expect(page.locator('.catalog-health')).toContainText(
    /^(Data updated|Feeds degraded|Data stale) · /,
  )
  await expect(page.getByText('Feeds current')).toHaveCount(0)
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
  await expect(
    page.getByRole('heading', { name: 'Seattle research summary' }),
  ).toBeVisible()
})

test('links Seattle metrics and gauge markers to the selected date', async ({
  page,
}) => {
  await page.goto('/')
  const summary = page.getByRole('region', {
    name: 'Seattle research summary',
  })
  await expect(summary).toBeVisible()
  await page.getByRole('button', { name: /Dec 14, 2025/ }).click()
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

  await page.getByRole('button', { name: /Dec 17, 2025/ }).click()
  await expect(
    summary.getByText(/Headline agreement withheld\. Only .*15\.1%/),
  ).toBeVisible()
  await expect(summary.getByText('Different detections')).toHaveCount(0)
})

test('shows the FEMA reference on both maps with its limitation', async ({
  page,
}) => {
  await page.goto('/')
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
  await expect(
    page.getByRole('heading', { name: 'Seattle research summary' }),
  ).toBeVisible()
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze()
  expect(results.violations).toEqual([])
})
