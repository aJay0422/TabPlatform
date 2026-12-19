import {credit} from './workspace.js'

// Buffer loops are clocked by the audio device. UI progress never drives a restart.
export function preciseLoop(player,{current,prepare,follow,save,toast}){
  const button=document.getElementById('precise')
  let active
  function account(run){
    if(run.started==null)return
    const now=run.ctx.currentTime
    credit(run.m,now-run.last)
    run.last=now
  }
  function stop(){
    if(!active)return
    const run=active
    active=null
    cancelAnimationFrame(run.frame)
    account(run)
    run.cancel.abort()
    run.ctx.close()
    button.textContent='精确循环'
    button.classList.remove('on')
    if(current()===run.m&&run.started!=null){
      player.currentTime=run.m.pos
      save()
    }
  }
  player.addEventListener('play',stop)
  window.addEventListener('pagehide',stop)
  document.addEventListener('keydown',e=>{
    if(active&&(e.key==='Escape'||e.code==='Space')){
      e.preventDefault();e.stopImmediatePropagation();stop()
    }
  },true)
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('#precise,#preciseStop,[popovertarget=loopMenu],#foldWave,#full,#scoreFull,#rail,#readMode,#theme,#exitFull')&&
      e.target.closest('button,select,input,video,canvas,svg,.sheet'))stop()
  },true)
  document.addEventListener('click',e=>{
    if(e.detail===0&&e.target.closest('button:not(#precise,#preciseStop,[popovertarget=loopMenu])'))stop()
  },true)
  button.onclick=async()=>{
    if(active)return stop()
    const m=current(),{a,b}=m
    if(!(b>a&&a>=0&&b<=player.duration+.01))return toast('请先设置有效的起点和终点')
    if(player.duration>600)return toast('精确循环限 10 分钟内音频。长文件请用普通循环。')
    prepare()
    const ctx=new AudioContext(),cancel=new AbortController()
    const run=active={m,ctx,cancel}
    const rate=player.playbackRate,cents=(m.pitch||0)-1200*Math.log2(rate)
    button.textContent='取消解码'
    try{
      await ctx.resume()
      const res=await fetch(player.currentSrc,{signal:cancel.signal})
      if(!res.ok||Number(res.headers.get('Content-Length'))>128*1024*1024)throw Error('无法加载音频或文件超过 128 MB')
      const buffer=await ctx.decodeAudioData(await res.arrayBuffer())
      if(run!==active)return
      const source=ctx.createBufferSource(),gain=ctx.createGain()
      gain.gain.value=player.muted?0:player.volume
      gain.connect(ctx.destination)
      source.buffer=buffer
      source.playbackRate.value=rate
      source.loop=true
      source.loopStart=a
      source.loopEnd=Math.min(buffer.duration,b)
      if(source.loopEnd<=a)throw Error('循环区间超出音频范围')
      if(cents){
        await ctx.audioWorklet.addModule('/shift.js')
        if(run!==active)return
        const pitch=new AudioWorkletNode(ctx,'tab-shift',{outputChannelCount:[2],processorOptions:{cents}})
        pitch.port.postMessage(cents)
        source.connect(pitch).connect(gain)
      }else source.connect(gain)
      run.last=run.started=ctx.currentTime
      source.start(run.started,a)
      button.classList.add('on')
      function update(){
        if(run!==active)return
        const elapsed=ctx.currentTime-run.started
        const t=a+(elapsed*rate)%(source.loopEnd-a)
        m.pos=t
        document.getElementById('cursor').style.left=100*t/player.duration+'%'
        follow(t)
        if(run.label!==Math.floor(t*10)){
          run.label=Math.floor(t*10)
          button.textContent='■ 停止循环 '+t.toFixed(1)+' s'
        }
        if(ctx.currentTime-run.last>5){account(run);save()}
        run.frame=requestAnimationFrame(update)
      }
      update()
    }catch(e){
      if(run===active){stop();toast('请用普通循环 · '+e.message)}
    }
  }
  return m=>{stop();button.hidden=!m||m.file.type.startsWith('video')&&!m.mix}
}
