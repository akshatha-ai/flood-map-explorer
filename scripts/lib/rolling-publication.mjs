const PINNED = new Set(['2026-01-14'])
export function rasterLayers(catalog) {
  return catalog.events.flatMap(e => e.dates.flatMap(d => Object.values(d.observations).flatMap(o => o.layers.filter(l => l.kind === 'cog'))))
}
export function ownedRevisionPath(url, base) {
  if (!url.startsWith(base + '/')) return null
  const path = url.slice(base.length + 1)
  const match = /^national\/(\d{4}-\d{2}-\d{2})\/revisions\/[a-f0-9]{24}\/[A-Za-z0-9_.-]+\.(tif|json)$/.exec(path)
  return match && !PINNED.has(match[1]) ? path : null
}
export function retiredObjects(previous, current, base) {
  const retained = new Set(rasterLayers(current).map(l=>l.url))
  const retired = new Set()
  for (const l of rasterLayers(previous)) {
    if (retained.has(l.url)) continue
    const p = ownedRevisionPath(l.url,base)
    if (p) {retired.add(p);retired.add(p.slice(0,p.lastIndexOf('/')+1)+'manifest.json')}
  }
  // Never remove a manifest for a revision still referenced by any current tile.
  for(const l of rasterLayers(current)) {
    const p=ownedRevisionPath(l.url,base)
    if(p)retired.delete(p.slice(0,p.lastIndexOf('/')+1)+'manifest.json')
  }
  return [...retired].sort()
}
