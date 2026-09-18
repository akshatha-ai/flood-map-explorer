import { readFile } from 'node:fs/promises'
const catalog = JSON.parse(await readFile('public/data/catalog.json', 'utf8'))
const base = (
  process.env.FLOODLENS_ASSET_BASE ||
  'https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev/derived'
).replace(/\/$/, '')
const layers = catalog.events.flatMap((e) =>
  e.dates.flatMap((d) =>
    Object.values(d.observations).flatMap((o) =>
      o.layers.filter((l) => l.kind === 'cog'),
    ),
  ),
)
export async function verifyRasterHost() {
  for (let i = 0; i < layers.length; i += 4)
    await Promise.all(
      layers.slice(i, i + 4).map(async (layer) => {
        const url = layer.url.startsWith('data/')
          ? base + '/' + layer.url.slice(5)
          : layer.url
        const response = await fetch(url, {
          headers: {
            Range: 'bytes=0-15',
            Origin: 'https://akshatha-ai.github.io',
          },
          signal: AbortSignal.timeout(30000),
        })
        if (response.status !== 206) {
          await response.body?.cancel()
          throw new Error(
            `Raster host must honor byte ranges: ${response.status} ${url}`,
          )
        }
        const cors = response.headers.get('access-control-allow-origin')
        if (cors !== '*' && cors !== 'https://akshatha-ai.github.io') {
          await response.body?.cancel()
          throw new Error(`Missing Pages CORS permission: ${url}`)
        }
        const range = response.headers.get('content-range')
        if (range !== `bytes 0-15/${layer.bytes}`) {
          await response.body?.cancel()
          throw new Error(`Raster length mismatch: ${range} ${url}`)
        }
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (
          bytes.length !== 16 ||
          !(
            (bytes[0] === 73 && bytes[1] === 73) ||
            (bytes[0] === 77 && bytes[1] === 77)
          )
        )
          throw new Error(`Invalid TIFF response: ${url}`)
      }),
    )
  console.log(
    `Verified byte-range serving and Pages CORS for ${layers.length} national rasters.`,
  )
}
if (process.argv[1]?.endsWith('verify-raster-host.mjs'))
  await verifyRasterHost()
