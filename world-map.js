// Natural Earth land, with present-day reference labels and no political borders.
const RAD = Math.PI/180
const TAU = Math.PI*2
const clamp = (n,lo,hi) => Math.min(hi,Math.max(lo,n))
const wrap = lon => ((lon+180)%360+360)%360-180
const elevation = ['#63e5c1','#ffbf72','#bd9aff','#b4c6d5']
const symbols = {
  wildfire:['Wildfire','#ff826c','diamond',4],
  storm:['Storm','#83bcff','hex',6],
  volcano:['Volcano','#ffb959','triangle',3],
  other:['Other','#e0e8ef','square',4]
}
const labelSets = [
  ['region',1,2.3,'ASIA|91|48,AFRICA|19|9,EUROPE|21|54,AUSTRALIA|134|-25,NORTH AMERICA|-105|52,SOUTH AMERICA|-59|-14,ANTARCTICA|120|-81'],
  ['sea',1,5,'NORTH PACIFIC|-166|30,SOUTH PACIFIC|-134|-28,INDIAN OCEAN|75|-25,NORTH ATLANTIC|-40|32,SOUTH ATLANTIC|-12|-29,ARCTIC OCEAN|52|81,SOUTHERN OCEAN|16|-60'],
  ['country',1.7,8,'Canada|-107|59,United States|-100|40,Mexico|-103|24,Brazil|-52|-10,Argentina|-66|-42,Chile|-71|-25,Peru|-75|-10,Colombia|-73|4,Venezuela|-66|7,Greenland|-40|73,Iceland|-18|65,France|2|47,Spain|-4|40,Italy|12|43,Germany|10|51,Poland|19|52,Ukraine|32|49,Finland|26|65,Sweden|16|63,Russia|97|62,China|104|36,Mongolia|103|46,Kazakhstan|68|48,India|78|22,Iran|54|32,Pakistan|69|30,Japan|139|37,Indonesia|116|-5,Philippines|122|13,New Zealand|171|-43,Papua New Guinea|145|-6,Australia|134|-26,Egypt|29|26,Algeria|2|27,Ethiopia|39|9,Kenya|38|0,South Africa|25|-30,Nigeria|9|9,Angola|18|-12,DR Congo|23|-3,Saudi Arabia|44|24,Türkiye|35|39'],
  ['city',2.5,40,'Tokyo|139.69|35.68,Los Angeles|-118.24|34.05,Anchorage|-149.9|61.22,Vancouver|-123.12|49.28,Mexico City|-99.13|19.43,Lima|-77.04|-12.05,Santiago|-70.67|-33.45,São Paulo|-46.63|-23.55,New York|-74.01|40.71,Honolulu|-157.86|21.31,Suva|178.44|-18.14,Auckland|174.76|-36.85,Sydney|151.21|-33.87,Perth|115.86|-31.95,Manila|120.98|14.6,Jakarta|106.85|-6.21,Singapore|103.82|1.35,Beijing|116.41|39.9,Delhi|77.21|28.61,Tehran|51.39|35.69,Dubai|55.27|25.2,London|-0.13|51.51,Paris|2.35|48.86,Rome|12.5|41.9,Reykjavík|-21.94|64.15,Istanbul|28.98|41.01,Cairo|31.24|30.04,Nairobi|36.82|-1.29,Cape Town|18.42|-33.92,Lagos|3.38|6.52,Moscow|37.62|55.75'],
  ['city',5,40,'San Francisco|-122.42|37.77,Seattle|-122.33|47.61,San Diego|-117.16|32.72,Denver|-104.99|39.74,Chicago|-87.63|41.88,Miami|-80.19|25.76,Ottawa|-75.7|45.42,Guatemala City|-90.51|14.63,San José|-84.09|9.93,Panama City|-79.52|8.98,Quito|-78.47|-0.18,Bogotá|-74.07|4.71,La Paz|-68.12|-16.49,Buenos Aires|-58.38|-34.6,Wellington|174.78|-41.29,Christchurch|172.63|-43.53,Port Vila|168.32|-17.73,Nukuʻalofa|-175.2|-21.14,Honiara|159.95|-9.43,Port Moresby|147.18|-9.44,Darwin|130.84|-12.46,Melbourne|144.96|-37.81,Brisbane|153.03|-27.47,Denpasar|115.22|-8.65,Davao|125.61|7.07,Taipei|121.57|25.03,Seoul|126.98|37.57,Osaka|135.5|34.69,Sapporo|141.35|43.06,Shanghai|121.47|31.23,Hong Kong|114.17|22.32,Kathmandu|85.32|27.72,Mumbai|72.88|19.08,Dhaka|90.41|23.81,Bangkok|100.5|13.76,Hanoi|105.85|21.03,Islamabad|73.05|33.68,Tashkent|69.24|41.3,Athens|23.73|37.98,Ankara|32.86|39.93,Madrid|-3.7|40.42,Lisbon|-9.14|38.72,Berlin|13.4|52.52,Stockholm|18.07|59.33,Kyiv|30.52|50.45,Marrakesh|-7.99|31.63,Addis Ababa|38.76|8.98,Dakar|-17.45|14.69,Johannesburg|28.05|-26.2']
].map(([kind,min,max,raw])=>({kind,min,max,labels:raw.split(',').map(s=>{
  const [name,x,y]=s.split('|')
  return {name,lon:+x,lat:+y}
})}))

