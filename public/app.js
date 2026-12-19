const $ = id => document.getElementById(id)
const notes = JSON.parse(localStorage.getItem('dusk:v1')) ?? await fetch('demo/notes.json').then(r=>r.json())
const history = []
let selected = 0
function select(i) {
  selected = i
  $('fret').value = notes[i][1]
  document.querySelectorAll('.note').forEach((n,j)=>n.classList.toggle('chosen',i===j))
}
function draw() {
  $('sheet').replaceChildren()
  notes.forEach(([s,f],i)=>{
    if(i%4===0) {
      const bar=document.createElement('div')
      bar.className='bar'
      bar.dataset.bar='0'+(i/4+1)
      bar.innerHTML='<div class="lines"></div>'
      $('sheet').append(bar)
    }
    const n=document.createElement('button')
    n.className='note'
    n.textContent=f
    n.title=s+' 弦 '+f+' 品'
    n.style.cssText='left:'+(12.5+i%4*25)+'%;top:'+(36+(s-1)*22)+'px'
    n.onclick=()=>{select(i);seek(1+i*.5)}
    $('sheet').lastChild.append(n)
  })
  select(selected)
  $('hint').textContent='点选品位定位播放位置，修改数字后按回车。保存到本浏览器。'
}
draw()
$('fret').onchange=()=>{
  const f=$('fret').valueAsNumber
  if(Number.isInteger(f)&&f>=0&&f<=24){
    history.push([selected,notes[selected][1]])
    notes[selected][1]=f
  }
  draw()
}
$('undo').onclick=()=>{
  if(!history.length)return
  const [i,f]=history.pop()
  notes[i][1]=f
  selected=i
  draw()
}
$('save').onclick=()=>{
  localStorage.setItem('dusk:v1',JSON.stringify(notes))
  $('hint').textContent='已保存到当前浏览器'
}

let pages=['demo/clear-0.jpg','demo/clear-1.jpg'],page=0,regions=[],start
function display(){
  $('pic').src=pages[page]
  $('page').textContent=(page+1)+' / '+pages.length
  $('box').style.cssText=regions[page]||''
}
$('files').onchange=e=>{
  if(!e.target.files.length)return
  pages.forEach(p=>URL.revokeObjectURL(p))
  pages=Array.from(e.target.files,f=>URL.createObjectURL(f))
  page=0
  regions=[]
  display()
}
$('prev').onclick=()=>{page=Math.max(0,page-1);display()}
$('next').onclick=()=>{page=Math.min(pages.length-1,page+1);display()}
function mode(photo){
  for(const id of ['sheet','edit'])$(id).hidden=photo
  for(const id of ['image','import'])$(id).hidden=!photo
  $('tab').classList.toggle('active',!photo)
  $('photo').classList.toggle('active',photo)
  $('label').textContent=photo?'原图　 /　 拖动框选':'电吉他　 /　 标准调弦'
  if(photo){
    display()
    $('hint').textContent='框选绑定下方 循环起点和终点。点击框内从起点循环。图片和选区仅本次有效。'
  } else draw()
}
$('photo').onclick=()=>mode(true)
$('tab').onclick=()=>mode(false)
function point(e){
  const r=$('image').getBoundingClientRect()
  return [(e.clientX-r.x)/r.width,(e.clientY-r.y)/r.height].map(v=>Math.min(100,Math.max(0,100*v)))
}
$('image').onpointerdown=e=>{
  $('image').setPointerCapture(e.pointerId)
  start=point(e)
}
$('image').onpointermove=e=>{
  if(!start)return
  const [x,y]=point(e),[u,v]=start
  $('box').style.cssText='left:'+Math.min(x,u)+'%;top:'+Math.min(y,v)+'%;width:'+Math.abs(x-u)+'%;height:'+Math.abs(y-v)+'%'
}
$('image').onpointerup=e=>{
  if(!start)return
  const [x,y]=point(e)
  if(Math.abs(start[0]-x)>1 && Math.abs(start[1]-y)>1){
    regions[page]=$('box').style.cssText
  }else{
    display()
    const r=$('box').getBoundingClientRect()
    if(regions[page]&&e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom){
      $('loop').classList.add('active')
      seek(+$('a').value)
      if(!running)$('play').click()
    }
  }
  start=null
}
$('image').onpointercancel=()=>{start=null;display()}

// Schedule all tracks against a single audio clock, including loop wraps.
const ctx=new AudioContext()
const tracks=await Promise.all(['lead','bass'].map(async id=>{
  const gain=ctx.createGain()
  gain.connect(ctx.destination)
  $(id).onclick=()=>gain.gain.value=$(id).classList.toggle('active')?0:1
  const buffer=await ctx.decodeAudioData(await (await fetch('demo/'+id+'.wav')).arrayBuffer())
  return {gain,buffer}
}))
let running=false,offset=0,epoch=0,rate=1,range=null
function position(){
  if(!running)return offset
  const t=offset+Math.max(0,ctx.currentTime-epoch)*rate
  if(range&&t>=range[1])return range[0]+(t-range[0])%(range[1]-range[0])
  return Math.min(9,t)
}
function schedule(t,play){
  for(const track of tracks)track.source?.stop()
  const a=$('a').valueAsNumber,b=$('b').valueAsNumber
  range=$('loop').classList.contains('active')?[a,b]:null
  if(range&&!(a>=0&&b<=9&&b-a>=.1)){
    $('loop').classList.remove('active')
    $('hint').textContent='循环范围须在 0–9 秒内，且至少 0.1 秒。'
    range=null
  }
  rate=+$('speed').value
  running=play
  offset=play&&range&&(t<a||t>=b)?a:play&&t>=9?0:t
  $('play').textContent=play?'Ⅱ　暂停':'▶　播放'
  if(!play)return
  epoch=ctx.currentTime+.02
  for(const track of tracks){
    const src=ctx.createBufferSource()
    src.buffer=track.buffer
    src.playbackRate.value=rate
    src.loop=!!range
    if(range)[src.loopStart,src.loopEnd]=range
    src.connect(track.gain)
    src.start(epoch,offset)
    track.source=src
  }
}
function seek(t){schedule(t,running)}
$('play').disabled=false
$('play').onclick=async()=>{await ctx.resume();schedule(position(),!running)}
$('seek').oninput=e=>seek(+e.target.value)
$('loop').onclick=()=>{$('loop').classList.toggle('active');seek(position())}
for(const id of ['a','b','speed'])$(id).onchange=()=>seek(position())
function paint(){
  const t=position()
  if(t>=9&&running)schedule(9,false)
  $('time').textContent=t.toFixed(2)
  $('seek').value=t
  const i=Math.floor((t-1)*2)
  document.querySelectorAll('.note').forEach((n,j)=>n.classList.toggle('playing',i===j))
  requestAnimationFrame(paint)
}
paint()
