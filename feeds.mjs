// All times are UTC milliseconds. A position applies only during [time, end).
const DAY = 86_400_000
const dayEnd = t => (Math.floor(t / DAY) + 1) * DAY
const USGS = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_month.geojson'
const NASA = 'https://eonet.gsfc.nasa.gov/api/v3/events'
const EONET = NASA + '?status=all&days=31'
const number = value => Number.isFinite(value) ? value : null
const validId = id => typeof id === 'string' && /^[a-z0-9_-]+$/i.test(id)
const validPoint = xy => Array.isArray(xy) && Number.isFinite(xy[0]) && Math.abs(xy[0]) <= 180 &&
  Number.isFinite(xy[1]) && Math.abs(xy[1]) <= 90
const timestamp = s => typeof s === 'string' ? Date.parse(s) : NaN

function quakes(feed, now) {
  const rows = new Map()
  if (!Array.isArray(feed?.features)) return []
  for (const f of feed.features) {
    const p = f?.properties, xy = f?.geometry?.coordinates
    if (!validId(f?.id) || p?.type !== 'earthquake' || !validPoint(xy) ||
        !Number.isSafeInteger(p.time) || p.time < 0 || p.time > now) continue
    if (rows.has(f.id) && rows.get(f.id).updated >= (p.updated ?? 0)) continue
    rows.set(f.id, {
      id: f.id, eventId: f.id, source: 'USGS', kind: 'earthquake',
      time: p.time, end: dayEnd(p.time), precision: 'second',
      lon: xy[0], lat: xy[1], depth: number(xy[2]), mag: number(p.mag),
      place: p.place || p.title || 'Location unavailable',
      url: 'https://earthquake.usgs.gov/earthquakes/eventpage/' + f.id,
      magType: p.magType, intensity: number(p.mmi), felt: number(p.felt),
      alert: p.alert, status: p.status, updated: number(p.updated),
      // USGS flag for a potentially tsunamigenic event, not confirmation.
      tsunami: p.tsunami === 1,
    })
  }
  return [...rows.values()]
}

export function snapshotEvents(snapshot) {
  const captured = timestamp(snapshot?.captured)
  return quakes(snapshot?.us, Number.isFinite(captured) ? Math.min(captured, Date.now()) : Date.now())
}

const kinds = new Map([
  ['wildfires', 'wildfire'], ['severeStorms', 'storm'], ['volcanoes', 'volcano'],
  ['Wildfires', 'wildfire'], ['Severe Storms', 'storm'], ['Volcanoes', 'volcano'],
])

function hazards(feed, now, saved = false) {
  if (!Array.isArray(feed?.events)) return []
  const rows = new Map()
  for (const event of feed.events) {
    if (!validId(event?.id) || typeof event.title !== 'string') continue
    const category = event.categories?.[0]
    const kind = kinds.get(category?.id ?? event.category) ?? 'other'
    const closed = event.closed == null ? dayEnd(now) : timestamp(event.closed)
    if (!Number.isFinite(closed)) continue
    // signals.json contains one selected observation with no history or closure.
    // It can only support that observation's UTC day.
    const geometry = saved
      ? [{type: 'Point', date: event.time, coordinates: event.xy}]
      : event.geometry
    if (!Array.isArray(geometry)) continue
    const points = new Map()
    for (const g of geometry) {
      const time = timestamp(g?.date)
      if (time <= now && time < closed && time >= 0) points.set(time, g)
    }
    let end = Math.min(closed, dayEnd(now))
    for (const [time, g] of [...points].sort(([a], [b]) => b - a)) {
      const until = saved ? Math.min(dayEnd(time), end) : end
      end = time
      // A polygon or invalid fix still ends the preceding point's interval.
      if (until <= now - 31 * DAY || g.type !== 'Point' || !validPoint(g.coordinates)) continue
      const id = event.id + '-' + time
      rows.set(id, {
        id, eventId: event.id, source: 'NASA EONET', kind, time, end: until,
        precision: time % DAY === 0 ? 'day' : 'second',
        lon: g.coordinates[0], lat: g.coordinates[1], place: event.title,
        depth: null, mag: null, url: NASA + '/' + event.id,
        category: category?.title ?? event.category ?? 'Other',
        magnitudeValue: number(g.magnitudeValue), magnitudeUnit: g.magnitudeUnit,
      })
    }
  }
  return [...rows.values()]
}

// Cache each provider separately so a single outage never hides the other feed.
const memory = new Map()
async function stored(url) {
  if (memory.has(url)) return memory.get(url)
  try {
    const cache = await caches.open('hazard-feeds-v1')
    const response = await cache.match(url)
    if (response) return await response.json()
  } catch { /* Cache Storage is optional in private or insecure contexts. */ }
}

async function remember(url, payload) {
  memory.set(url, payload)
  try {
    const cache = await caches.open('hazard-feeds-v1')
    await cache.put(url, Response.json(payload))
  } catch { /* Quota or storage disabled. The in-memory copy remains usable. */ }
}

async function request(url, timeout) {
  const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(timeout)})
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}

async function load(source, url, local, parse) {
  try {
    const data = await request(url, 7000)
    const now = Date.now()
    const events = parse(data, now)
    if (!events.length) throw new Error('No usable observations')
    const generated = data.metadata?.generated
    const updated = Number.isSafeInteger(generated) && generated > 0 && generated <= now ? generated : now
    void remember(url, {data, updated})
    return {events, updated}
  } catch {
    const copy = await stored(url)
    if (copy && Number.isFinite(copy.updated)) {
      const events = parse(copy.data, copy.updated)
      if (events.length) return {events, updated: copy.updated, error: source + ' unavailable, using cached data'}
    }
    try {
      const data = await request(new URL(local, import.meta.url), 1200)
      const updated = timestamp(data.retrieved ?? data.captured)
      if (!Number.isFinite(updated)) throw new Error('Invalid snapshot time')
      const events = url === USGS ? snapshotEvents(data) : hazards(data, Math.min(updated, Date.now()), true)
      if (events.length) return {events, updated, error: source + ' unavailable, using saved observations'}
    } catch { /* Return the other provider even if this fallback is missing. */ }
    return {events: [], updated: 0, error: source + ' unavailable'}
  }
}

export async function loadLive() {
  const results = await Promise.all([
    load('USGS', USGS, './snapshot.json', quakes),
    load('NASA EONET', EONET, './signals.json', hazards),
  ])
  return {
    events: results.flatMap(r => r.events).sort((a, b) => b.time - a.time),
    updated: Math.max(...results.map(r => r.updated)),
    errors: results.flatMap(r => r.error ? [r.error] : []),
  }
}
