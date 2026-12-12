import assert from 'node:assert/strict'
import {compare,distance} from './match.mjs'
import data from './snapshot.json' with {type:'json'}
assert(distance([179.9,0],[-179.9,0])<23)
assert.equal(distance([180,12],[-180,12]),0)
assert.equal(distance([25,90],[-120,90]),0)
assert.equal(distance([75,-90],[0,-90]),0)
const report=(time,coordinates)=>({properties:{time},geometry:{coordinates}})
const invalid=compare({
 us:{features:[report(0,[0,90]),report(0,[0,90.01]),report(0,[-181,90])]},
 eu:{features:[[0,90.01],[181,90],[null,90]].map(xy=>report('1970-01-01T00:00:00Z',xy))}
})
assert.deepEqual(invalid.map(r=>r.status),['Unpaired'])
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