function element(tag,cls,text) {
  const node=document.createElement(tag)
  if(cls) node.className=cls
  if(text!=null) node.textContent=text
  return node
}
function vector(lon,lat) {
  const c=Math.cos(lat*RAD)
  return [Math.cos(lon*RAD)*c,Math.sin(lon*RAD)*c,Math.sin(lat*RAD)]
}
function viewBasis(lon,lat) {
  const s=Math.sin(lon*RAD), c=Math.cos(lon*RAD)
  const u=Math.sin(lat*RAD), v=Math.cos(lat*RAD)
  return ([x,y,z])=>{
    const m=x*c+y*s
    return [y*c-x*s,m*u-z*v,m*v+z*u]
  }
}

// Clip each spherical ring to the front hemisphere. Joining every exit with
// the next entry around the limb preserves bays, holes and split continents.
function globeRing(path,ring,rotate,cx,cy,r) {
  const pts=ring.vertices.map(rotate)
  const rear=pts.findIndex(p=>p[2]<0)
  const point=p=>[cx+p[0]*r,cy+p[1]*r]
  if(rear===-1){
    path.moveTo(...point(pts[0]))
    for(const p of pts) path.lineTo(...point(p))
    path.closePath()
    return
  }
  const pieces=[]
  let prev=pts[rear], run
  for(let i=1;i<=pts.length;i++){
    const p=pts[(rear+i)%pts.length]
    if((prev[2]<0)!==(p[2]<0)){
      const t=prev[2]/(prev[2]-p[2])
      const angle=Math.atan2(prev[1]+t*(p[1]-prev[1]),prev[0]+t*(p[0]-prev[0]))
      if(p[2]>=0){
        run={start:angle,vertices:[]}
        pieces.push(run)
      }else run.end=angle
    }
    if(p[2]>=0) run.vertices.push(p)
    prev=p
  }
  const dir=ring.hole?-1:1
  for(const first of pieces){
    if(first.used) continue
    let part=first
    path.moveTo(cx+r*Math.cos(first.start),cy+r*Math.sin(first.start))
    do {
      part.used=true
      for(const p of part.vertices) path.lineTo(...point(p))
      let distance=Infinity, next
      for(const other of pieces){
        if(other.used && other!==first) continue
        const gap=((other.start-part.end)*dir+TAU)%TAU
        if(gap<distance){distance=gap;next=other}
      }
      path.arc(cx,cy,r,part.end,next.start,ring.hole)
      part=next
    } while(part!==first)
    path.closePath()
  }
}
function landShapes(land){
  const flat=new Path2D(), rings=[]
  for(const f of land.features){
    const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates
    for(const polygon of polygons) polygon.forEach((coords,i)=>{
      flat.moveTo(coords[0][0],-coords[0][1])
      for(const [x,y] of coords) flat.lineTo(x,-y)
      flat.closePath()
      rings.push({hole:i>0,vertices:coords.slice(0,-1).map(([x,y])=>vector(x,y))})
    })
  }
  return {flat,rings}
}

