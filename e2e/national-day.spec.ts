import { test, expect } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
const host = 'https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev'
test.beforeEach(async ({ page }) => {
  await page.route(`${host}/derived/catalog.json`, async (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: await readFile('public/data/catalog.json'),
    }),
  )
})
test('renders native COGs with byte ranges, preserves dates when searching, and inspects evidence', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const transfers: {
    url: string
    status: number
    range: string | null
    bytes: number
  }[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.url().includes('/national/') && r.url().endsWith('.tif'))
      transfers.push({
        url: r.url(),
        status: r.status(),
        range: r.headers()['content-range']??null,
        bytes: Number(r.headers()['content-length']),
      })
  })
  const started = Date.now()
  await page.goto('/?event=us-daily&date=2026-01-14')
  await expect(
    page.getByRole('heading', {
      name: 'U.S. daily satellite view',
      exact: true,
    }),
  ).toBeVisible()
  const check = async () => {
    await expect(page.locator('.map-panel [role=alert]')).toHaveCount(0, {
      timeout: 30000,
    })
    await expect(page.getByText('Loading observation…')).toHaveCount(0, {
      timeout: 30000,
    })
    await expect(
      page.getByText('Observation could not be loaded.'),
    ).toHaveCount(0)
    await expect
      .poll(() =>
        page.locator('canvas.flood-cog-tile[data-loaded="true"]').count(),
      )
      .toBeGreaterThan(0)
  }
  await check()
  const initialLoadMs = Date.now() - started
  const initialBytes = transfers.reduce((n, r) => n + r.bytes, 0)
  // Actual canvas pixels, independent of the basemap.
  const alpha = await page
    .locator('.map-panel-sar canvas.flood-cog-tile')
    .evaluateAll((tiles: HTMLCanvasElement[]) =>
      tiles.reduce(
        (n, t) =>
          n +
          Array.from(
            t.getContext('2d')!.getImageData(0, 0, 256, 256).data,
          ).filter((v, i) => i % 4 === 3 && v > 0).length,
        0,
      ),
    )
  expect(alpha).toBeGreaterThan(0)
  await page.locator('.point-evidence > summary').click()
  await page.getByRole('button', { name: 'Inspect map center' }).click()
  await expect(page.locator('.evidence-rows')).toContainText('VIIRS', {
    timeout: 20000,
  })
  await expect(page.locator('.point-evidence')).toContainText(
    'composite interval',
  )
  for (const location of ['Alaska', 'Florida']) {
    await page.getByRole('button', { name: location, exact: true }).click()
    await check()
  }
  const search = page.getByRole('combobox', {
    name: 'Search flood events, zones, or places',
  })
  await search.fill('Sacramento')
  await page.getByRole('option', { name: /Sacramento.*Event zone/ }).click()
  await expect(page).toHaveURL(/event=us-daily/)
  await expect(
    page.getByLabel('Observation date', { exact: true }),
  ).toHaveValue('2026-01-14')
  await check()
  const sar = page.locator('.map-panel-sar')
  await expect(sar.locator('.single-map')).toHaveAttribute('data-zoom', '9')
  for (let zoom = 8; zoom >= 6; zoom--) {
    await sar.getByRole('button', { name: 'Zoom out', exact: true }).click()
    await expect(sar.locator('.single-map')).toHaveAttribute(
      'data-zoom',
      String(zoom),
    )
    await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0)
  }
  await expect(
    sar.getByRole('button', { name: 'Zoom out', exact: true }),
  ).toHaveAttribute('aria-disabled', 'true')
  await check()
  expect(errors).toEqual([])
  expect(transfers.length).toBeGreaterThan(0)
  expect(
    transfers.every((t) => t.status === 206 && t.range?.startsWith('bytes ')),
  ).toBe(true)
  expect(new Set(transfers.map((t) => t.url)).size).toBeLessThan(90)
  const measurementPath = info.outputPath('range-transfer-measurements.json')
  await writeFile(
    measurementPath,
    JSON.stringify(
      {
        environment:
          'local Vite, cold navigation then Alaska/Florida/Sacramento and zoom 6',
        initialLoadMs,
        initialBytes,
        requests: transfers.length,
        bytes: transfers.reduce((n, r) => n + r.bytes, 0),
        files: new Set(transfers.map((t) => t.url)).size,
        transfers,
      },
      null,
      2,
    ),
  )
  await info.attach('range-transfer-measurements', {
    path: measurementPath,
    contentType: 'application/json',
  })
})
test('removes native layers for an empty date range and restores them', async ({
  page,
}) => {
  await page.goto('/?event=us-daily')
  await page.getByLabel('From', { exact: true }).fill('2026-01-15')
  await page.getByLabel('To', { exact: true }).fill('2026-01-16')
  await expect(
    page.getByText('No observations in this date range.', { exact: true }),
  ).toBeVisible()
  await expect(page.locator('canvas.flood-cog-tile')).toHaveCount(0)
  await page.getByLabel('From', { exact: true }).fill('2026-01-14')
  await expect(page.locator('canvas.flood-cog-tile').first()).toBeAttached()
})

