import {test} from 'node:test'
import assert from 'node:assert/strict'
import {snapshotEvents} from './feeds.mjs'

const now = Date.UTC(2026, 0, 2, 16)
const dayEnd = Date.UTC(2026, 0, 3)
const iso = t => new Date(t).toISOString()
const quake = {
  id: 'us1234', geometry: {type: 'Point', coordinates: [179.1, -2, 0]},
  properties: {place: 'Example', type: 'earthquake', time: now - 5000, mag: 0,
    tsunami: 1, mmi: 3, felt: 0, url: 'https://example.com/untrusted'},
}
const snapshot = {captured: iso(now), us: {features: [quake]}}
const fix = (delta, lon) => ({date: iso(now + delta), type: 'Point', coordinates: [lon, 20]})
const cyclone = {
  id: 'EONET_123', title: 'Cyclone', categories: [{id: 'severeStorms', title: 'Severe Storms'}],
  geometry: [fix(-3000, 2), fix(-5000, 1), fix(-3000, 2), fix(2000, 4), fix(-1000, 3)],
  closed: iso(now - 1500),
}
const nasa = {events: [cyclone]}

function setup(t, fetch) {
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', fetch)
  return import('./feeds.mjs?' + t.name)
}

test('USGS preserves zero values, rejects bad locations, future reports and non-quakes', t => {
  t.mock.method(Date, 'now', () => now)
  const rows = snapshotEvents({...snapshot, us: {features: [
    quake, quake, null, {...quake, id: 'bad', geometry: {coordinates: [181, 2]}},
    {...quake, id: 'later', properties: {...quake.properties, time: now + 1}},
    {...quake, id: 'blast', properties: {...quake.properties, type: 'quarry blast'}},
  ]}})
  assert.equal(rows.length, 1)
  const [q] = rows
  assert.equal(q.end, dayEnd)
  assert.equal(q.mag, 0)
  assert.equal(q.depth, 0)
  assert.equal(q.felt, 0)
  assert.equal(q.intensity, 3)
  assert.equal(q.tsunami, true)
  assert.equal(q.url, 'https://earthquake.usgs.gov/earthquakes/eventpage/us1234')
})

test('EONET moves at observation times and stops at closure, even when unsorted', async t => {
  const {loadLive} = await setup(t, async url => Response.json(String(url).includes('usgs.gov') ? snapshot.us : nasa))
  const {events, updated, errors} = await loadLive()
  assert.deepEqual(errors, [])
  assert.equal(updated, now)
  const points = events.filter(x => x.kind === 'storm')
  assert.equal(points.length, 2)
  const at = t => points.filter(x => x.time <= t && t < x.end).map(x => x.lon)
  assert.deepEqual(at(now - 6000), [])
  assert.deepEqual(at(now - 4000), [1])
  assert.deepEqual(at(now - 3000), [2])
  assert.deepEqual(at(now - 1500), [])
  assert.deepEqual(at(now), [])
  assert.equal(points[0].eventId, points[1].eventId)
  assert.notEqual(points[0].id, points[1].id)
})

test('provider outages fall back independently without replacing cache with malformed data', async t => {
  let down = false
  const {loadLive} = await setup(t, async url => {
    if (String(url).includes('usgs.gov')) return Response.json(down ? {} : snapshot.us)
    return Response.json(nasa)
  })
  await loadLive()
  down = true
  const {events, errors} = await loadLive()
  assert.equal(events.length, 3)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /USGS.*cached/)
})

test('cold offline start reads local data and never extends an isolated NASA observation beyond its day', async t => {
  const {loadLive} = await setup(t, async url => {
    if (String(url).endsWith('snapshot.json')) return Response.json(snapshot)
    if (String(url).endsWith('signals.json')) return Response.json({
      captured: iso(now), events: [{id: 'EONET_5', title: 'Wildfire', time: '2026-01-01T00:00:00Z',
        category: 'Wildfires', xy: [10, 11]}],
    })
    throw new Error('Offline')
  })
  const {events, errors, updated} = await loadLive()
  assert.equal(updated, now)
  assert.equal(errors.length, 2)
  const fire = events.find(x => x.kind === 'wildfire')
  assert.equal(fire.precision, 'day')
  assert.equal(fire.end, Date.UTC(2026, 0, 2))
  assert.equal(events.length, 2)
})

test('a future point cannot move an open event early and a polygon supersedes a previous point', async t => {
  const open = {...cyclone, closed: null}
  const polygon = {...open, id: 'EONET_222', geometry: [fix(-5000, 6), {...fix(-3000, 5), type: 'Polygon'}]}
  const {loadLive} = await setup(t, async url => Response.json(String(url).includes('usgs.gov') ?
    snapshot.us : {events: [open, polygon]}))
  const {events} = await loadLive()
  const current = events.filter(x => x.kind === 'storm' && x.time <= now && now < x.end)
  assert.deepEqual(current.map(x => x.lon), [3])
  assert.equal(current[0].end, dayEnd)
  assert.equal(events.find(x => x.eventId === polygon.id).end, now - 3000)
})

test('when all sources fail there is no fabricated capture time', async t => {
  const {loadLive} = await setup(t, async () => new Response('Unavailable', {status: 503}))
  const {events, updated, errors} = await loadLive()
  assert.deepEqual(events, [])
  assert.equal(updated, 0)
  assert.equal(errors.length, 2)
})
