import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('opens a global event with paired product maps', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Explore floods anywhere they are reported.' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: /Nepal floods/i })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Copernicus GFM SAR/i })).toBeVisible()
  const viirsTab = page.getByRole('button', {
    name: 'NOAA/JPSS VIIRS',
    exact: true,
  })
  if (await viirsTab.isVisible()) await viirsTab.click()
  await expect(
    page.getByRole('heading', { name: 'NOAA/JPSS VIIRS', exact: true }),
  ).toBeVisible()
})

test('switches from Nepal to the Seattle archive using search', async ({
  page,
}) => {
  await page.goto('/')
  const search = page.getByRole('combobox', {
    name: 'Search flood events, zones, or places',
  })
  await search.fill('Seattle')
  await page
    .getByRole('option', {
      name: 'Seattle and western Washington floods — Washington, United States Flood event',
      exact: true,
    })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Seattle and western Washington floods' }),
  ).toBeVisible()
  await expect(page).toHaveURL(/event=seattle-2025/)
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
  await expect(page.getByRole('heading', { name: /Nepal floods/i })).toBeVisible()
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze()
  expect(results.violations).toEqual([])
})
