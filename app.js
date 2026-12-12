import { compare } from './match.mjs'

const $ = id => document.getElementById(id)
const hour = 3_600_000
const statuses = {
  'All events': ['#182e38'],
  'Candidate': ['#145679', 'One report fits the time and distance limits. The agencies may still share observations.'],
  'Shared origin likely': ['#a73619', 'The USGS network and EMSC author indicate a likely shared source. Treat these as one line of evidence.'],
  'Ambiguous': ['#664281', 'At least one report has multiple possible counterparts. Check each pairing before drawing a conclusion.'],
  'Unpaired': ['#596166', 'No EMSC report fits the current limits. Timing, coverage and catalogue thresholds can explain a gap.']
}
const statusNames = Object.keys(statuses)
let data, all = [], shown = [], selected, filter = statusNames[0]
let start, end, timer, api = false, request = 0, zoom = 1, panX = 0, panY = 0
let selectedReport, bins, binWidth
const scrub = $('scrub')
const world = $('world')
const key = r => r.eventId
const fixed = n => Number.isFinite(n) ? n.toFixed(1) : '—'
const depth = n => Number.isFinite(n) ? fixed(n)+' km' : '—'
const place = p => p.place || p.title || 'Location unavailable'
const reportID = q => q.unid || q.source_id || [q.time,q.auth,q.lat,q.lon].join('-')
const tone = name => statuses[name][0]
const stamp = t => new Date(t).toISOString()
const date = t => new Date(t).toLocaleDateString('en-GB', {day:'2-digit',month:'short',timeZone:'UTC'})
const clock = t => stamp(t).slice(11,19)
const when = t => date(t) + ' ' + clock(t)
const position = ([x,y]) => [((x+390)%360)*10/3, (90-y)*10/3]
const limit = (n, max) => Math.min(max, Math.max(0, n))

