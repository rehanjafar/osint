import {loadLive} from './feeds.mjs'
export const DAY=86400000
const units={day:0,month:1,year:2,century:3}
export function bounds(ms,unit){
  const d=new Date(ms),y=d.getUTCFullYear(),m=d.getUTCMonth()
  if(unit==='century'){const a=Math.floor(y/100)*100;return [Date.UTC(a,0),Date.UTC(a+100,0)]}
  if(unit==='year')return [Date.UTC(y,0),Date.UTC(y+1,0)]
  if(unit==='month')return [Date.UTC(y,m),Date.UTC(y,m+1)]
  const start=Math.floor(ms/DAY)*DAY
  return [start,start+DAY]
}
export function selectPeriod(events,ms,unit){
  const [from,to]=bounds(ms,unit)
  const unique=new Map()
  for(const e of events){
    if((units[e.precision]??0)>units[unit] || e.time>=to || e.end<=from)continue
    const id=e.eventId||e.id
    if(!unique.has(id)||unique.get(id).time<e.time)unique.set(id,e)
  }
  return [...unique.values()]
}
let historical
export function archive(){
  return historical??=fetch(new URL('./historical.gz',import.meta.url)).then(async r=>{
    if(!r.ok)throw Error('History unavailable')
    const bytes=new Uint8Array(await r.arrayBuffer())
    const body=new Blob([bytes]).stream()
    const data=await new Response(bytes[0]===31 && bytes[1]===139?body.pipeThrough(new DecompressionStream('gzip')):body).json()
    return data.map(e=>({...e,kind:'earthquake'}))
  }).catch(err=>{historical=null;throw err})
}
export async function findEvent(id){
  if(!id)return null
  if(id.startsWith('ncei-'))return (await archive()).find(e=>e.id===id)||null
  try{const recent=JSON.parse(sessionStorage.getItem('seismic.selected'));if(recent?.id===id)return recent}catch{}
  const found=(await loadLive()).events.find(e=>e.id===id)
  if(found)return found
  if(/^[a-z]{2}[A-Za-z0-9]+$/.test(id)){
    try{
      const res=await fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/detail/'+id+'.geojson',{signal:AbortSignal.timeout(6000)})
      if(res.ok){
        const {snapshotEvents}=await import('./feeds.mjs')
        return snapshotEvents({captured:new Date().toISOString(),us:{features:[await res.json()]}})[0]||null
      }
    }catch{}
  }
  return null
}