test('rejects servers that ignore ranges and recovers after retry',async({page})=>{
  await page.route('**/national/**/*.tif',route=>route.fulfill({status:200,contentType:'image/tiff',body:Buffer.alloc(16)}))
  await page.goto('/?event=us-daily')
  const sar=page.locator('.map-panel-sar')
  await expect(sar.getByRole('alert')).toContainText('Observation could not be loaded')
  await page.unroute('**/national/**/*.tif')
  await sar.getByRole('button',{name:'Retry overlays'}).click()
  await expect(page.locator('.map-panel [role=alert]')).toHaveCount(0)
  await expect(page.getByText('Loading observation…')).toHaveCount(0,{timeout:30000})
  await expect(page.locator('canvas.flood-cog-tile[data-loaded="true"]').first()).toBeAttached()
})

test('does not present aggregate national timestamps as a paired acquisition gap',async({page})=>{
  await page.goto('/?event=us-daily&view=sources')
  await expect(page.getByText('Acquisition times vary by source. Inspect a point for timestamps.')).toBeVisible()
  await expect(page.getByText(/Observations are .*hours apart/)).toHaveCount(0)
  await expect(page.getByRole('region',{name:'National archive evidence'})).toContainText('68 SAR scenes')
})

test('explains pending daily sources and keeps the historical pilot scientifically qualified', async ({ page }) => {
  await page.route('**/derived/update-status.json', route => route.fulfill({ json: {
    checkedAt: '2026-09-21T01:00:00Z', windowStart: '2026-09-14', windowEnd: '2026-09-20',
    days: [{ date: '2026-09-20', status: 'pending', reason: 'VIIRS daily composite not yet distributed' }],
  } }))
  await page.goto('/?event=us-daily&date=2026-01-14&view=sources')
  await expect(page.getByRole('heading', { name: 'Scientific sources & credits' })).toBeVisible()
  await page.getByText('Daily updates & permanent examples', { exact: true }).click()
  await expect(page.getByText(/2026-09-20: awaiting source data/)).toBeVisible()
  await expect(page.getByText(/January 14, 2026, Seattle and Yukon remain permanent/)).toBeVisible()
  await page.getByRole('button', { name: 'Research', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Central Valley: compare/ })).toBeVisible()
  await expect(page.getByText(/Headline comparison withheld:/)).toBeVisible()
  await expect(page.getByText(/Nearest VIIRS daily composite: 2026-01-13/)).toBeVisible()
  await expect(page.getByText(/2.99–6.41 hours/)).toBeVisible()
  await expect(page.getByText(/9,650 of 10,609 cells/)).toBeVisible()
  await page.getByText('Explore the pilot, methods and proposal', { exact: true }).click()
  const notebook = page.getByRole('link', { name: 'Download the reproducible notebook' })
  await expect(notebook).toHaveAttribute('href', /central-valley.ipynb$/)
  const figure = page.getByRole('img', { name: /Exploratory SAR and VIIRS/ })
  await expect(figure).toBeVisible()
  await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})
