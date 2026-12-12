import { findEvent } from '../catalog.mjs'

const $ = id => document.getElementById(id)
const number = n => n.toLocaleString('en-US', {maximumFractionDigits: 6})
const present = v => v != null && v !== ''
const upperFirst = value => value.charAt(0).toUpperCase() + value.slice(1)
const created = Date.now()
const references = []
const usgs = 'https://earthquake.usgs.gov/'
const terms = usgs + 'data/comcat/data-eventterms.php'

function node(tag, text) {
  const item = document.createElement(tag)
  if (present(text)) item.textContent = text
  return item
}

function date(ms, precision = 'second') {
  const time = new Date(ms)
  const options = {timeZone:'UTC', year:'numeric'}
  if (time.getUTCFullYear() <= 0) options.era = 'short'
  if (precision !== 'year') options.month = 'long'
  if (!['year','month'].includes(precision)) options.day = 'numeric'
  const label = time.toLocaleDateString('en-GB',options)
  const length = {hour:2,minute:5,second:8}[precision]
  return length ? label + ' · ' + time.toISOString().split('T')[1].slice(0,length) + ' UTC' : label
}

function entry(list, label, value) {
  if (!present(value)) return
  const group = node('div')
  group.append(node('dt',label),node('dd',value))
  $(list).append(group)
}

function milestone(label, when) {
  const item = node('li',label)
  item.append(node('span',when))
  $('timeline').append(item)
}

function official(url) {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' && /(^|\.)(usgs\.gov|nasa\.gov|noaa\.gov|doi\.org|tsunami\.gov)$/i.test(u.hostname)) return u.href
  } catch { /* No link for a malformed source. */ }
}

function cite(label, url) {
  const href = official(url)
  if (!href) return
  references.push({label, url:href})
  const item = node('li')
  const link = node('a',label + ' ↗')
  Object.assign(link,{href, target:'_blank', rel:'noopener noreferrer'})
  item.append(link)
  $('sources').append(item)
}

