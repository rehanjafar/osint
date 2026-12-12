function validPosition(feature){
 const xy=feature?.geometry?.coordinates
 return Array.isArray(xy) && Number.isFinite(xy[0]) && Math.abs(xy[0])<=180 &&
   Number.isFinite(xy[1]) && Math.abs(xy[1])<=90
}
export function distance([x,y],[u,v]){
 if(y===v && (Math.abs(y)===90 || (Math.abs(x)===180 && Math.abs(u)===180))) return 0
 const r=Math.PI/180
 const h=Math.sin((y-v)*r/2)**2+Math.cos(y*r)*Math.cos(v*r)*Math.sin((x-u)*r/2)**2
 return 12742*Math.asin(Math.sqrt(Math.min(1,h)))
}
export function compare({us,eu},radius=80){
 const used=new Map()
 const reports=eu.features.filter(validPosition)
 const rows=us.features.filter(validPosition).map(f=>{
   const p=f.properties, xy=f.geometry.coordinates
   const options=[]
   for(const e of reports){
     const q=e.properties, seconds=Math.abs(Date.parse(q.time)-p.time)/1000
     if(!(seconds<=60)) continue
     const km=distance(xy,e.geometry.coordinates)
     if(km<=radius){
       options.push({q,km,seconds})
       used.set(q,(used.get(q)||0)+1)
     }
   }
   return {p,xy,options}
 })
 return rows.map(row=>{
   const {options:o,p}=row
   const status=!o.length?'Unpaired':o.length>1||used.get(o[0].q)>1?'Ambiguous':
    p.net==='us'&&/^(NEIC|USGS|US)$/i.test(o[0].q.auth)?'Shared origin likely':'Candidate'
   return {...row,status}
 })
}
