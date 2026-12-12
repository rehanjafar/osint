// Bundle each page with its data so file URLs work without a server.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read = name => readFileSync('legacy-dist/'+name,'utf8')
mkdirSync('portable',{recursive:true})
for (const name of ['signals.json','revisions.json']) copyFileSync('legacy-dist/'+name,'portable/'+name)
for (const [page,names] of Object.entries({
  index:['snapshot','land'], signals:['signals','land'], revisions:['revisions']
})) {
  const files = Object.fromEntries(names.map(name=>[name+'.json',JSON.parse(read(name+'.json'))]))
  const payload = JSON.stringify(files).replaceAll('<','\\u003c')
  const loader = `const offlineFiles=${payload};
    async function fetch(path){
      const file=new URL(path,location.href).pathname.split('/').pop();
      if(!Object.hasOwn(offlineFiles,file)) throw Error('Unknown offline data: '+file);
      return Response.json(offlineFiles[file]);
    }\n`
  let html=read((page==='index'?'comparison':page)+'.html').replaceAll('href="./"','href="./index.html"')
  if(page==='index'){
    const matcher=read('match.mjs').replaceAll('export function','function')
    const app=read('app.js').replace(/^import .*match\.mjs.*$/m,'')
    html=html.replace('<link rel="stylesheet" href="./style.css">',()=>'<style>'+read('style.css')+'</style>')
      .replace('<script type="module" src="./app.js"></script>',()=>'<script type="module">'+matcher+'\n'+app+'</script>')
      .replace('<script defer src="./tour.js"></script>',()=>'<script type="module">'+read('tour.js')+'</script>')
  }
  assert(!/<script[^>]* src=/.test(html),page+' external script')
  assert(html.includes('fetch('),page+' missing data loader')
  html=html.replace(/<script(?: type="module")?>/,tag=>tag+loader)
  assert(html.includes('const offlineFiles='),page+' injection failed')
  writeFileSync('portable/'+page+'.html',html)
}
