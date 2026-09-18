import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { attachNational } from './lib/national-catalog.mjs'
import { validateCatalog } from './lib/ingestion-utils.mjs'
const dir = resolve('public/data')
const catalog = await attachNational(
  JSON.parse(await readFile(resolve(dir, 'catalog.json'), 'utf8')),
  dir,
)
const errors = validateCatalog(catalog)
if (errors.length) throw new Error(errors.join('\n'))
await writeFile(
  resolve(dir, 'catalog.json'),
  JSON.stringify(catalog, null, 2) + '\n',
)
for (const e of catalog.events) {
  await mkdir(resolve(dir, 'events', e.id), { recursive: true })
  await writeFile(
    resolve(dir, 'events', e.id, 'manifest.json'),
    JSON.stringify(e, null, 2) + '\n',
  )
}
console.log(`U.S. catalog: ${catalog.events.length} entries`)
