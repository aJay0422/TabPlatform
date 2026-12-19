import {credit} from './workspace.js'
import {instrument} from './instrument.js'
const $=id=>document.getElementById(id)
const percent=r=>Math.round(+r*100)+'%'
const range=m=>(m.a||0).toFixed(2)+' – '+(m.b||0).toFixed(2)+' 秒 · '+percent(m.rate)
const date=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const info=t=>$('labInfo').textContent=t
const time=s=>Math.floor(s/60)+' 分 '+Math.floor(s%60)+' 秒'
async function microphone(){
  if(!navigator.mediaDevices?.getUserMedia)throw Error('麦克风不可用，请在本机 Chrome 打开')
  try{
    return await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false},video:false})
  }catch(e){
    throw Error(e.name==='NotAllowedError'?'麦克风未授权，可在浏览器站点设置中允许。其他功能仍可用。':'无法打开输入，请检查默认录音设备与占用情况')
  }
}

// Freeze the selected range and speed at capture. Each take has its own offset.
// Replaying a take must not run the training loop or count as playing time.
export function practiceLab({player,state,prepare,upload,url,save,sync,follow}){
  const lab=$('lab'),tuner=instrument({info,microphone})
  let media,job,tab='takesPane'
  const selected=()=>media?.takes?.find(t=>t.id===$('takeList').value)
  function refresh(){
    if(lab.hidden)return
    const ready=media&&Number.isFinite(player.duration)&&media.b>media.a
    $('takeRange').textContent=ready?range(media):'请先关联本地伴奏，选定练习范围'
    $('capture').disabled=!!job||!ready||!window.MediaRecorder
    if(!window.MediaRecorder)$('takeRange').textContent='此浏览器不支持录制，请使用桌面 Chrome'
    if(tab==='logPane'){
      const seconds=Math.max(0,(media?.seconds||0)-(media?.logged||0))
      $('unlogged').textContent=media?'尚未记入日志 '+time(seconds)+' · 当前选段 '+range(media)+' · 暂停、休息及录音回放不计时':'请先关联本地伴奏'
      $('logSave').disabled=seconds<.1
    }
  }
  function listTakes(id){
    const takes=media?.takes||[]
    $('replayTools').hidden=!takes.length
    $('takeList').replaceChildren(...takes.map((t,i)=>new Option('第 '+(takes.length-i)+' 次 · '+date(t.created)+' · '+range(t),t.id)))
    if(id&&takes.some(t=>t.id===id))$('takeList').value=id
    const t=selected()
    if(!t)return
    $('takeOffset').value=t.offset
    $('takeFile').href=url(t.file)
    $('takeFile').download=t.file.name
  }
  function journal(){
    const root=$('journal')
    root.replaceChildren()
    for(const l of media?.journal||[]){
      const row=document.createElement('div'),text=document.createElement('span'),restore=document.createElement('button')
      text.textContent=[date(l.created),l.name,range(l),time(l.seconds),l.level,l.memo].filter(Boolean).join(' · ')
      restore.textContent='再练这段'
      restore.onclick=()=>restoreRange(l)
      row.append(text,restore);root.append(row)
    }
  }
  function restoreRange(t){
    if(!(t.a>=0&&t.b>t.a&&t.b<=player.duration+.01))return info('当前伴奏长度不匹配')
    prepare()
    Object.assign(media,{a:t.a,b:t.b,rate:t.rate,pos:t.a})
    sync();player.currentTime=t.a
    save();info('已恢复区间和速度')
  }
  $('logForm').onsubmit=async e=>{
    e.preventDefault()
    if(!media)return
    prepare()
    const seconds=(media.seconds||0)-(media.logged||0)
    if(!(seconds>=.1))return
    const {a,b,rate}=media
    media.journal??=[]
    media.journal.unshift({a,b,rate,created:Date.now(),seconds,name:$('sectionName').value.trim(),memo:$('labMemo').value.trim(),level:$('mastery').value})
    media.logged=media.seconds
    refresh();journal()
    try{await save();$('labMemo').value='';info('已记录本次练习')}catch(e){info(e.message)}
  }
  function lock(active){
    document.querySelector('aside').inert=active
    for(const node of [...$('detail').children])if(node!==lab&&node.id!=='viewer')node.inert=active
    for(const id of ['labTabs','labClose','replayTools','viewer'])$(id).inert=active
    $('halt').disabled=!active
    $('capture').disabled=active
  }
  function cleanup(j){
    clearInterval(j.watch)
    clearTimeout(j.deadline)
    j.mic?.getTracks().forEach(t=>t.stop())
    j.source?.stop()
    j.ctx?.close()
    if(j.bed){
      j.bed.onended=j.bed.onerror=j.bed.onplaying=j.bed.onwaiting=null
      j.bed.pause()
      j.bed.removeAttribute('src');j.bed.load()
    }
    if(job!==j)return
    job=null
    lock(false);refresh();follow(player.currentTime)
    $('takeClock').textContent=''
  }
  function stop(message=''){
    const j=job
    if(!j||j.finishing)return
    if(j.rec?.state==='recording'){
      j.finishing=true
      j.duration=Math.min(j.duration,Math.max(0,(j.bed.currentTime-j.a)/j.speed))
      j.bed.pause()
      j.rec.stop()
      j.mic.getTracks().forEach(t=>t.stop())
      $('halt').disabled=true
      info('正在保存录音…')
    }else{cleanup(j);info(message)}
  }
  async function store(j){
    try{
      const type=j.rec.mimeType.split(';')[0]||j.parts[0]?.type?.split(';')[0]||'audio/webm'
      const file=new File(j.parts,'Take-'+j.created+'.'+(type==='audio/mp4'?'m4a':type==='audio/ogg'?'ogg':'webm'),{type})
      if(!file.size||j.duration<.15)throw Error('录音过短，未保存')
      const take={created:j.created,id:crypto.randomUUID(),a:j.a,b:j.a+j.duration*j.speed,rate:j.rate,
        offset:0,file:await upload(file),lead:j.lead}
      media.takes??=[]
      media.takes.unshift(take)
      credit(media,j.duration)
      await save()
      listTakes(take.id)
      info('已保存录音 · 可切换不同次录音对比')
    }catch(e){info('未能保存录音 · '+e.message)}
    finally{cleanup(j)}
  }
  function capture(j){
    j.parts=[]
    j.rec=new MediaRecorder(j.mic)
    j.rec.ondataavailable=e=>{if(e.data.size)j.parts.push(e.data)}
    j.rec.onstop=()=>{
      if(job!==j)return
      if(!j.finishing){cleanup(j);info('录音设备中断，未保存');return}
      store(j)
    }
    j.rec.onerror=()=>{cleanup(j);info('输入中断，录音失败')}
    j.lead=Math.max(0,(j.bed.currentTime-j.a)/j.speed)
    j.rec.start()
    j.deadline=setTimeout(()=>{if(job===j)stop()},Math.min(300000,j.duration*1000+700))
    info('录音中 · 停止并保存或按 Esc')
  }
  function playVoice(j,elapsed){
    j.source?.stop()
    const source=j.source=j.ctx.createBufferSource()
    source.buffer=j.audio
    source.connect(j.ctx.destination)
    const offset=elapsed-j.take.lead+j.take.offset/1000
    source.start(j.ctx.currentTime+Math.max(0,-offset),Math.max(0,offset))
    j.origin=j.ctx.currentTime-elapsed
  }
  async function start(take,dry=false){
    if(job||!media)return
    prepare()
    const {a,b,rate}=take||media
    const speed=+rate,duration=(b-a)/speed
    if(!Number.isFinite(duration)||a<0||duration<=0||!Number.isFinite(player.duration)||b>player.duration+.01)return info('请先选取有效的伴奏区间')
    if(duration>300.01)return info('录音最长 5 分钟，请缩短选段或提高速度')
    const j=job={a,b,speed,rate,duration,take,created:Date.now()}
    lock(true)
    try{
      if(take){
        info('载入录音…')
        j.ctx=new AudioContext()
        await j.ctx.resume()
        const response=await fetch(url(take.file))
        if(job!==j)return
        j.audio=await j.ctx.decodeAudioData(await response.arrayBuffer())
      }else{
        info('正在打开麦克风…')
        const mic=await microphone()
        if(job!==j){mic.getTracks().forEach(t=>t.stop());return}
        j.mic=mic
      }
      if(job!==j)return
      if(dry){
        info('仅录音回放')
        j.take={lead:0,offset:0}
        playVoice(j,0)
        j.source.onended=()=>{if(job===j)stop('回放结束')}
        return
      }
      const bed=j.bed=new Audio()
      bed.volume=+$('bedVolume').value/100
      bed.preservesPitch=true
      bed.src=player.currentSrc
      bed.defaultPlaybackRate=bed.playbackRate=speed
      bed.currentTime=a
      bed.onerror=()=>{if(job===j)stop('伴奏载入失败')}
      bed.onended=()=>{if(job===j)stop('回放结束')}
      bed.onwaiting=()=>{
        if(job!==j||!j.started)return
        if(j.rec)stop()
        else{j.source?.stop();j.waiting=true}
      }
      bed.onplaying=()=>{
        if(job!==j||j.finishing)return
        try{
          if(take){
            playVoice(j,(bed.currentTime-a)/speed)
            info('合奏回放 · '+date(take.created))
          }else if(!j.started)capture(j)
          j.started=true;j.waiting=false
        }catch(e){cleanup(j);info(e.message)}
      }
      j.watch=setInterval(()=>{
        if(job!==j||!j.started||j.waiting||j.finishing)return
        const t=bed.currentTime,elapsed=(t-a)/speed
        if(t>=b)return stop('回放结束')
        if(take&&Math.abs(j.ctx.currentTime-j.origin-elapsed)>.09)playVoice(j,elapsed)
        $('takeClock').textContent=elapsed.toFixed(1)+' / '+duration.toFixed(1)+' 秒'
        follow(t)
      },25)
      await bed.play()
    }catch(e){if(job===j){cleanup(j);info(e.message)}}
  }
  $('bedVolume').oninput=()=>{if(job?.bed)job.bed.volume=+$('bedVolume').value/100}
  $('capture').onclick=()=>start()
  $('replay').onclick=()=>start(selected())
  $('dryPlay').onclick=()=>start(selected(),true)
  $('halt').onclick=()=>stop()
  $('takeList').onchange=()=>listTakes($('takeList').value)
  $('restoreRange').onclick=()=>restoreRange(selected())
  $('takeOffset').onchange=e=>{
    const t=selected()
    if(!e.target.checkValidity()||!e.target.value){e.target.value=t.offset;return}
    t.offset=e.target.valueAsNumber
    save()
  }
  $('dropTake').onclick=()=>{
    const t=selected()
    if(!confirm('从歌曲移除这次录音？如需保留，请先下载。'))return
    media.takes=media.takes.filter(x=>x!==t)
    save();listTakes()
  }
  function show(id){
    if(job)return
    tuner.disconnect()
    tab=id;info('')
    for(const button of $('labTabs').children){
      const active=button.dataset.pane===id
      button.classList.toggle('on',active)
      $(button.dataset.pane).hidden=!active
    }
    if(tab==='tunePane')tuner.open(state().doc)
    if(tab==='takesPane')listTakes()
    if(tab==='logPane')journal()
    refresh()
  }
  for(const b of $('labTabs').children)b.onclick=()=>show(b.dataset.pane)
  function close(){
    if(job||lab.hidden)return
    tuner.disconnect();lab.hidden=true
    $('labOpen').setAttribute('aria-expanded','false')
    $('labOpen').classList.remove('on')
  }
  $('labOpen').onclick=()=>{
    if(!lab.hidden)return close()
    prepare()
    media=state().media
    lab.hidden=false
    $('labOpen').classList.add('on')
    $('labOpen').setAttribute('aria-expanded','true')
    $('logForm').reset()
    show(media?tab:'tunePane')
  }
  $('labClose').onclick=close
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||lab.hidden||document.querySelector('dialog[open]'))return
    if(job)stop()
    else close()
  })
  window.addEventListener('pagehide',()=>{tuner.disconnect();stop()})
  return {close,refresh}
}
