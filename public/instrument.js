import {pitch,sound} from './notation.js'
const $=id=>document.getElementById(id)

// Normalized difference over a fixed window. Only a stable fundamental can advance a note.
export function fundamental(data,sampleRate){
  const step=Math.max(1,Math.floor(sampleRate/12000)),rate=sampleRate/step
  const n=Math.floor(data.length/step),limit=Math.min(Math.floor(n/2),Math.ceil(rate/55))
  const values=new Float32Array(n)
  let power=0
  for(let i=0;i<n;i++){
    for(let j=0;j<step;j++)values[i]+=data[i*step+j]/step
    power+=values[i]**2
  }
  if(!n||power/n<.000036)return
  const diff=new Float32Array(limit+1)
  let sum=0
  for(let k=1;k<=limit;k++){
    let v=0
    for(let i=0;i<n-limit;i++)v+=(values[i]-values[i+k])**2
    sum+=v
    diff[k]=sum?k*v/sum:1
    const j=k-1
    if(j<rate/1400||diff[j]>.14||diff[j]>=diff[j-1]||diff[j]>diff[k])continue
    const period=j+.5*(diff[j-1]-diff[k])/(diff[j-1]+diff[k]-2*diff[j])
    return rate/period
  }
}
export function singleNotes(track){
  return track?.bars.flatMap((bar,index)=>{
    const events=bar.flat()
    return events.filter(e=>!e.tie&&Object.keys(e.notes).length===1&&
      !events.some(x=>x!==e&&Object.keys(x.notes).length&&x.at<e.at+e.len-1e-6&&e.at<x.at+x.len-1e-6))
      .sort((a,b)=>a.at-b.at).flatMap(e=>{
        const [key,n]=Object.entries(e.notes)[0]
        if(n.fx==='x')return []
        const midi=track.type==='piano'?+key:track.tuning[key-1]+track.capo+n.v
        return [{bar:index+1,midi,label:pitch(midi)+(track.type==='piano'?'':' · '+key+' 弦 '+n.v+' 品')}]
      })
  })||[]
}
export function instrument({info,microphone}){
  let doc,ctx,sequence=[],index=0,stream,midi,timer,generation=0,touched,keys=[]
  const guitar={tuning:[64,59,55,50,45,40],capo:0,type:'electric'}
  const track=()=>doc?.tracks[+$('labPart').value]||($('labPart').value==='keys'?{type:'piano'}:guitar)
  function target(){
    const note=sequence[index]
    $('targetNote').textContent=note?(index+1)+' / '+sequence.length+' · 第 '+note.bar+' 小节 · '+note.label:
      sequence.length?'本轮完成':'自由试音'
    $('nextTarget').disabled=!note
    $('resetTargets').hidden=!sequence.length
    for(const k of keys)k.classList.toggle('wanted',k.midi===note?.midi)
  }
  function clear(){
    $('heard').textContent='—'
    $('cents').textContent='A4 = 440 Hz'
    $('needle').style.left='50%'
    for(const k of keys)k.classList.remove('sounding')
  }
  function input(value,cents,attack){
    $('heard').textContent=pitch(value)
    $('needle').style.left=50+cents+'%'
    $('cents').textContent=Math.abs(cents)<=5?'音准稳定':(cents>0?'偏高 +':'偏低 ')+cents+' 音分'
    for(const k of keys)k.classList.toggle('sounding',k.midi===value)
    if(!attack||!sequence[index])return
    if(value===sequence[index].midi&&Math.abs(cents)<=30){
      index++
      info('✓ '+pitch(value)+' 正确')
      target()
    }else info('听到 '+pitch(value)+'，目标 '+pitch(sequence[index].midi)+'，请重试')
  }
  function render(){
    const t=track()
    index=0;keys=[]
    sequence=singleNotes(t)
    const board=$('board'),piano=t.type==='piano'
    board.replaceChildren()
    board.style.gridTemplateColumns=piano?'repeat(88,minmax(32px,1fr))':'repeat(25,minmax(32px,1fr))'
    function add(midiNumber,css,title,text){
      const b=document.createElement('button')
      b.midi=midiNumber;b.textContent=text;b.title=title;b.className=css
      b.onclick=()=>{
        ctx??=new AudioContext()
        ctx.resume()
        sound(ctx,{type:'piano',volume:70},midiNumber,{v:0,fx:''},ctx.currentTime,.6)
        input(midiNumber,0,true)
        clearTimeout(touched);touched=setTimeout(clear,750)
      }
      keys.push(b);board.append(b)
    }
    if(piano)for(let n=21;n<=108;n++)add(n,'key'+(pitch(n).includes('#')?' black':''),pitch(n),pitch(n))
    else for(const [i,open] of t.tuning.entries())for(let f=0;f<=24;f++){
      const n=open+t.capo+f
      add(n,f?'':'nut',(i+1)+' 弦 '+f+' 品 · '+pitch(n),f||pitch(n))
    }
    $('tuneHelp').textContent=sequence.length?'黄色为目标音，绿色为输入音。逐个弹奏，重复音之间请短暂停音。只检查单音音高，跳过和弦、休止与延音。':'点击指板或琴键试音。打开含单音的可编辑谱可逐音跟练。麦克风只在开启后用于实时测音。'
    clear();target()
    board.scrollLeft=piano?880:0
  }
  function disconnect(){
    generation++
    clearTimeout(touched);clearInterval(timer)
    stream?.getTracks().forEach(t=>t.stop());stream=null
    if(midi){
      midi.onstatechange=null
      for(const port of midi.inputs.values()){port.onmidimessage=null;port.close().catch(()=>{})}
      midi=null
    }
    ctx?.close();ctx=null
    $('micOn').textContent='开启调音器'
    $('midiOn').textContent='连接 MIDI'
    clear()
  }
  $('micOn').onclick=async()=>{
    const enabled=!!stream
    disconnect();info('')
    if(enabled)return
    const current=generation
    try{
      ctx=new AudioContext()
      ctx.resume()
      const mic=await microphone()
      if(current!==generation){mic.getTracks().forEach(t=>t.stop());return}
      stream=mic
      stream.getAudioTracks()[0].onended=()=>{if(current===generation){disconnect();info('输入设备已断开')}}
      $('micOn').textContent='关闭调音器'
      const analyser=ctx.createAnalyser()
      analyser.fftSize=4096
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data=new Float32Array(analyser.fftSize)
      let last,count=0,played,silence=0
      timer=setInterval(()=>{
        analyser.getFloatTimeDomainData(data)
        const hz=fundamental(data,ctx.sampleRate)
        if(!hz){
          if(++silence===2){played=last=null;clear()}
          return
        }
        silence=0
        const exact=69+12*Math.log2(hz/440),key=Math.round(exact)
        count=key===last?count+1:1;last=key
        if(count>=2){
          const cents=Math.round(100*(exact-key))
          input(key,cents,key!==played)
          if(Math.abs(cents)<=30)played=key
        }
      },65)
    }catch(e){if(current===generation){disconnect();info(e.message)}}
  }
  $('midiOn').onclick=async()=>{
    const enabled=!!midi
    disconnect();info('')
    if(enabled)return
    if(!navigator.requestMIDIAccess)return info('此浏览器没有 MIDI 输入，可用桌面 Chrome 或手动试音')
    const current=generation
    try{
      const access=await navigator.requestMIDIAccess({sysex:false})
      if(current!==generation)return
      midi=access
      $('midiOn').textContent='断开 MIDI'
      function connect(){
        if(generation!==current)return
        const ports=[...access.inputs.values()].filter(p=>p.state==='connected')
        info(ports.length?'已连接 '+ports.map(p=>p.name).join('、'):'等待连接 MIDI 输入设备')
        for(const p of ports)p.onmidimessage=({data:[status,n,v]})=>{
          if(current===generation&&(status&240)===144&&v>0){
            input(n,0,true)
            clearTimeout(touched);touched=setTimeout(clear,700)
          }
        }
      }
      access.onstatechange=connect
      connect()
    }catch{if(current===generation)info('MIDI 未授权或不可用，可用手动试音')}
  }
  $('nextTarget').onclick=()=>{index++;target()}
  $('resetTargets').onclick=()=>{index=0;target();info('')}
  $('labPart').onchange=render
  return {disconnect,open(score){
    doc=score
    $('labPart').replaceChildren(...(doc?.tracks.map((t,i)=>new Option(t.name,i))||[]),new Option('标准吉他','guitar'),new Option('钢琴','keys'))
    render()
  }}
}
