import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'

const host = 'https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev'

// Exercise production-shaped R2 URLs under the real page CSP, using pinned
// source-derived PNGs so availability of external providers cannot hide regressions.
test.beforeEach(async ({ page }) => {
  const catalog = JSON.parse(await readFile('public/data/catalog.json', 'utf8'))
  for (const event of catalog.events) for (const date of event.dates) {
    for (const observation of Object.values(date.observations) as { layers: { url: string }[] }[]) {
      for (const layer of observation.layers) {
        if (layer.url.startsWith('data/')) layer.url = `${host}/derived/${layer.url.slice(5)}`
      }
    }
  }
  await page.route(`${host}/derived/catalog.json`, route => route.fulfill({ json: catalog }))
  await page.route(`${host}/derived/previews/*.png`, async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop()
    await route.fulfill({ contentType: 'image/png', body: await readFile(`public/data/previews/${name}`) })
  })
})

test('loads colored SAR and VIIRS pixels from R2 on both dates', async ({ page }, testInfo) => {
  const violations: string[] = []
  page.on('console', message => { if (/Content Security Policy/i.test(message.text())) violations.push(message.text()) })
  await page.goto('/')
  for (const date of ['2025-12-14', '2025-12-17']) {
    await page.getByLabel('Observation date', { exact: true }).selectOption(date)
    for (const product of ['sar', 'viirs']) {
      const tab = page.getByRole('button', { name: product === 'sar' ? 'SIENA radar map' : 'NOAA/JPSS VIIRS', exact: true })
      if (await tab.isVisible()) await tab.click()
      const panel = page.locator(`.map-panel-${product}`)
      const image = panel.locator('img.flood-classification')
      await expect(image).toBeVisible()
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
      await expect(panel.getByText('Loading observation…')).toHaveCount(0)
      // Inspect rendered map pixels, not just presence of a layer element or URL.
      const png = PNG.sync.read(await panel.locator('.single-map').screenshot())
      let colored = 0
      for (let i = 0; i < png.data.length; i += 4) {
        const [r,g,b] = png.data.subarray(i, i + 3)
        if (product === 'sar' ? r > 190 && g < 115 && b < 140 :
          (b > 170 && r < 100) || (r > 180 && g < 150 && b < 110)) colored++
      }
      expect(colored, `${date} ${product}: visible classified flood pixels`).toBeGreaterThan(5)
    }
  }
  expect(violations.filter(message => message.includes(host))).toEqual([])
  await page.locator('.comparison-card').screenshot({ path: testInfo.outputPath('flood-overlays.png') })
})

test('reports broken overlays and retries instead of claiming readiness', async ({ page }) => {
  await page.route(`${host}/derived/previews/*siena.png`, route => route.fulfill({ status: 404, body: '' }))
  await page.goto('/')
  const panel = page.locator('.map-panel-sar')
  await expect(panel.getByRole('alert')).toContainText('Observation could not be loaded')
  await page.unroute(`${host}/derived/previews/*siena.png`)
  await panel.getByRole('button', { name: 'Retry overlays' }).click()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await expect.poll(() => panel.locator('img.flood-classification').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
})

test('opacity changes keep the existing layers and rapid date changes remove old images', async ({ page }) => {
  await page.goto('/')
  const panel = page.locator('.map-panel-sar')
  await expect.poll(() => panel.locator('img.flood-classification').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await panel.locator('img.flood-classification').evaluate(img => img.setAttribute('data-original', 'yes'))
  const slider = panel.getByRole('slider', { name: 'Overlay' })
  await slider.fill('0.4')
  await expect(panel.locator('img[data-original="yes"]')).toHaveCSS('opacity', '0.4')
  await page.getByLabel('Observation date', { exact: true }).selectOption('2025-12-14')
  await page.getByLabel('Observation date', { exact: true }).selectOption('2025-12-17')
  await expect(panel.locator('img.flood-classification')).toHaveCount(1)
  await expect(panel.locator('img.flood-classification')).toHaveAttribute('src', /2025-12-17/)
  await expect(panel.locator('img.flood-classification')).toHaveCSS('opacity', '0.4')
})

test('shows Yukon VIIRS for all three dates and SAR only for its actual acquisition', async ({ page }) => {
  await page.goto('/?event=yukon-2026')
  await expect(page.getByRole('heading', { name: 'Downstream Yukon River', exact: true })).toBeVisible()
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('2026-06-23')
  await expect(page.getByLabel('To', { exact: true })).toHaveValue('2026-06-25')
  for (const day of ['23', '24', '25']) {
    await page.getByLabel('Observation date', { exact: true }).selectOption(`2026-06-${day}`)
    const viirs = page.locator('.map-panel-viirs img.flood-classification')
    await expect.poll(() => viirs.evaluateAll((images: HTMLImageElement[]) => images.length === 1 && images.every(image => image.complete && image.naturalWidth > 0))).toBe(true)
    await expect(page.locator('.map-panel-sar img.flood-classification')).toHaveCount(day === '24' ? 2 : 0)
    if (day === '24') {
      await expect.poll(() => page.locator('.map-panel-sar img.flood-classification').evaluateAll((images: HTMLImageElement[]) => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true)
    }
  }
  const tab = page.getByRole('button', { name: 'NOAA/JPSS VIIRS', exact: true })
  if (await tab.isVisible()) await tab.click()
  await page.getByText('VIIRS class legend', { exact: true }).click()
  await expect(page.locator('.map-panel-viirs').getByText('Cloud cover', { exact: true })).toBeVisible()
})

test('bundled Seattle cloud pixels remain opaque instead of exposing the basemap', async () => {
  const png = PNG.sync.read(await readFile('public/data/previews/2025-12-14-viirs.png'))
  let clouds = 0
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i] === 200 && png.data[i+1] === 200 && png.data[i+2] === 200 && png.data[i+3] === 255) clouds++
  }
  expect(clouds / (png.width * png.height)).toBeGreaterThan(0.25)
})
