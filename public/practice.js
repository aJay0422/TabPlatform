import {credit} from './workspace.js'
import {transients} from './alignment.js'
const $=id=>document.getElementById(id)
const defaults={bpm:120,countIn:4,offset:0,initial:60,limit:100,rounds:10,every:2,increase:10,gap:0,clickTrack:false,syncClick:false}
const speed=(p,i)=>Math.min(p.limit,p.initial+Math.floor(i/p.every)*p.increase)
const stamp=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')

function waveform(player,select){
  const canvas=$('peaks'),ctx=canvas.getContext('2d')
  let task,anchor,flux
  const time=e=>{
    const r=$('wave').getBoundingClientRect()
    return Math.floor(Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*player.duration*100)/100
  }
  function range(a,b){
    if(!Number.isFinite(player.duration))return
    $('selection').style.left=100*a/player.duration+'%'
    $('selection').style.width=100*(b-a)/player.duration+'%'
  }
  $('wave').onpointerdown=e=>{
    if(e.button||!Number.isFinite(player.duration))return
    $('wave').setPointerCapture(e.pointerId)
    anchor=time(e)
  }
  $('wave').onpointermove=e=>{
    if(anchor==null)return
    const t=time(e)
    range(Math.min(t,anchor),Math.max(t,anchor))
  }
  $('wave').onpointerup=e=>{
    if(anchor==null)return
    const t=time(e),a=Math.min(t,anchor),b=Math.max(t,anchor)
    anchor=null
    select(a,b)
  }
  $('wave').onpointercancel=()=>{anchor=null;select(null)}
  async function load(){
    task?.abort()
    const signal=(task=new AbortController()).signal
    ctx.clearRect(0,0,canvas.width,canvas.height)
    $('waveInfo').textContent='正在生成波形…'
    try{
      if(!Number.isFinite(player.duration)||player.duration>1200)throw Error()
      const response=await fetch(player.currentSrc,{signal})
      if(!response.ok||+response.headers.get('content-length')>96*1024**2){
        await response.body?.cancel()
        throw Error()
      }
      const audio=await new OfflineAudioContext(1,1,11025).decodeAudioData(await response.arrayBuffer())
      if(signal.aborted)return
      const y=audio.getChannelData(0),n=canvas.width/4
      flux=transients(y,audio.sampleRate)
      ctx.fillStyle='#267059'
      for(let i=0;i<n;i++){
        let peak=0
        for(let j=Math.floor(i*y.length/n);j<(i+1)*y.length/n;j++)peak=Math.max(peak,Math.abs(y[j]))
        const h=Math.max(1,Math.sqrt(peak)*40)
        ctx.fillRect(i*4,42-h,3,h*2)
      }
      $('waveInfo').textContent=''
    }catch{
      if(!signal.aborted)$('waveInfo').textContent='未生成波形，仍可点击定位、拖动选段'
    }
  }
  return {range,load,flux:()=>flux,cancel(){flux=null;task?.abort();anchor=null}}
}

