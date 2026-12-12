import assert from 'node:assert/strict'
import {compare,distance} from './match.mjs'
import data from './snapshot.json' with {type:'json'}
assert(distance([179.9,0],[-179.9,0])<23)
const a=compare(data)
assert(a.length>0)
assert(compare(data,5).every((r,i)=>r.options.length<=a[i].options.length))
const f=data.us.features[0]
const e={geometry:f.geometry,properties:{time:new Date(f.properties.time).toISOString(),auth:'NEIC'}}
const fixture={us:{features:[f,f]},eu:{features:[e]}}
assert(compare(fixture).every(r=>r.status==='Ambiguous'))
e.properties.time=new Date(f.properties.time+61000).toISOString()
assert(compare(fixture).every(r=>r.status==='Unpaired'))
console.log(Object.fromEntries(Object.entries(Object.groupBy(a,r=>r.status)).map(([k,v])=>[k,v.length])))