function describe(e) {
  const quake = e.kind === 'earthquake' || e.source === 'NOAA NCEI'
  const nasa = e.source === 'NASA EONET'
  const when = date(e.time,e.precision)
  const period = e.precision === 'year' || e.precision === 'month' ? 'in' : 'on'
  const category = e.category || upperFirst(e.kind || 'event')
  const magnitude = Number.isFinite(e.mag) ? number(e.mag) : null
  const depth = Number.isFinite(e.depth) ? number(e.depth) + ' km' : null
  const lat = number(Math.abs(e.lat)) + '°' + (e.lat < 0 ? 'S' : 'N')
  const lon = number(Math.abs(e.lon)) + '°' + (e.lon < 0 ? 'W' : 'E')
  const limit = text => $('limits').append(node('p',text))
  document.title = e.place + ' · SeismicWorld'
  document.querySelector('h1').textContent = e.place
  $('kind').textContent = (quake ? 'Earthquake' : category) + ' report'
  $('provider').textContent = e.source
  $('mapLink').href = '../?event=' + encodeURIComponent(e.id)
  $('coords').textContent = lat + '   ·   ' + lon
  const subject = magnitude ? 'a magnitude ' + magnitude + ' earthquake' : 'an earthquake'
  $('summary').textContent = quake
    ? e.source + ' lists ' + subject + ' ' + period + ' ' + when + '.' +
      (depth ? ' The reported depth was ' + depth + '.' : '')
    : e.source + ' recorded this observation ' + period + ' ' + when +
      '. The point marks the reported location at that time.'
  if (e.source === 'NOAA NCEI' && present(e.deaths)) {
    $('summary').textContent += ' The database reports ' + number(e.deaths) + (e.deaths === 1 ? ' death.' : ' deaths.')
  }
  if (official(e.url)) {
    $('official').href = e.url
    $('official').textContent = 'Open ' + e.source + ' record ↗'
  } else $('official').hidden = true

  if (quake) {
    entry('metrics','Magnitude',magnitude ?? 'Unknown')
    entry('metrics','Depth',depth ?? 'Unknown')
    if (present(e.intensity)) entry('metrics','Max intensity',number(e.intensity) + ' MMI')
    else if (present(e.status)) entry('metrics','Review',upperFirst(e.status))
    else entry('metrics','Date precision',upperFirst(e.precision))
    if (present(e.felt)) entry('metrics','Felt reports',number(e.felt))
    else if (present(e.deaths)) entry('metrics','Reported deaths',number(e.deaths))
  } else {
    entry('metrics','Category',category)
    entry('metrics','Date precision',upperFirst(e.precision))
    if (present(e.magnitudeValue)) entry('metrics','Measurement',number(e.magnitudeValue) + ' ' + (e.magnitudeUnit || ''))
  }
  entry('details','Record ID',e.eventId || e.id)
  entry('details',quake ? 'Origin date' : 'Observation',when)
  entry('details',quake ? 'Epicentre' : 'Position',lat + ', ' + lon)
  if (quake) entry('details','Magnitude type',e.magType || 'Unspecified')
  entry('details','Source status',e.status)
  if (present(e.alert)) entry('details','USGS PAGER level',upperFirst(e.alert))
  if (e.source === 'USGS') {
    entry('details','USGS tsunami flag',e.tsunami === true ? 'Set' : e.tsunami === false ? 'Unset' : null)
    limit('USGS may revise the magnitude, depth and location. An automatic solution has not yet had human review.')
    if (e.tsunami != null) limit('The tsunami flag identifies large offshore events for referral to NOAA. It cannot confirm or rule out a tsunami.')
    if (present(e.felt)) limit('Felt reports count submitted responses. They cannot measure how many people experienced shaking.')
  } else if (nasa) {
    limit('Observation dates may follow the start of an event. Later observations can place the same event at a different location.')
    limit('A single point cannot describe the full affected area or establish a connection to nearby earthquakes.')
  } else {
    limit('Historical epicentres and magnitudes can be estimates reconstructed from written accounts. Coordinate digits do not indicate location accuracy.')
  }
  if (e.precision !== 'second') {
    limit('The record gives the ' + (quake ? 'origin' : 'observation') + ' time to the ' + e.precision + '. Finer timing is unknown.')
  }
  if (present(e.intensity)) limit('Modified Mercalli intensity (MMI) describes shaking at a location. Magnitude measures the size of the earthquake.')
  if (present(e.deaths) || present(e.damage) || (e.source === 'NOAA NCEI' && e.tsunami)) {
    $('impact').hidden = false
    if (present(e.deaths)) entry('effects','Reported deaths',number(e.deaths))
    if (present(e.damage)) entry('effects','Reported damage','US$' + number(e.damage) + ' million')
    if (e.source === 'NOAA NCEI' && e.tsunami) entry('effects','Tsunami record','Linked by NOAA')
    $('impactNote').textContent = 'These figures reflect the catalogue totals. Historical estimates can be incomplete. Missing values do not imply zero losses.'
  }
  milestone(quake ? 'Earthquake origin' : 'Observation recorded',when)
  if (Number.isFinite(e.updated)) milestone('Source record updated',date(e.updated))
  milestone('Report compiled',date(created))
  cite(e.source + ' · ' + (e.eventId || e.id),e.url)
  if (e.source === 'USGS') {
    cite('USGS · Catalogue field definitions',terms)
    if (e.tsunami) cite('NOAA · Tsunami Warning Centers','https://www.tsunami.gov/')
  } else if (nasa) {
    cite('NASA · EONET data definitions','https://eonet.gsfc.nasa.gov/docs/v3')
  } else if (e.source === 'NOAA NCEI') {
    cite('NOAA NCEI · Significant Earthquake Database','https://doi.org/10.7289/V5TD9V7K')
  }
}