export function practice(player,{save,sync,toast,remember,follow,grid,applyPitch}){
  let media,run,context,lastBeat,clock,requestId
  const wave=waveform(player,(a,b)=>{
    if(a!=null){
      stop()
      player.currentTime=a
      if(b-a>=.1){
        media.a=a;media.b=b
        remember();save()
      }
    }
    sync()
  })
  const plan=()=>({...defaults,...media?.plan})
  function read(){
    const p={}
    for(const k of Object.keys(defaults))p[k]=typeof defaults[k]==='boolean'?$(k).checked:$(k).valueAsNumber
    return p
  }
  function preview(){
    const p=read()
    $('preview').textContent=Array.from({length:Math.min(12,p.rounds)},(_,i)=>speed(p,i)+'%').join(' → ')+(p.rounds>12?' …':'')
  }
  function fill(){
    for(const [k,v] of Object.entries(plan())){
      if(!Object.hasOwn(defaults,k))continue
      if(typeof defaults[k]==='boolean')$(k).checked=v
      else $(k).value=v
    }
    $('summary').textContent=media.file.name+' · '+media.a.toFixed(2)+' – '+media.b.toFixed(2)+' 秒 · 累计练习 '+stamp(media.seconds||0)
    $('presets').replaceChildren(...(media.presets||[]).map((p,i)=>new Option(p.name,i)))
    if(!$('presets').length)$('presets').add(new Option('暂无预设',''))
    $('applyPreset').disabled=$('dropPreset').disabled=!media.presets?.length
    $('feedback').textContent=''
    $('presetName').value=''
    preview()
  }
  $('settings').onclick=()=>{
    stop()
    player.pause()
    fill()
    $('training').showModal()
  }
  $('closeSettings').onclick=()=>$('training').close()
  $('plan').oninput=preview
  $('plan').onsubmit=async e=>{
    e.preventDefault()
    const p=read()
    if(p.limit<p.initial){$('feedback').textContent='速度上限不能低于起始速度';return}
    const id=e.submitter?.id
    if(id==='keepPreset'){
      const name=$('presetName').value.trim()
      if(!name){$('feedback').textContent='先填写预设名称';return}
      media.presets??=[]
      if(media.presets.some(x=>x.name===name)){$('feedback').textContent='名称已使用，请换一个名字';return}
      media.presets.push({name,plan:p,a:media.a,b:media.b,loop:media.loop,rate:media.rate,pitch:media.pitch||0})
      media.plan=p
      fill()
      $('presets').selectedIndex=media.presets.length-1
      await save()
      $('feedback').textContent='已保存预设'
      return
    }
    media.plan=p
    $('training').close()
    save()
    if(id==='begin')start()
    else if(p.clickTrack)enableAudio()
  }
  $('applyPreset').onclick=()=>{
    const {a,b,plan,rate,loop,pitch=0}=media.presets[+$('presets').value]
    Object.assign(media,{a,b,plan,rate,loop,pos:a,pitch})
    applyPitch(pitch)
    player.currentTime=a
    sync();save()
    $('training').close()
    if(plan.clickTrack)enableAudio()
  }
  $('dropPreset').onclick=()=>{
    if(!confirm('删除该练习预设？'))return
    media.presets.splice(+$('presets').value,1)
    fill();save()
  }
  function enableAudio(){
    context??=new AudioContext()
    context.resume()
  }
  function tick(beat){
    if(!context||context.state!=='running')return
    const osc=context.createOscillator(),vol=context.createGain(),t=context.currentTime
    osc.frequency.value=beat%4?850:1350
    vol.gain.setValueAtTime(.15,t)
    vol.gain.exponentialRampToValueAtTime(.001,t+.05)
    osc.connect(vol).connect(context.destination)
    osc.start(t);osc.stop(t+.06)
  }
  function account(){
    const now=performance.now()
    if(clock!=null&&media)credit(media,(now-clock)/1000)
    clock=null
  }
  function stop(message=''){
    if(!run)return
    clearTimeout(run.timer)
    run=null
    player.pause()
    $('run').textContent='开始训练'
    $('progress').textContent=message
    for(const k of ['rate','start','end','markStart','markEnd','loop'])$(k).disabled=false
    sync()
  }
  function round(){
    const current=run,p=current.p
    const rate=speed(p,current.index)/100
    player.playbackRate=rate
    player.currentTime=media.a
    lastBeat=null
    let remaining=p.countIn
    function next(){
      if(current!==run)return
      if(remaining>0){
        $('progress').textContent='预备 '+remaining
        tick(p.countIn-remaining--)
        current.timer=setTimeout(next,60000/p.bpm/rate)
        return
      }
      current.waiting=false
      $('progress').textContent='第 '+(current.index+1)+' / '+p.rounds+' 轮 · '+Math.round(rate*100)+'%'
      player.play().catch(e=>{if(run===current){stop();toast(e.message)}})
    }
    next()
  }
  function start(){
    if(!media||!Number.isFinite(player.duration)||media.b<=media.a)return
    const p=plan()
    if(p.countIn||p.clickTrack)enableAudio()
    player.pause()
    run={p,index:0,waiting:true}
    $('run').textContent='停止训练'
    for(const k of ['rate','start','end','markStart','markEnd','loop'])$(k).disabled=true
    round()
  }
  $('run').onclick=()=>run?stop():start()
  function boundary(){
    if(!media||player.seeking||run?.waiting)return
    if(run){
      run.waiting=true
      player.pause()
      if(++run.index>=run.p.rounds){
        const count=run.index
        stop('已完成 '+count+' 轮')
        remember();save()
      }else{
        $('progress').textContent='轮间休息'
        run.timer=setTimeout(round,run.p.gap*1000)
      }
    }else if(media.loop){
      player.currentTime=media.a
      lastBeat=null
      if(player.paused)player.play().catch(()=>{})
    }
  }
  function frame(){
    if(!media)return
    const t=player.currentTime
    follow(t)
    if(player.duration)$('cursor').style.left=100*t/player.duration+'%'
    if(!player.paused&&!player.seeking&&!run?.waiting){
      if((run||media.loop)&&t>=media.b)boundary()
      else if(media.plan?.clickTrack){
        const beat=Math.floor((t-media.a)*media.plan.bpm/60)
        const marked=media.plan.syncClick&&grid(t)
        const id=marked?marked.id:beat
        if(id!==lastBeat)tick(marked?(marked.accent?0:1):beat)
        lastBeat=id
      }
    }
    if(!player.paused)requestId=requestAnimationFrame(frame)
  }
  player.addEventListener('play',()=>{
    if(run?.waiting){player.pause();return}
    if(media?.plan?.clickTrack)enableAudio()
    cancelAnimationFrame(requestId)
    frame()
  })
  player.addEventListener('playing',()=>{if(!player.paused&&clock==null)clock=performance.now()})
  for(const event of ['waiting','pause','seeking'])player.addEventListener(event,account)
  player.addEventListener('seeked',()=>{
    if(!player.paused&&clock==null&&player.readyState>=3)clock=performance.now()
    follow(player.currentTime)
    if(player.duration)$('cursor').style.left=100*player.currentTime/player.duration+'%'
  })
  player.addEventListener('ended',boundary)
  return {
    stop,account,
    bind(m){
      stop();account();wave.cancel()
      cancelAnimationFrame(requestId)
      media=m
      if(m)m.logged??=m.seconds||0
      lastBeat=null
      $('practiceBar').hidden=!m
      $('progress').textContent=''
      $('cursor').style.left='0'
    },
    ready(){wave.load()},
    flux:wave.flux,
    refresh(){
      if(media)wave.range(media.a,media.b)
    },
    update(){
      if(clock!=null&&!player.paused){account();clock=performance.now()}
      if(!player.paused&&player.currentTime>=media.b)boundary()
    }
  }
}
