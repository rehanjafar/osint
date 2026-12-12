import {archive,selectPeriod,bounds,DAY,findEvent} from './catalog.mjs'
import {loadLive} from './feeds.mjs'
import {createMap} from './world-map.js'
import {setupGuide} from './guide.js'

const $=s=>document.getElementById(s)
const iso=t=>new Date(t).toISOString().slice(0,10)
const floorDay=t=>Math.floor(t/DAY)*DAY
const today=()=>floorDay(Date.now())
const earliest=Date.UTC(1300,0)
const types={earthquake:'Earthquake',wildfire:'Wildfire',storm:'Storm',volcano:'Volcano',other:'Other'}
const enabled=new Set(Object.keys(types))
const element=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e}
const labels={wildfire:'Fire',storm:'Storm',volcano:'Volc.',other:'Other'}
const label=e=>e.kind==='earthquake'?(e.mag==null?'M ?':'M '+e.mag.toFixed(1)):labels[e.kind]
function dateText(e){
  const stamp=new Date(e.time).toISOString()
  if(e.precision==='year')return stamp.slice(0,4)+' · year only'
  if(e.precision==='month')return stamp.slice(0,7)+' · month only'
  return stamp.slice(0,e.precision==='day'?10:16).replace('T',' ')+' UTC'
}
let day=today(),all=[],shown=[],selected=null,limit=60,playing,follow=true,refreshing=false
let historyRows=[],historyError=false,latest=[],requested=new URLSearchParams(location.search).get('event')
const map=createMap($('map'),id=>choose(id,false))
for(const [key,name] of Object.entries(types)){
  const box=document.createElement('input'),line=document.createElement('label')
  box.type='checkbox';box.checked=true;box.value=key
  box.onchange=()=>{if(box.checked)enabled.add(key);else enabled.delete(key);draw()}
  line.append(box,name);$('kinds').append(line)
}
function inspect(){
  const panel=$('inspector'),e=shown.find(r=>r.id===selected)
  panel.replaceChildren()
  $('map').dataset.selected=e?.id||''
  if(!e){
    const pending=refreshing && day>=today()-30*DAY
    panel.append(element('h2',pending?'Checking recent observations…':'No matching records'),element('p',pending?'You can already explore the historical catalogue.':'Try a broader time window or reset the filters. A blank map does not establish that nothing happened.'))
    return
  }
  const identity=element('div'),big=element('strong',label(e))
  big.className='reading'
  const heading=element('h2',e.place)
  const meta=element('p',[dateText(e),e.depth!=null?e.depth+' km deep':null,e.source].filter(Boolean).join(' · '))
  identity.append(heading,meta)
  const actions=element('div')
  actions.className='actions'
  const link=element('a','Event report →')
  link.id='report';link.href='./report/?id='+encodeURIComponent(e.id)
  const ref=element('a','Source record ↗')
  ref.href=e.url;ref.target='_blank';ref.rel='noopener noreferrer';ref.className='official'
  actions.append(link,ref)
  panel.append(big,identity,actions)
  try{sessionStorage.setItem('seismic.selected',JSON.stringify(e))}catch{}
}
function choose(id,focus){
  selected=id
  const event=shown.find(e=>e.id===id)
  if(!event)return
  const index=shown.indexOf(event)
  if(index>=limit){limit=index+1;list()}
  inspect();map.render(shown,selected)
  if(focus)map.focus(event)
  for(const b of $('results').querySelectorAll('button[data-id]'))b.setAttribute('aria-pressed',String(b.dataset.id===id))
  const chosen=$('results').querySelector('[aria-pressed=true]')
  if(matchMedia('(max-width:940px)').matches)$('inspector').scrollIntoView({block:'nearest'})
  else if(chosen&&!focus)chosen.scrollIntoView({block:'nearest'})
}
function list(){
  const frag=document.createDocumentFragment()
  for(const e of shown.slice(0,limit)){
    const row=document.createElement('button'),name=element('span',e.place)
    name.append(element('small',dateText(e).replace(' UTC','')+'  ·  '+e.source))
    row.dataset.id=e.id;row.setAttribute('aria-pressed',String(e.id===selected))
    const value=element('b',e.kind==='earthquake'?(e.mag==null?'—':e.mag.toFixed(1)):label(e))
    if(e.mag>=5)value.className='large'
    const depth=element('span',e.depth==null?'—':e.depth.toFixed(1)+' km');depth.className='depth';row.append(value,name,depth);row.onclick=()=>choose(e.id,true);frag.append(row)
  }
  if(shown.length>limit){
    const more=element('button','Show more')
    more.onclick=()=>{limit+=60;list()};frag.append(more)
  }
  $('results').replaceChildren(frag)
}
const serial=(t,u)=>{
  const d=new Date(t),y=d.getUTCFullYear()
  return u==='day'?Math.floor(t/DAY):u==='month'?y*12+d.getUTCMonth():u==='year'?y:Math.floor(y/100)
}
function instant(i,u){
  return u==='day'?i*DAY:u==='month'?Date.UTC(Math.floor(i/12),i%12):Date.UTC(u==='year'?i:i*100,0)
}
function period(t,u){
  return u==='day'?iso(t):u==='month'?iso(t).slice(0,7):u==='year'?iso(t).slice(0,4):Math.floor(new Date(t).getUTCFullYear()/100)*100+'s'
}
function track(events){
  const u=$('scale').value,i=serial(day,u),min=serial(earliest,u),max=serial(today(),u)
  const range=$('timeline')
  const n=Math.min(max-min+1,{day:120,month:120,year:120,century:20}[u])
  // Hold the visible window steady while scrubbing.
  let a=Number(range.min)
  if(range.dataset.unit!==u||i<a||i>=a+n||!range.dataset.unit||a+n-1>max){
    a=Math.max(min,Math.min(max-n+1,i-Math.floor(n/2)))
  }
  range.dataset.unit=u;range.min=a;range.max=a+n-1;range.value=i
  $('first').textContent=period(instant(a,u),u)
  $('last').textContent=period(instant(a+n-1,u),u)
  $('period').textContent=period(day,u)+' · UTC'
  range.setAttribute('aria-valuetext',period(day,u))
  const bins=Array(n).fill(0)
  for(const e of events){
    if(e.precision==='year'&&['month','day'].includes(u)||e.precision==='month'&&u==='day')continue
    const b=serial(e.time,u)-a
    if(b>=0&&b<n)bins[b]++
  }
  range.onpointermove=ev=>{
    const box=range.getBoundingClientRect()
    const x=Math.min(box.width,Math.max(0,ev.clientX-box.left))
    const k=Math.round(x/box.width*(n-1))
    const tip=$('binLabel')
    tip.hidden=false
    tip.textContent=period(instant(a+k,u),u)+' · '+bins[k].toLocaleString()+' observation'+(bins[k]===1?'':'s')
    const margin=tip.offsetWidth/2
    tip.style.left=Math.max(margin,Math.min(x,box.width-margin))+'px'
  }
  range.onpointerleave=range.onpointercancel=()=>{$('binLabel').hidden=true}
  const canvas=$('activity'),w=canvas.width=canvas.clientWidth*2,h=canvas.height=108,c=canvas.getContext('2d')
  const peak=Math.max(1,...bins)
  bins.forEach((v,k)=>{
    const size=v?Math.sqrt(v/peak)*94:2
    c.fillStyle=k===i-a?'#b43c23':v?'#426879':'#cbd5d5'
    c.fillRect(k*w/n,h-size,Math.max(1,w/n-3),size)
  })
  $('histLabel').textContent='Observations · peak '+peak.toLocaleString()
  $('prev').disabled=i<=min;$('next').disabled=i>=max
}
function draw(){
  const term=$('query').value.trim().toLowerCase(),min=$('minmag').value
  const eligible=all.filter(e=>enabled.has(e.kind)&&(!min||e.kind!=='earthquake'||e.mag>=Number(min))&&(!term||(e.place+' '+e.id+' '+e.kind).toLowerCase().includes(term)))
  const u=$('scale').value
  shown=selectPeriod(eligible,day,u).sort((a,b)=>($('sort').value==='big'?((b.mag??-99)-(a.mag??-99)):0)||b.time-a.time)
  if(!shown.some(e=>e.id===selected))selected=shown[0]?.id
  $('date').max=iso(today());$('date').value=iso(day)
  $('count').textContent=shown.length.toLocaleString();$('noun').textContent=shown.length===1?'event':'events'
  $('title').textContent=u==='day'?new Date(day).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}):period(day,u)
  $('coverage').textContent=(historyError?'Historical catalogue unavailable. ':'')+(day<today()-30*DAY?'NOAA records significant earthquakes only. Earlier centuries are sparsely documented. ':'Recent feeds cover roughly one month. ')+(u==='day'?'Only observations overlapping this UTC day are shown.':'Each event is shown once at its last recorded position in the window.')+' Map labels use modern geography.'
  limit=60;list();$('results').scrollTop=0;inspect();map.render(shown,selected);track(eligible)
}
function stop(){clearInterval(playing);playing=null;$('play').textContent='▶';$('play').setAttribute('aria-label','Play timeline')}
function change(t,u,automatic=false){
  if(!Number.isFinite(t)){$('date').value=iso(day);return}
  if(!automatic){stop();map.reset()}
  follow=false;day=Math.max(earliest,Math.min(today(),floorDay(t)))
  $('scale').value=u;selected=null;draw()
}
function step(delta,automatic=false){
  const u=$('scale').value,i=serial(day,u)+delta
  if(i>serial(today(),u)){stop();return}
  change(instant(i,u),u,automatic)
}
$('date').onchange=e=>change(e.target.valueAsNumber,'day')
$('scale').onchange=e=>change(day,e.target.value)
$('timeline').oninput=e=>change(instant(+e.target.value,$('scale').value),$('scale').value)
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1)
$('play').onclick=()=>{
  if(playing)return stop()
  if($('next').disabled)change(instant(+$('timeline').min,$('scale').value),$('scale').value)
  $('play').textContent='Ⅱ';$('play').setAttribute('aria-label','Pause timeline')
  playing=setInterval(()=>step(1,true),800)
}
for(const b of document.querySelectorAll('.eras button'))b.onclick=()=>{
  const {year,date}=b.dataset
  change(year?Date.UTC(+year,0):date?Date.parse(date):today(),year?'century':'day')
}
$('query').oninput=$('sort').onchange=$('minmag').onchange=draw
$('clear').onclick=()=>{
  $('query').value='';$('minmag').value=''
  for(const box of $('kinds').querySelectorAll('input')){box.checked=true;enabled.add(box.value)}
  draw()
}
document.addEventListener('click',e=>{if(!e.target.closest('#tour-practice')&&!$('layers').contains(e.target))$('layers').open=false})
document.addEventListener('keydown',e=>{if(e.key==='Escape')$('layers').open=false})
async function refresh(initial=false){
  if(refreshing)return
  refreshing=true
  $('live').disabled=true
  $('status').dataset.mode='loading';$('status').textContent='Updating feeds…'
  const [live,hist]=await Promise.all([loadLive(),archive().catch(()=>null)])
  historyError=!hist;historyRows=hist||historyRows
  latest=live.events
  const mode=live.errors.length===2?'offline':live.errors.length?'partial':'live'
  // Prefer the instrumental catalogue where its rolling period overlaps the archive.
  const recent=latest.filter(e=>e.source==='USGS')
  const cutoff=recent.length?Math.min(...recent.map(e=>e.time)):Infinity
  all=[...latest,...historyRows.filter(e=>e.time<cutoff)]
  if(follow){
    if(initial&&mode==='offline'&&live.updated){day=Math.min(today(),floorDay(live.updated));follow=false}
    else day=today()
  }
  let target
  if(initial&&requested){
    target=all.find(e=>e.id===requested)||await findEvent(requested)
    if(target){
      if(!all.some(e=>e.id===target.id))all.push(target)
      follow=false;day=floorDay(target.time);selected=target.id
      $('scale').value=['year','month'].includes(target.precision)?target.precision:'day'
    }
  }
  $('updated').textContent=live.updated?(mode==='live'?'Checked ':'As of ')+new Date(live.updated).toISOString().slice(0,16).replace('T',' ')+' UTC':'No feed available'
  $('status').textContent=mode==='live'?'USGS and NASA connected':mode==='partial'?live.errors[0].replace('unavailable, using ','· '):'Saved observations'
  $('status').title=live.errors.join('. ')||'Refreshes every five minutes'
  $('status').dataset.mode=mode
  refreshing=false;$('live').disabled=false
  draw()
  if(target)map.focus(target)
  if(initial && requested && !target)$('coverage').textContent='This record is unavailable in the current feeds. Showing the selected period.'
}
$('live').onclick=()=>{stop();map.reset();follow=true;$('scale').value='day';$('clear').click();refresh()}
setInterval(()=>{if(!document.hidden)refresh()},300000)
$('timeline').addEventListener('keydown',e=>{
  const r=e.currentTarget
  if(e.key==='ArrowRight'&&r.value===r.max){e.preventDefault();step(1)}
  if(e.key==='ArrowLeft'&&r.value===r.min){e.preventDefault();step(-1)}
})
// Keep navigation and the time controls available while remote feeds connect.
refreshing=true
draw()
refreshing=false
setupGuide()
archive().then(rows=>{
  if(refreshing && !all.length){
    historyRows=rows
    all=rows
    draw()
  }
}).catch(()=>{})
refresh(true)
