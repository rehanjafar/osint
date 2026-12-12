import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {gunzipSync} from 'node:zlib'
const files = [
  'index.html','atlas.css','atlas.js','catalog.mjs','feeds.mjs','guide.js','guide.css',
  'world-map.js','world-map.css','coast.gz','historical.gz','land.json','snapshot.json','signals.json',
  'report/index.html','report/report.css','report/report.js','sources/index.html',
  'app.js','tour.js','style.css','match.mjs','revisions.json'
]
function emit(path,bytes){
  mkdirSync(dirname('dist/'+path),{recursive:true})
  writeFileSync('dist/'+path,bytes)
}
const history=JSON.parse(gunzipSync(readFileSync('historical.gz')))
if(history.length<6000||!history.some(e=>e.id==='ncei-1339'))throw Error('Incomplete historical catalogue')
for(const name of files)emit(name,readFileSync(name))
emit('app.js',readFileSync('app.js','utf8').replace('await fetch(url)', 'await fetch(new URL(url,import.meta.url))'))
for(const page of ['comparison','signals','revisions']){
  let html=readFileSync(page+'.html','utf8')
  html=html.replaceAll('href="./','href="../').replaceAll('src="./','src="../')
    .replaceAll("fetch('./","fetch('../")
    .replaceAll('href="../signals.html"','href="../signals/"')
    .replaceAll('href="../revisions.html"','href="../revisions/"')
  if(page==='comparison'){
    html=html.replace('href="#overview" aria-label','href="../" aria-label')
      .replace('href="#overview" aria-current="page">Overview','href="../" aria-current="page">Atlas')
      .replace('href="#events"','href="../comparison/#events"')
  }
  emit(page+'/index.html',html)
}
console.log('SeismicWorld exported with',history.length,'historical records')
