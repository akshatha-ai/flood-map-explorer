#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import {
  rasterLayers,
  retirementCandidates,
  referencedRevisionPaths,
  ownedRevisionPath,
} from './lib/rolling-publication.mjs'
import { verifyRasterHost } from './verify-raster-host.mjs'
const base = (
  process.env.FLOODLENS_ASSET_BASE ||
  'https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev/derived'
).replace(/\/$/, '')
const bucket = process.env.R2_BUCKET || 'flood-map-data',
  dir = resolve('public/data')
const previous = JSON.parse(
  await readFile('public/data/previous-catalog.json', 'utf8'),
)
const catalog = JSON.parse(await readFile('public/data/catalog.json', 'utf8'))
const oldURLs = new Set(rasterLayers(previous).map((l) => l.url))
function wrangler(args) {
  return new Promise((yes, no) => {
    const c = spawn('npx', ['--yes', 'wrangler@4', 'r2', 'object', ...args], {
      stdio: 'inherit',
    })
    c.on('error', no)
    c.on('exit', (n) => (n ? no(Error(`R2 operation failed (${n})`)) : yes()))
  })
}
async function put(path) {
  await wrangler([
    'put',
    `${bucket}/derived/${path}`,
    '--file',
    resolve(dir, path),
    '--content-type',
    path.endsWith('.tif') ? 'image/tiff' : 'application/json',
    '--cache-control',
    path.includes('/revisions/')
      ? 'public, max-age=3600'
      : 'no-cache, max-age=0',
    '--remote',
  ])
}
const report = JSON.parse(
  await readFile(resolve(dir, 'update-status.json'), 'utf8'),
)
const files = []
for (const day of report.days.filter((d) => d.status === 'prepared')) {
  const prefix = `national/${day.date}/revisions/${day.revision}`
  const manifest = JSON.parse(
    await readFile(resolve(dir, prefix, 'manifest.json'), 'utf8'),
  )
  for (const source of Object.values(manifest.sources).flat()) {
    const path = source.url.replace(/^data\//, '')
    if (!ownedRevisionPath(base + '/' + path, base))
      throw Error('Unsafe revision path')
    const bytes = await readFile(resolve(dir, path))
    if (
      bytes.length !== source.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== source.sha256 ||
      source.losslessVerified !== true
    )
      throw Error('Invalid staged raster ' + path)
    if (!oldURLs.has(base + '/' + path)) files.push(path)
  }
  files.push(prefix + '/manifest.json')
}
// Four uploads at a time avoids starting a CLI process serially for every tile.
for (let i = 0; i < files.length; i += 4)
  await Promise.all(files.slice(i, i + 4).map(put))
await verifyRasterHost()
// Each event snapshot follows raster validation. The app's authoritative pointer
// is catalog.json; no failed or partially uploaded revision is discoverable there.
for (const e of catalog.events) await put(`events/${e.id}/manifest.json`)
await put('update-status.json')
await put('catalog.json')
const live = await fetch(base + '/catalog.json', { cache: 'no-store' }).then(
  (r) => {
    if (!r.ok) throw Error('Catalog readback failed')
    return r.json()
  },
)
if (JSON.stringify(live) !== JSON.stringify(catalog))
  throw Error('Catalog readback differs; skip retention')
// Retention only touches revisions this pipeline previously published. A grace
// period protects readers still using a cached catalog. Permanent examples and
// provider originals can never pass ownedRevisionPath.
const now = Date.now()
let queue = [],
  known = []
try {
  const r = await fetch(base + '/retention-queue.json', { cache: 'no-store' })
  if (r.ok) {
    const ledger = await r.json()
    queue = ledger.objects ?? []
    known = ledger.publishedPaths ?? []
  } else if (r.status !== 404) throw Error('Cannot read retention queue')
} catch (e) {
  throw Error('Retention read failed: ' + e.message)
}
if (!Array.isArray(queue) || !Array.isArray(known))
  throw Error('Invalid retention ledger')
const referenced = referencedRevisionPaths(catalog, base)
// Other catalog refreshes may already have hidden expired dates. Keep our own
// published-path inventory so those objects still enter the deletion grace period.
const existing = new Set(queue.map((x) => x.path))
for (const path of retirementCandidates(previous, catalog, known, base))
  if (!existing.has(path))
    queue.push({ path, after: new Date(now + 48 * 3600000).toISOString() })
const keep = []
for (const item of queue) {
  if (
    !ownedRevisionPath(base + '/' + item.path, base) ||
    referenced.has(item.path)
  )
    continue
  if (!Number.isFinite(Date.parse(item.after)))
    throw Error('Invalid retention deadline')
  if (Date.parse(item.after) > now) {
    keep.push(item)
    continue
  }
  try {
    await wrangler(['delete', `${bucket}/derived/${item.path}`, '--remote'])
  } catch {
    keep.push(item)
  }
}
await writeFile(
  resolve(dir, 'retention-queue.json'),
  JSON.stringify(
    { objects: keep, publishedPaths: [...referenced].sort() },
    null,
    2,
  ) + '\n',
)
await put('retention-queue.json')
console.log(
  `Published ${files.length} new artifacts; ${report.days.filter((d) => ['prepared', 'unchanged'].includes(d.status)).length} recent days checked; ${keep.length} objects in retention grace period.`,
)