function el(tag, value, cls) {
  const node = document.createElement(tag)
  if (value != null) node.textContent = value
  if (cls) node.className = cls
  return node
}
function svg(tag, attrs, container) {
  const node = document.createElementNS(world.namespaceURI, tag)
  for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v)
  container.append(node)
  return node
}
function badge(name) {
  const node = el('span', name, 'tag')
  node.style.setProperty('--tone', tone(name))
  return node
}
function source(name, url) {
  const link = el('a', name + ' ↗')
  if (/^https:\/\//i.test(url)) link.href = url
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  return link
}
async function json(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(response.statusText)
  if (url==='./snapshot.json') api = response.headers?.get('X-SeismicWorld-API')==='1'
  return response.json()
}

function restoreLink(params) {
  selected = params.get('event')
  selectedReport = params.get('report')
  if (statusNames.includes(params.get('status'))) filter = params.get('status')
  for (const id of ['sort','magnitude']) {
    if (Array.from($(id).options).some(o=>o.value===params.get(id))) $(id).value=params.get(id)
  }
  $('query').value = params.get('q') || ''
  for (const [name,input] of [['radius',$('radius')],['cutoff',scrub]]) {
    const value = params.get(name)
    if (value && Number.isSafeInteger(Number(value))) input.value = value
  }
}

function checkLink(params) {
  const warnings = []
  if (params.has('captured') && params.get('captured')!==data.captured)
    warnings.push('The snapshot has changed. Results may differ from the saved investigation.')
  if (params.has('event') && params.get('event')!==selected)
    warnings.push('The linked event is unavailable in this selection.')
  else if (params.has('report') && params.get('report')!==selectedReport)
    warnings.push('The linked EMSC report is unavailable.')
  $('warning').textContent = warnings.join(' ')
  $('changed').hidden = !warnings.length
}

function investigationURL() {
  const url = new URL(location.href)
  const params = new URLSearchParams({
    captured:data.captured, radius:$('radius').value, cutoff:scrub.value,
    status:filter, magnitude:$('magnitude').value, sort:$('sort').value
  })
  if (selected) params.set('event',selected)
  if (selectedReport) params.set('report',selectedReport)
  if ($('query').value) params.set('q',$('query').value)
  url.search = params
  url.hash = ''
  return url.href
}

$('copyLink').onclick = async () => {
  stop()
  const url = investigationURL()
  $('shareURL').value = url
  // The address bar remains usable when clipboard access is unavailable.
  if (location.protocol!=='file:') {
    try { history.replaceState(null,'',url) } catch { /* sandboxed preview */ }
  }
  try {
    await navigator.clipboard.writeText(url)
    $('shareStatus').textContent='Link copied'
    $('shareURL').hidden = true
  } catch {
    $('shareStatus').textContent='Copy the selected link'
    $('shareURL').hidden = false
    $('shareURL').select()
  }
}
$('shareURL').onclick = () => $('shareURL').select()

function prepare(land) {
  // Exclude unusable coordinates before aligning matcher results to feed IDs.
  data.us.features = data.us.features.filter(f => {
    const xy = f?.geometry?.coordinates
    return Number.isFinite(f?.properties?.time) && Array.isArray(xy) &&
      Number.isFinite(xy[0]) && Math.abs(xy[0])<=180 &&
      Number.isFinite(xy[1]) && Math.abs(xy[1])<=90
  })
  $('capture').textContent = 'Snapshot · ' + date(data.captured) + ' ' + stamp(data.captured).slice(0,4) + ' · ' + clock(data.captured).slice(0,5) + ' UTC'
  $('inventory').textContent = data.us.features.length + ' USGS weekly M4.5+ events are compared with ' + data.eu.features.length + ' EMSC M4.5+ reports in the saved snapshot.'
  for (const name of statusNames) {
    const button = el('button')
    button.style.setProperty('--tone',tone(name))
    button.append(el('span',name,name === statusNames[0] ? '' : 'dotLabel'),el('strong'))
    button.onclick = () => { filter = name; draw(true) }
    $('filters').append(button)
    if (statuses[name][1]) {
      const line = el('p')
      line.append(badge(name),statuses[name][1])
      $('definitions').append(line)
    }
  }

  const rings = land.features.flatMap(f => f.geometry.coordinates)
  $('land').setAttribute('d', rings.map(r => 'M' + r.map(([x,y]) =>
    [(x+30)*10/3,(90-y)*10/3].map(n=>n.toFixed(2))).join('L') + 'Z').join(''))

  const times = data.us.features.map(f => f.properties.time).filter(Number.isFinite)
  end = Math.max(Date.parse(data.captured), Math.max(...times) + 60_000)
  start = Math.min(end - 168*hour, Math.min(...times))
  scrub.min = start
  scrub.max = end
  scrub.value = end
  bins = Array(84).fill(0)
  binWidth = (end-start)/bins.length
  for (const t of times) bins[Math.floor((t-start)/binWidth)]++
  const peak = Math.max(1,...bins)
  for (const n of bins) {
    const bar = el('i')
    bar.style.height = (100*n/peak)+'%'
    $('bars').append(bar)
  }
  for(let i=0; i<=7; i++) $('days').append(el('span', date(start+(end-start)*i/7)))
}

scrub.onpointermove = e => {
  const bounds=scrub.getBoundingClientRect()
  const fraction = limit((e.clientX-bounds.left)/bounds.width,1)
  const i = Math.min(bins.length-1,Math.floor(bins.length*fraction))
  const t = start+i*binWidth
  $('bin').textContent = date(t)+' '+clock(t).slice(0,5)+'–'+clock(t+binWidth).slice(0,5)+' UTC · '+bins[i]+' USGS'
  $('bin').style.left = 'clamp(72px,'+(100*fraction)+'%,100% - 72px)'
  $('bin').hidden = false
}
scrub.onpointerleave = scrub.onpointercancel = () => { $('bin').hidden=true }
scrub.onkeydown = e => {
  const step = {ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1,PageUp:24,PageDown:-24}[e.key]
  if (!step) return
  e.preventDefault()
  stop()
  scrub.value = +scrub.value + step*hour
  update()
}

async function update() {
  const seq = ++request
  const cutoff = +scrub.value, radius = +$('radius').value
  $('copyLink').disabled = true
  $('radiusText').value = radius + ' km'
  $('current').value = when(cutoff) + ' UTC'
  scrub.setAttribute('aria-valuetext', $('current').value)
  $('end').disabled = cutoff === end
  Array.from($('bars').children).forEach((bar,i) => bar.classList.toggle('past',start+i*binWidth<=cutoff))
  const features = data.us.features.filter(f => f.properties.time <= cutoff)
  let rows
  if (api) {
    try {
      rows = await json('./api/events?radius='+radius+'&cutoff='+cutoff)
      if (!Array.isArray(rows)) throw new Error('Unexpected event response')
    } catch {
      if (seq !== request) return
      api = false
    }
  }
  if (seq !== request) return
  if (!api) {
    const us = {features}
    const eu = {features:data.eu.features.filter(f => Date.parse(f.properties.time) <= cutoff)}
    rows = compare({us,eu}, radius)
  }
  // Both matchers preserve feed order. The GeoJSON id is outside properties.
  all = rows.map((r,i) => ({
    ...r, eventId: features[i]?.id || (r.p.code ? (r.p.net || '')+r.p.code : [r.p.time,...r.xy].join('-'))
  }))
  draw(true)
  $('copyLink').disabled = false
}

function draw(resetList=false) {
  const term = $('query').value.trim().toLowerCase()
  const sort = $('sort').value
  const rows = all.filter(r => r.p.mag >= +$('magnitude').value && (!term ||
    [key(r),place(r.p),...r.options.flatMap(o=>[reportID(o.q),o.q.flynn_region])].join(' ').toLowerCase().includes(term)))
  statusNames.forEach((name,i) => {
    const btn = $('filters').children[i]
    btn.setAttribute('aria-pressed',name===filter)
    btn.lastChild.textContent = i ? rows.filter(r=>r.status===name).length : rows.length
  })
  shown = rows.filter(r=>filter===statusNames[0] || r.status===filter)
  shown.sort((a,b) => sort==='mag' ? b.p.mag-a.p.mag : (sort==='old' ? 1:-1)*(a.p.time-b.p.time))
  let index = shown.findIndex(r=>key(r)===selected)
  if (index < 0 || timer) index = timer && shown.length ? shown.indexOf(shown.reduce((a,b)=>a.p.time>b.p.time ? a:b)) : 0
  if (zoom>1 && shown[index] && selected!==key(shown[index])) center(position(shown[index].xy),zoom)
  selected = shown.length ? key(shown[index]) : null
  $('count').textContent = shown.length+' / '+all.length
  $('counter').textContent = (shown.length ? index+1 : 0)+' / '+shown.length
  $('prev').disabled = $('next').disabled = shown.length<2
  $('prev').onclick = () => select((index+shown.length-1)%shown.length, true)
  $('next').onclick = () => select((index+1)%shown.length, true)
  const buttons = shown.map((r,i) => {
    const {p,xy,status,options} = r
    const match = options.length===1 ? options[0] : null
    const btn = el('button',null,'row')
    btn.setAttribute('aria-pressed',i===index)
    btn.append(el('span',when(p.time),'num'), el('span',fixed(p.mag)), el('span',place(p)),
      el('span',depth(xy[2]),'num'), badge(status),
      el('span',match ? fixed(match.km)+' km':'—','num'), el('span',match ? fixed(match.seconds)+' s':'—','num'))
    btn.onclick = () => {
      select(i,true)
      $(innerWidth<=940 ? 'evidence' : 'world').scrollIntoView({block:'center'})
    }
    return btn
  })
  $('list').replaceChildren(...buttons)
  if (resetList) $('list').scrollTop=0
  if (!shown.length) $('list').append(el('p','No events in this selection.','empty'))
  evidence(shown[index])
  plot()
}

function select(i, focus=false) {
  stop()
  selected = key(shown[i])
  if (zoom>1 && focus) center(position(shown[i].xy),zoom)
  draw()
  const item = $('list').children[i]
  $('list').scrollTop += item.getBoundingClientRect().top-$('list').getBoundingClientRect().top
}

function evidence(row, option) {
  const panel = $('detail')
  panel.replaceChildren()
  $('shareURL').hidden = true
  $('shareStatus').textContent = row ? key(row) : 'Filtered view'
  if (!row) {
    selectedReport = null
    panel.append(el('p','No events here. Change the filters or move forward in time.','empty'))
    return
  }
  const {p,xy:[x,y,z],options,status} = row
  option ??= Math.max(0,options.findIndex(o=>reportID(o.q)===selectedReport))
  const {q,km,seconds} = options[option] || {}
  selectedReport = q ? reportID(q) : null
  const head = el('div',null,'summary')
  const mag = el('div',null,'mag')
  mag.append(el('small','M'),fixed(p.mag))
  head.append(mag,el('h3',place(p)))
  const coords = Math.abs(y).toFixed(2)+'°'+(y<0?'S':'N')+'  '+Math.abs(x).toFixed(2)+'°'+(x<0?'W':'E')
  const note = el('div',null,'explanation')
  note.style.setProperty('--tone',tone(status))
  note.append(badge(status),el('p',statuses[status][1]))
  panel.append(head,el('p',date(p.time)+' · '+coords,'coords'),note)
  if (options.length>1) {
    const chooser = el('select')
    chooser.setAttribute('aria-label','EMSC report')
    options.forEach(({q},i) => chooser.add(new Option((i+1)+' · '+(q.auth || 'Unknown author')+' · '+reportID(q),i)))
    chooser.value = option
    chooser.onchange = () => evidence(row,+chooser.value)
    panel.append(chooser)
  }
  const table = el('table')
  const header = table.insertRow()
  const euURL = 'https://www.seismicportal.eu/fdsnws/event/1/query?format=json&eventid='
  for (const label of ['Report',p.url ? source('USGS',p.url) : 'USGS',q?.unid ? source('EMSC',euURL+encodeURIComponent(q.unid)) : 'EMSC']) {
    const cell = el('th')
    cell.append(label)
    header.append(cell)
  }
  const fields = [
    ['Network / author', String(p.net || '—').toUpperCase(), q?.auth],
    ['Origin · UTC', clock(p.time), q && clock(q.time)],
    ['Magnitude', [fixed(p.mag),p.magType].join(' ').trim(), q && [fixed(q.mag),q.magtype].join(' ').trim()],
    ['Depth', depth(z), depth(q?.depth)]
  ]
  for (const [name,us,eu] of fields) {
    const tr = table.insertRow()
    tr.append(el('th',name),el('td',us),el('td',eu??'—'))
  }
  panel.append(table)
  if (q) {
    const deltas = el('div',null,'deltas')
    for (const [label,value] of [['Distance',fixed(km)+' km'],['Time diff.',fixed(seconds)+' s']]) {
      const cell = el('span',label)
      cell.append(el('b',value))
      deltas.append(cell)
    }
    panel.append(deltas)
  }
}

function center([x,y], factor) {
  zoom = factor
  panX = limit(x*zoom-600,1200*(zoom-1))
  panY = limit(y*zoom-300,600*(zoom-1))
}
function plot() {
  $('plane').setAttribute('transform','translate('+(-panX)+' '+(-panY)+') scale('+zoom+')')
  world.classList.toggle('zoomed',zoom>1)
  $('zoomIn').disabled = zoom===8
  $('zoomOut').disabled = zoom===1
  const points = $('points')
  points.replaceChildren()
  const scale = Math.min(1.8,Math.max(1,900/(world.clientWidth || 900)))
  for (const r of shown) {
    const [u,v] = position(r.xy)
    const x = u*zoom-panX, y = v*zoom-panY
    const active = key(r)===selected
    const color = tone(r.status)
    const radius = Math.max(4,4+(r.p.mag-4.5)*4)*scale
    const group = svg('g',{class:'marker',transform:'translate('+x+' '+y+')'},points)
    group.onclick = () => { if (!dragged) select(shown.indexOf(r)) }
    svg('title',{},group).textContent='M'+fixed(r.p.mag)+' · '+place(r.p)+' · '+r.status
    svg('circle',{r:radius+5,fill:color,opacity:.13},group)
    svg('circle',{class:'core',r:radius,fill:color,stroke:'#0d2229','stroke-width':1.4},group)
    if (active) {
      svg('circle',{r:radius+6,stroke:'white','stroke-width':2,fill:'none'},group)
      const label = svg('g',{'pointer-events':'none',transform:'scale('+scale+')'},group)
      const dx = x<85*scale ? 18 : -76
      const dy = y<65*scale ? 14 : -42
      svg('path',{d:'M0 0L'+(dx>0 ? dx : dx+58)+' '+(dy+12),stroke:'white',opacity:.65},label)
      svg('rect',{x:dx,y:dy,width:58,height:24,rx:4,fill:'#f4f8fa'},label)
      svg('text',{x:dx+29,y:dy+17,'text-anchor':'middle','font-size':15,'font-weight':600,fill:'#102429'},label).textContent='M '+fixed(r.p.mag)
      points.prepend(group)
    }
  }
  const active = points.querySelector('g:has(rect)')
  if (active) points.append(active)
}

let drag, dragged=false
world.onpointerdown = e => {
  dragged=false
  if (zoom>1) drag=[e.clientX,e.clientY,panX,panY]
}
world.onpointermove = e => {
  if (!drag) return
  const dx = drag[0]-e.clientX, dy=drag[1]-e.clientY
  if (!dragged && Math.hypot(dx,dy)<4) return
  dragged=true
  world.setPointerCapture(e.pointerId)
  panX = limit(drag[2]+dx*1200/world.clientWidth,1200*(zoom-1))
  panY = limit(drag[3]+dy*1200/world.clientWidth,600*(zoom-1))
  plot()
}
world.onpointerup = world.onpointercancel = () => { drag=null }
for (const [name,factor] of [['zoomIn',2],['zoomOut',.5],['fit',0]]) {
  $(name).onclick = () => {
    const row = shown.find(r=>key(r)===selected)
    center(zoom===1 && row ? position(row.xy) : [(600+panX)/zoom,(300+panY)/zoom], Math.max(1,zoom*factor))
    plot()
  }
}

function playbackLabel() {
  $('toggle').setAttribute('aria-label',timer?'Pause replay':'Play event replay')
  $('toggle').firstChild.firstChild.setAttribute('href',timer?'#pause':'#play')
}
function stop() {
  clearInterval(timer)
  timer = null
  playbackLabel()
}
$('toggle').onclick = () => {
  if (timer) return stop()
  if (+scrub.value===end) scrub.value=start
  timer = setInterval(() => {
    scrub.value=Math.min(end,+scrub.value+hour)
    if (+scrub.value===end) stop()
    update()
  },250)
  playbackLabel()
  update()
}
$('end').onclick = () => { stop(); scrub.value=end; update() }
scrub.oninput = () => { stop(); update() }
$('radius').oninput = update
$('query').oninput = $('magnitude').onchange = $('sort').onchange = () => draw(true)
$('learn').onclick = () => $('method').showModal()
window.addEventListener('resize',plot)

try {
  const [snapshot,land] = await Promise.all([json('./snapshot.json'),json('./land.json')])
  data = snapshot
  prepare(land)
  const params = new URLSearchParams(location.search)
  restoreLink(params)
  $('desk').hidden = false
  await update()
  checkLink(params)
  $('notice').hidden = true
} catch (error) {
  console.error(error)
  $('notice').textContent='Could not load the snapshot. Check the local server and reload.'
}
