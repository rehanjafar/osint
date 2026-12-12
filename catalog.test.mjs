import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DAY,selectPeriod,bounds} from './catalog.mjs'
const when=Date.UTC(2026,11,6)
const sample={id:'a',time:when,end:when+DAY,precision:'day'}
test('finished observations disappear at the day boundary',()=>{
  assert.equal(selectPeriod([sample],when,'day').length,1)
  for(const n of [-1,1,6])assert.deepEqual(selectPeriod([sample],when+n*DAY,'day'),[])
})
test('uncertain dates cannot leak into a precise window',()=>{
  const coarse={...sample,time:Date.UTC(1300,0),end:Date.UTC(1301,0),precision:'year'}
  assert.deepEqual(selectPeriod([coarse],coarse.time,'day'),[])
  assert.equal(selectPeriod([coarse],coarse.time,'century').length,1)
  assert.equal(bounds(Date.UTC(1399,11),'century')[1],Date.UTC(1400,0))
})
test('moving hazards yield only their last applicable observation',()=>{
  const a={...sample,eventId:'storm'},b={...a,id:'b',time:when+DAY,end:when+2*DAY}
  assert.deepEqual(selectPeriod([b,a],when,'day'),[a])
  assert.deepEqual(selectPeriod([a,b],when,'month'),[b])
})
