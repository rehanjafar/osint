import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {compare} from './match.mjs'
import data from './snapshot.json' with {type:'json'}

const proc = spawn('./target/debug/seismicworld',['serve','0'],{stdio:['ignore','pipe','inherit']})
const timer = setTimeout(()=>proc.kill(),30000)
try {
  const [line] = await once(proc.stdout,'data')
  const url = line.toString().trim().split(' ').at(-1)
  for (const path of ['/','/style.css','/app.js','/land.json','/match.mjs','/snapshot.json','/api/revisions','/revisions/','/report/','/sources/','/comparison/','/historical.gz']) {
    const res=await fetch(url+path)
    assert.equal(res.status,200,path)
    assert((await res.text()).length)
  }
  for (const path of ['/api/events?radius=NaN','/api/events?cutoff=-1','/.git/config','/src/main.rs']) {
    assert.equal((await fetch(url+path)).ok,false,path)
  }
  for(const radius of [5,80,150]){
    for(const cutoff of [0,data.us.features[Math.floor(data.us.features.length/2)].properties.time,Number.MAX_SAFE_INTEGER]){
      const expected=compare({
        us:{features:data.us.features.filter(f=>f.properties.time<=cutoff)},
        eu:{features:data.eu.features.filter(f=>Date.parse(f.properties.time)<=cutoff)}
      },radius)
      const actual=await (await fetch(url+'/api/events?radius='+radius+'&cutoff='+cutoff)).json()
      const summary=rows=>rows.map(r=>[r.p.code,r.status,r.options.map(o=>[o.q.unid,o.km.toFixed(4),o.seconds.toFixed(3)])])
      assert.deepEqual(summary(actual),summary(expected))
    }
  }
  console.log('HTTP and catalogue parity checks passed')
} finally {
  clearTimeout(timer)
  proc.kill()
}