function sizeOf(event){
  return Number.isFinite(event.mag)?clamp(3.4+(event.mag-4)*2,3,12):4.6
}
function colorOf(event){
  if(event.kind!=='earthquake') return (symbols[event.kind]||symbols.other)[1]
  const d=event.depth
  return elevation[!Number.isFinite(d)?3:d<70?0:d<300?1:2]
}
function shortName(event){
  if(event.kind==='earthquake') return Number.isFinite(event.mag)?'M '+event.mag.toFixed(1):'Earthquake'
  return (symbols[event.kind]||symbols.other)[0]
}
function describe(event){
  const stamp=new Date(event.time)
  const precision={year:4,month:7,day:10,minute:16,second:19}[event.precision]??16
  const date=Number.isNaN(+stamp)?'':stamp.toISOString().slice(0,precision).replace('T',' ')+(precision>10?' UTC':'')
  const depth=event.kind==='earthquake' && Number.isFinite(event.depth)?event.depth.toFixed(1)+' km deep':''
  return [shortName(event)+(event.place?' · '+event.place:''),[date,depth].filter(Boolean).join(' · ')].filter(Boolean).join('\n')
}

// Screen-space buckets are bounded by viewport area, even for dense feeds.
function groupEvents(entries,selected,project,width,height,cell){
  const grid=new Map(), groups=[]
  let active
  for(const item of entries){
    const p=project(item)
    if(!p || p[0]<-15 || p[1]<-15 || p[0]>width+15 || p[1]>height+15) continue
    const [x,y]=p, event=item.event
    if(event.id===selected){
      active={x,y,event,count:1,active:true}
      continue
    }
    const col=Math.floor(x/cell),row=Math.floor(y/cell)
    let group
    for(let i=col-1;i<=col+1&&!group;i++) for(let j=row-1;j<=row+1&&!group;j++){
      const g=grid.get(i+8192*j)
      if(g && (x-g.x)**2+(y-g.y)**2<cell*cell) group=g
    }
    if(!group){
      group={x,y,count:1,event,sumX:x,sumY:y}
      grid.set(col+8192*row,group)
      groups.push(group)
    }else{
      group.items??=[group.event]
      group.items.push(event)
      group.count++
      group.sumX+=x; group.sumY+=y
    }
  }
  for(const g of groups){
    g.x=g.sumX/g.count;g.y=g.sumY/g.count
  }
  if(active) groups.push(active)
  return groups
}