// Longitude wraps at the antimeridian. Clamp the map centre near the poles,
// keeping the marker on the actual coordinate rather than the viewport centre.
async function map(e) {
  try {
    const response = await fetch('../land.json')
    if (!response.ok) return
    const land = await response.json()
    const rings = land.features.flatMap(f => f.geometry.coordinates)
    $('land').setAttribute('d',rings.map(ring => 'M' + ring.map(([x,y]) =>
      x.toFixed(3)+','+(-y).toFixed(3)).join('L') + 'Z').join(''))
    const y = Math.max(-76,Math.min(76,e.lat))
    $('region').setAttribute('transform','translate(210 94) scale(6) translate('+(-e.lon)+' '+y+')')
    $('target').setAttribute('transform','translate(210 '+(94+6*(y-e.lat))+')')
    $('locator').removeAttribute('hidden')
    cite('Natural Earth · Regional coastline','https://www.naturalearthdata.com/')
  } catch { /* Coordinate caption remains available offline. */ }
}

function download(event, analysis) {
  const data = {compiled:new Date(created).toISOString(),event,analysis,references}
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const link = node('a')
  link.download = 'SeismicWorld-' + event.id.replace(/[^a-z0-9_-]/gi,'_') + '.json'
  link.href = url
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

// USGS text products may contain HTML. Extract text only, never insert
// provider markup or request external images embedded in a product.
function plainText(markup) {
  return markup.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'')
    .replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&')
    .replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
}

async function enrich(e, analysis) {
  if (!/^[a-z0-9_-]+$/i.test(e.id)) return
  const url = usgs + 'fdsnws/event/1/query?format=geojson&eventid=' + encodeURIComponent(e.id)
  $('context').hidden = false
  $('update').textContent = 'Checking for USGS analysis…'
  try {
    const response = await fetch(url,{signal:AbortSignal.timeout(7000)})
    if (!response.ok) throw new Error('Detail unavailable')
    const detail = await response.json()
    const p = detail.properties
    if (detail.id !== e.id && !p.ids?.split(',').includes(e.id)) throw new Error('Event ID mismatch')
    const products = p.products || {}
    cite('USGS · Detailed event data',url)
    analysis.source = url
    analysis.updated = p.updated
    const rows = node('dl')
    for (const [label,key] of [['Reporting network','net'],['Stations used','nst'],['Azimuthal gap (°)','gap'],['Timing residual RMS (s)','rms']]) {
      if (!present(p[key])) continue
      analysis[key] = p[key]
      rows.append(node('dt',label),node('dd',p[key]))
    }
    if (rows.children.length) $('analysis').append(rows)
    for (const key of ['tectonic-summary','general-text','impact-text']) {
      if (key === 'general-text' && analysis['tectonic-summary']) continue
      const product = products[key]?.find(item => item.status !== 'DELETE' && typeof item.contents?.['']?.bytes === 'string')
      if (!product) continue
      const text = plainText(product.contents[''].bytes)
      if (!text) continue
      analysis[key] = text
      if (key === 'tectonic-summary' && !/tectonic summary/i.test(text)) {
        $('analysis').append(node('h3','Tectonic setting'))
      }
      $('analysis').append(node('p',text))
    }
    const revised = e.updated && p.updated !== e.updated
    const available = $('analysis').children.length > 0
    $('update').textContent = (available ? 'Additional data from USGS' : 'No additional analysis available') +
      (Number.isFinite(p.updated) ? ' · ' + date(p.updated) : '') + '.' +
      (revised ? ' This version differs from the catalogue record shown above.' : '')
  } catch {
    $('update').textContent = 'Additional USGS data could not be loaded. The catalogue record is shown above.'
  }
}

async function start() {
  const id = new URLSearchParams(location.search).get('id')
  const event = id && await findEvent(id)
  if (!event) {
    $('notice').textContent = id ? 'This event is unavailable in the current catalogue. Return to the map to select another record.' : 'Choose an event on the map to read its report.'
    return
  }
  describe(event)
  const analysis = {}
  $('print').onclick = () => window.print()
  $('export').onclick = () => download(event,analysis)
  $('notice').hidden = true
  $('report').hidden = $('tools').hidden = false
  map(event)
  if (event.source === 'USGS') enrich(event,analysis)
}

start().catch(()=>{
  $('notice').textContent = 'The event catalogue could not be loaded. Check your connection and reload this report.'
})