export function createMap(container,onSelect){
  container.classList.add('wm-map')
  container.innerHTML=`
    <canvas class="wm-canvas" tabindex="0" aria-label="Interactive world map. Arrow keys pan or rotate. Plus and minus zoom. Home resets. Enter opens the event nearest the centre."></canvas>
    <div class="wm-mode" role="group" aria-label="Map projection">
      <button id="mapFlat" type="button" aria-pressed="true"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5l5-2 6 2 5-2v12l-5 2-6-2-5 2zM7 3v12M13 5v12"/></svg>Map</button>
      <button id="mapGlobe" type="button" aria-pressed="false"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/><ellipse cx="10" cy="10" rx="3.7" ry="8"/><path d="M2 10h16"/></svg>Globe</button>
    </div>
    <div class="wm-controls">
      <button id="mapZoomIn" type="button" aria-label="Zoom in" title="Zoom in (+)">+</button>
      <button id="mapZoomOut" type="button" aria-label="Zoom out" title="Zoom out (−)">−</button>
      <button id="mapReset" type="button" aria-label="Reset map" title="Reset map (Home)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/><circle cx="10" cy="10" r="2"/></svg></button>
    </div>
    <div class="wm-legend" aria-label="Map legend"></div>
    <div class="wm-credit"><span></span><a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer" title="Land by Natural Earth. Present-day geographic labels.">Natural Earth</a></div>
    <div class="wm-tip" hidden></div>
    <div class="wm-stack" hidden></div>
    <div class="wm-announce" role="status"></div>`
  const $=s=>container.querySelector(s)
  const canvas=$('.wm-canvas'),ctx=canvas.getContext('2d',{alpha:false})
  const legend=$('.wm-legend'),tip=$('.wm-tip'),stack=$('.wm-stack'),credit=$('.wm-credit')
  let globe=false,lon=150,lat=0,zoom=1,width=0,height=0,cx,cy,radius,sx,sy,rotate
  let shapes,entries=[],selected,groups=[],frame=0,legendKey='',dpr=1,historical=false
  const maxZoom=24
  const dots=Array.from({length:175},(_,i)=>[Math.sin(i*33.2)*.5+.5,Math.sin(i*i*8.3)*.5+.5])
  const project=({lon:x,lat:y,vec})=>{
    if(!globe) return [cx+wrap(x-lon)*sx,cy-(y-lat)*sy]
    const p=rotate(vec || vector(x,y))
    return p[2]<0?null:[cx+p[0]*radius,cy+p[1]*radius]
  }
  function inverse(x,y){
    if(!globe) return [wrap(lon+(x-cx)/sx),clamp(lat+(cy-y)/sy,-90,90)]
    const a=(x-cx)/radius,b=(cy-y)/radius
    if(a*a+b*b>1) return null
    const z=Math.sqrt(Math.max(0,1-a*a-b*b)),s=Math.sin(lat*RAD),c=Math.cos(lat*RAD)
    return [wrap(lon+Math.atan2(a,z*c-b*s)/RAD),Math.asin(clamp(b*c+z*s,-1,1))/RAD]
  }
  function geometry(){
    cx=width/2;cy=height/2
    radius=Math.min(cx,cy)*.93*zoom
    sx=width*zoom/360
    sy=clamp(height,width*.33,width*.72)*zoom/180
    lon=wrap(lon)
    const bounds=globe?89.99:Math.max(0,90-height/(2*sy))
    lat=clamp(lat,-bounds,bounds)
    rotate=viewBasis(lon,lat)
  }
  function drawLegend(){
    const kinds=new Set(entries.map(x=>x.event.kind))
    const unknown=entries.some(x=>x.event.kind==='earthquake'&&!Number.isFinite(x.event.depth))
    const key=[...kinds].sort().join('/')+unknown
    if(key===legendKey) return
    legendKey=key
    legend.replaceChildren()
    function symbol(name,color,shape=''){
      const span=element('span'),icon=element('i','wm-dot '+shape)
      icon.style.setProperty('--wm-color',color)
      span.append(icon,name);legend.append(span)
    }
    if(kinds.has('earthquake')||!kinds.size){
      const mags=element('span','wm-mags')
      mags.innerHTML='<i></i><i></i><i></i> Quake magnitude'
      legend.append(mags)
      for(const [i,name] of ['<70 km','70–<300 km','≥300 km'].entries()) symbol(name,elevation[i])
      if(unknown) symbol('Depth unknown',elevation[3])
    }
    for(const [k,value] of Object.entries(symbols)) if(kinds.has(k)) symbol(...value)
    legend.append(element('span','wm-depth','Numbers = cluster size'))
  }

  function disc(x,y,r,fill,stroke,line=1){
    ctx.beginPath();ctx.arc(x,y,r,0,TAU)
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.lineWidth=line;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  function base(){
    ctx.fillStyle='#081525'
    ctx.fillRect(0,0,width,height)
    if(globe){
      ctx.fillStyle='#06101d';ctx.fillRect(0,0,width,height)
      ctx.fillStyle='#8aaac661'
      for(const [x,y] of dots) ctx.fillRect(x*width,y*height,1,1)
      ctx.shadowColor='#51abdfaa';ctx.shadowBlur=21
      disc(cx,cy,radius,'#122940','#6694b2')
      ctx.shadowBlur=0
    }
    ctx.save()
    if(globe){
      ctx.beginPath();ctx.arc(cx,cy,radius,0,TAU);ctx.clip()
    }
    const ocean=ctx.createRadialGradient(cx,cy*.7,0,cx,cy,globe?radius:Math.hypot(cx,cy))
    ocean.addColorStop(0,'#132f46');ocean.addColorStop(1,'#08192b')
    ctx.fillStyle=ocean;ctx.fillRect(0,0,width,height)
    if(shapes){
      const land=new Path2D()
      if(globe) for(const ring of shapes.rings) globeRing(land,ring,rotate,cx,cy,radius)
      else {
        for(const delta of [-360,0,360]) {
          const left=cx+(delta-lon)*sx
          if(left+180*sx<0||left-180*sx>width) continue
          land.addPath(shapes.flat,new DOMMatrix([sx,0,0,sy,left,cy+lat*sy]))
        }
      }
      ctx.lineJoin='round'
      for(const [line,color] of [[15,'#3083a617'],[7,'#4693a71f'],[2.5,'#5393a235']]){
        ctx.lineWidth=line;ctx.strokeStyle=color;ctx.stroke(land)
      }
      const fill=ctx.createLinearGradient(0,0,0,height)
      fill.addColorStop(0,'#2c4557');fill.addColorStop(.55,'#233c4f');fill.addColorStop(1,'#32485a')
      ctx.fillStyle=fill;ctx.fill(land)
      ctx.lineWidth=.95;ctx.strokeStyle='#52758b';ctx.stroke(land)
    }
    gridLines()
    if(globe){
      const shade=ctx.createRadialGradient(cx,cy,0,cx,cy,radius)
      shade.addColorStop(.6,'#0b172500');shade.addColorStop(.98,'#02132470');shade.addColorStop(1,'#87d7ff24')
      ctx.fillStyle=shade;ctx.fillRect(0,0,width,height)
    }
    ctx.restore()
  }
  function gridLines(){
    const d=zoom<1.8?30:zoom<4?15:zoom<9?10:5
    ctx.beginPath()
    if(globe){
      const line=(constant,start,stop,meridian)=>{
        let visible=false
        for(let t=start;t<=stop;t+=2){
          const p=project({lon:meridian?constant:t,lat:meridian?t:constant})
          if(p){if(visible) ctx.lineTo(...p);else ctx.moveTo(...p)}
          visible=!!p
        }
      }
      for(let x=-180;x<180;x+=d) line(x,-90,90,true)
      for(let y=d-90;y<90;y+=d) line(y,-180,180,false)
    }else{
      ctx.font='10px ui-monospace,monospace';ctx.fillStyle='#8fa9bd9c';ctx.textAlign='left'
      for(let x=-180;x<180;x+=d){
        const [a]=project({lon:x,lat:0})
        if(a<0||a>width)continue
        ctx.moveTo(a,0);ctx.lineTo(a,height)
        if(a>185 && a<width-95 && width>620) ctx.fillText(Math.abs(x)+'°'+(x===0?'':x<0?'W':'E'),a+4,16)
      }
      for(let y=-90;y<=90;y+=d){
        const b=cy-(y-lat)*sy
        if(b<0||b>height) continue
        ctx.moveTo(0,b);ctx.lineTo(width,b)
        if(b>64 && b<height-35) ctx.fillText(Math.abs(y)+'°'+(y===0?'':y<0?'S':'N'),8,b-4)
      }
    }
    ctx.lineWidth=.8;ctx.strokeStyle='#92bed52f';ctx.stroke()
  }

  function labels(){
    const occupied=[[0,0,193,61],[width-68,0,width,148],[width-170,height-25,width,height]]
    for(const g of groups) occupied.push([g.x-7,g.y-7,g.x+7,g.y+7])
    ctx.save()
    ctx.textAlign='center';ctx.textBaseline='middle'
    const z=globe?zoom*1.4:zoom
    for(const set of labelSets){
      if(z<set.min||z>set.max) continue
      const city=set.kind==='city', sea=set.kind==='sea'
      const size=city?11:width<530?9:11
      ctx.font=(sea?'italic 500 ':city?'500 ':'600 ')+size+'px system-ui,sans-serif'
      ctx.letterSpacing=city?'0px':width<530?'.5px':'1.4px'
      for(const label of set.labels){
        const p=project(label)
        if(!p) continue
        const x=p[0],y=p[1]-(city?11:0),half=ctx.measureText(label.name).width/2+3
        if(x-half<0||x+half>width||y<12||y>height-12) continue
        if(globe && Math.hypot(Math.abs(x-cx)+half,Math.abs(y-cy)+7)>radius)continue
        if(occupied.some(([a,b,c,d])=>x+half>a&&x-half<c&&y+8>b&&y-8<d)) continue
        occupied.push([x-half,y-10,x+half,y+10])
        ctx.lineWidth=3;ctx.strokeStyle='#09152366';ctx.strokeText(label.name,x,y)
        ctx.fillStyle=city?'#c1d5de':sea?'#7399b2':'#99adbd'
        ctx.fillText(label.name,x,y)
        if(city) disc(p[0],p[1],1.9,'#b3cadd','#102334')
      }
    }
    ctx.restore()
  }
  function drawPoint(g){
    const {x,y,count,event,active}=g
    const r=count>1?Math.min(20,10+Math.log2(count)):sizeOf(event)
    g.r=r
    if(count>1){
      disc(x,y,r+3,'#6bdab81c')
      disc(x,y,r,'#14384bf2','#69c7bc',1.1)
      ctx.font='600 11px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
      ctx.fillStyle='#dbfff6';ctx.fillText(String(count),x,y,r*1.75)
      return
    }
    const color=colorOf(event),shape=symbols[event.kind]
    disc(x,y,r+4,color+'28')
    if(shape){
      const sides=shape[3]
      ctx.beginPath()
      const offset=shape[2]==='square'?Math.PI/4:-Math.PI/2
      for(let i=0;i<sides;i++){
        const a=i*TAU/sides+offset
        ctx.lineTo(x+Math.cos(a)*(r+1.8),y+Math.sin(a)*(r+1.8))
      }
      ctx.closePath();ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#091728';ctx.lineWidth=1;ctx.stroke()
    }else disc(x,y,r,color,'#081b2a',1.2)
    if(active){
      disc(x,y,r+6,null,'#fff',1.7)
      const tx=x>width-120?x-r-16:x+r+16
      ctx.textAlign=tx<x?'right':'left';ctx.textBaseline='middle';ctx.font='600 12px system-ui,sans-serif'
      ctx.lineWidth=4;ctx.strokeStyle='#06172b';ctx.strokeText(shortName(event),tx,y)
      ctx.fillStyle='white';ctx.fillText(shortName(event),tx,y)
    }
  }
  function paint(){
    frame=0
    if(!width||!height) return
    geometry()
    ctx.setTransform(dpr,0,0,dpr,0,0)
    base()
    const cell=(width<600?24:21)+clamp(3*Math.log2(entries.length/250),0,18)
    groups=groupEvents(entries,selected,project,width,height,cell)
    labels()
    for(const g of groups) drawPoint(g)
    Object.assign(container.dataset,{mode:globe?'globe':'map',zoom:zoom.toFixed(3),lat:lat.toFixed(3),lon:lon.toFixed(3),events:entries.length,clusters:groups.filter(g=>g.count>1).length,selected:selected??''})
    $('#mapZoomOut').disabled=zoom<=1
    $('#mapZoomIn').disabled=zoom>=maxZoom
    $('.wm-credit span').textContent=(historical?'Present-day names  ·  ':'')+zoom.toFixed(1)+'×'
  }
  function redraw(){
    tip.hidden=stack.hidden=true
    if(!frame) frame=requestAnimationFrame(paint)
  }
  function resize(){
    const w=container.clientWidth,h=container.clientHeight
    width=w;height=Math.max(1,h-legend.offsetHeight)
    dpr=Math.min(devicePixelRatio||1,2)
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
    credit.style.bottom=(legend.offsetHeight+6)+'px'
    redraw()
  }

  function setMode(next){
    if(globe===next) return
    globe=next
    $('#mapFlat').setAttribute('aria-pressed',String(!globe))
    $('#mapGlobe').setAttribute('aria-pressed',String(globe))
    const active=entries.find(item=>item.event.id===selected)
    if(active){lon=active.lon;lat=active.lat}
    else if(globe && zoom===1){lon=145;lat=14}
    geometry();redraw()
  }
  function reset(){
    zoom=1;lon=globe?145:150;lat=globe?14:0
    geometry();redraw()
  }
  function focus(event){
    if(!Number.isFinite(event?.lon)||!Number.isFinite(event?.lat))return
    lon=event.lon;lat=event.lat
    zoom=Math.max(zoom,globe?1.6:2.6)
    geometry();redraw()
  }
  function zoomAt(factor,x=cx,y=cy){
    const anchor=inverse(x,y)
    zoom=clamp(zoom*factor,1,maxZoom)
    geometry()
    if(anchor){
      const after=inverse(x,y)
      if(after){
        lon+=wrap(anchor[0]-after[0]);lat+=anchor[1]-after[1]
      }
    }
    geometry();redraw()
  }
  function shift(dx,dy){
    lon-=dx/(globe?radius*RAD:sx)
    lat+=dy/(globe?radius*RAD:sy)
    geometry();redraw()
  }
  function hit(x,y){
    let best,dist=Infinity
    for(const g of groups){
      const d=Math.hypot(x-g.x,y-g.y)
      if(d<Math.max(13,g.r+5)&&d<=dist){best=g;dist=d}
    }
    return best
  }
  function popup(node,x,y){
    node.hidden=false
    node.style.left=clamp(x+16,5,width-node.offsetWidth-5)+'px'
    const h=node.offsetHeight
    node.style.top=clamp(y-h-8,5,height-h-5)+'px'
  }
  function choose(event){
    selected=event.id
    redraw()
    $('.wm-announce').textContent=describe(event)
    onSelect(event.id)
  }
  function chooseGroup(g){
    if(!g) return
    if(g.count===1){choose(g.event);return}
    if(zoom<maxZoom){
      const pos=inverse(g.x,g.y)
      if(pos) [lon,lat]=pos
      zoom=Math.min(maxZoom,zoom*2.4)
      geometry();redraw()
      return
    }
    tip.hidden=true
    const close=element('button','',g.count+' events · Close')
    close.type='button'
    close.onclick=()=>{stack.hidden=true;canvas.focus({preventScroll:true})}
    stack.replaceChildren(close)
    for(const event of g.items){
      const button=element('button','',describe(event))
      button.type='button'
      button.onclick=()=>choose(event)
      stack.append(button)
    }
    popup(stack,g.x,g.y)
    stack.scrollTop=0
    close.focus({preventScroll:true})
  }
  $('#mapFlat').onclick=()=>setMode(false)
  $('#mapGlobe').onclick=()=>setMode(true)
  $('#mapZoomIn').onclick=()=>zoomAt(1.6)
  $('#mapZoomOut').onclick=()=>zoomAt(1/1.6)
  $('#mapReset').onclick=reset
  canvas.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey) return
    const distance=e.shiftKey?140:60
    switch(e.key){
      case 'ArrowLeft':shift(distance,0);break
      case 'ArrowRight':shift(-distance,0);break
      case 'ArrowUp':shift(0,distance);break
      case 'ArrowDown':shift(0,-distance);break
      case '+':case '=':zoomAt(1.6);break
      case '-':case '_':zoomAt(1/1.6);break
      case 'Home':reset();break
      case 'Escape':stack.hidden=tip.hidden=true;break
      case 'Enter':{
        const d=g=>Math.hypot(g.x-cx,g.y-cy)
        const nearest=groups.reduce((a,b)=>!a||d(b)<d(a)?b:a,null)
        chooseGroup(nearest);break
      }
      default:return
    }
    e.preventDefault()
  })
  stack.onkeydown=e=>{if(e.key==='Escape'){stack.hidden=true;canvas.focus({preventScroll:true})}}
  const cursor=e=>{
    const rect=canvas.getBoundingClientRect()
    return [e.clientX-rect.left,e.clientY-rect.top]
  }
  canvas.addEventListener('wheel',e=>{
    if(!e.deltaY) return
    e.preventDefault()
    const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1)
    zoomAt(Math.exp(clamp(-dy*(e.ctrlKey?.009:.002),-.65,.65)),...cursor(e))
  },{passive:false})
  canvas.ondblclick=e=>{if(!hit(...cursor(e))) zoomAt(2,...cursor(e))}
  const touches=new Map()
  let down,dragging=false
  const gesture=()=>{
    const [a,b]=touches.values()
    return b?[(a[0]+b[0])/2,(a[1]+b[1])/2,Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))]:a
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0) return
    tip.hidden=stack.hidden=true
    canvas.setPointerCapture(e.pointerId)
    down=cursor(e)
    touches.set(e.pointerId,down)
    dragging=touches.size>1
    canvas.style.cursor='grabbing'
  }
  canvas.onpointermove=e=>{
    const current=cursor(e)
    if(!touches.has(e.pointerId)){
      if(e.pointerType==='touch'||!stack.hidden)return
      const g=hit(...current)
      canvas.style.cursor=g?'pointer':'grab'
      if(g){
        tip.textContent=g.count===1?describe(g.event):g.count+' events\n'+(zoom<maxZoom?'Select to zoom in':'Select to inspect reports')
        popup(tip,g.x,g.y)
      }else tip.hidden=true
      return
    }
    const old=gesture()
    if(!dragging && Math.hypot(current[0]-down[0],current[1]-down[1])<4) return
    dragging=true
    touches.set(e.pointerId,current)
    const next=gesture()
    if(next[2]) zoomAt(next[2]/old[2],next[0],next[1])
    shift(next[0]-old[0],next[1]-old[1])
  }
  canvas.onpointerleave=()=>{tip.hidden=true}
  canvas.onpointerup=e=>{
    if(!touches.delete(e.pointerId))return
    if(!dragging) chooseGroup(hit(...cursor(e)))
    if(!touches.size) canvas.style.cursor='grab'
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{touches.delete(e.pointerId);canvas.style.cursor='grab'}
  function render(events,selectedId){
    selected=selectedId
    entries=[]
    historical=false
    for(const record of events){
      const event=record.kind?record:{...record,kind:'earthquake'}
      if(event.time<0) historical=true
      const {lon,lat}=event
      if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lat)>90) continue
      entries.push({event,lon,lat,vec:vector(lon,lat)})
    }
    if(!entries.length) $('.wm-announce').textContent='No events on map'
    drawLegend()
    if(height!==container.clientHeight-legend.offsetHeight) resize()
    else redraw()
  }
  const observer=new ResizeObserver(resize)
  observer.observe(container)
  observer.observe(legend)
  drawLegend();resize();geometry()
  fetch(new URL('./land.json',import.meta.url))
    .then(response=>response.json())
    .then(land=>{shapes=landShapes(land);redraw()})
    .catch(()=>{credit.querySelector('a').textContent='Coastlines unavailable'})
  return {render,focus,reset,resize}
}
