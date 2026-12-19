import {musicXML} from './exchange.js'
import {synth,wav} from './soundfont.js'
import {slots,ticks,end,triplet,toggleTriplet,swingOffsets,meter,meters,size,measure} from './rhythm.js'
import {effects,tones,tone,pitch,midi,part,validate,retune,toScore,sound} from './notation.js'
const $=id=>document.getElementById(id)
const clone=structuredClone
const names={piano:'钢琴',electric:'电吉他',acoustic:'木吉他'}
export function editor({a,api,doc,omr,url,commit,toast,bookName,combine,beforePlay,editing,loopBars,seek,modeChanged}){
  let s=clone(doc),track=0,bar=0,hand=0,slot=0,row=0,octave=4,lastDigits='',lastTime=0
  let session=0,clipboard,context,frame,timer,playing=false
  const undo=[],redo=[],events=new AbortController()
  const bind=(id,fn,event='click')=>$(id).addEventListener(event,fn,{signal:events.signal})
  let proofOpen=!!omr,sourceImage,loadedSegment
  function proof(){
    const side=$('proof')
    $('proofToggle').hidden=!omr
    side.hidden=!proofOpen
    if(side.hidden)return
    const item=s.review?.[bar]
    const segment=omr.segments[item?.segment]
    const pending=s.review.filter(x=>x&&!x.checked).length
    $('proofPage').textContent=segment?'第 '+segment.number+' 页 · 小节 '+(bar+1):'手动插入的小节'
    $('proofCheck').hidden=!editing||!item
    $('proofCheck').textContent=item?.checked?'重新标为待核对':'本小节已核对'
    $('proofNext').disabled=!pending
    $('proofHint').textContent=item&&!item.checked?
      [segment.rhythm?'五线谱节奏推断，请检查起音和时值':'时值为占位，请检查节奏、弦品和技巧',...segment.warnings].join(' · '):item?'已核对':'无对应原图'
    const inferred=omr.segments.filter(m=>m.rhythm).length
    $('proofStatus').textContent=[(inferred?'五线谱推断节奏 '+inferred+' / '+omr.segments.length+' 小节。':'')+'待核对 '+pending+' 小节。橙色竖线标记不确定的数字，绿色表示当前输入位置。',...omr.issues].join('\n')
    const canvas=$('proofImage')
    canvas.hidden=!segment
    if(!segment)return
    if(loadedSegment!==segment){
      loadedSegment=segment
      sourceImage=new Image()
      canvas.width=1;canvas.height=1
      sourceImage.onload=()=>{if(!events.signal.aborted)proof()}
      sourceImage.src=url(segment.file)
    }
    if(!sourceImage.naturalWidth)return
    canvas.width=sourceImage.naturalWidth
    canvas.height=sourceImage.naturalHeight
    const ctx=canvas.getContext('2d')
    ctx.drawImage(sourceImage,0,0)
    const w=Math.max(3,canvas.width*.012)
    for(const pt of item.points){
      if(pt.at!==slot&&(!pt.unsure||item.checked))continue
      ctx.fillStyle=pt.at===slot?'#00976855':'#ffa40062'
      ctx.fillRect(pt.x*canvas.width-w/2,0,w,canvas.height)
    }
  }
  bind('proofToggle',()=>{proofOpen=!proofOpen;proof()})
  bind('proofImage',e=>{
    const x=e.offsetX/e.currentTarget.clientWidth
    const nearest=s.review[bar].points.slice().sort((a,b)=>Math.abs(x-a.x)-Math.abs(x-b.x))[0]
    if(nearest)select(bar,nearest.at,row)
  })
  bind('proofCheck',()=>{
    if(editing)change(()=>s.review[bar].checked=!s.review[bar].checked)
  })
  bind('proofNext',()=>{
    for(let i=1;i<=s.review.length;i++){
      const next=(bar+i)%s.review.length
      if(s.review[next]&&!s.review[next].checked){select(next,0,row);break}
    }
  })
  const current=()=>s.tracks[track]
  const positions=(voices,b=bar)=>slots(voices,size(s,b))
  const piano=()=>current().type==='piano'
  const voice=()=>current().bars[bar][hand]
  const here=()=>voice().find(e=>e.at===slot)
  const cursor=()=>({track,bar,hand,slot,row})
  const snapshot=()=>({s:clone(s),...cursor()})
  const matrix=$('matrix')
  const marker=document.createElement('div')
  marker.id='playNote'
  let lastBox
  function highlight(index,tick){
    const bounds=api.renderer.boundsLookup
    if(!bounds?.isFinished)return
    const beats=api.score.tracks[track].staves[hand%2].bars[index]?.voices[Math.floor(hand/2)]?.beats
    const beat=beats?.findLast(b=>b.displayStart<=tick*240)
    if(!beat)return
    const box=bounds.findBeat(beat)?.realBounds
    if(!box)return
    const root=$('pages')
    const origin=root.firstElementChild.getBoundingClientRect()
    const viewport=root.getBoundingClientRect()
    if(marker.isConnected&&lastBox===box&&marker.dataset.bar===String(index))return
    lastBox=box
    marker.dataset.bar=index
    root.append(marker)
    const y=origin.top+box.y-viewport.top
    Object.assign(marker.style,{left:origin.left+box.x-viewport.left+root.scrollLeft+'px',
      top:y+root.scrollTop+'px',width:Math.max(6,box.w)+'px',height:box.h+'px'})
    if(y<0||y+box.h>root.clientHeight)root.scrollTop+=y-18
  }
  function stop(){
    session++
    marker.remove()
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    playing=false
    $('listen').textContent='▶ 试听'
    matrix.querySelectorAll('.playing').forEach(n=>n.classList.remove('playing'))
    if(context){context.close();context=null}
  }
  function audio(){
    if(!context)context=new AudioContext()
    context.resume()
    return context
  }
  function drawScore(){
    const score=toScore(a,s,$('tabView').selectedIndex)
    const visible=$('viewPart').selectedIndex?[track]:s.tracks.map((_,i)=>i)
    api.renderScore(score,visible)
    drawDiagrams()
  }
  function update(old){
    validate(s)
    if(JSON.stringify(old.s)===JSON.stringify(s)){drawGrid();return}
    drawScore()
    undo.push(old)
    if(undo.length>80)undo.shift()
    redo.length=0
    commit(clone(s))
    controls()
  }
  function restore(state){
    ;({s,track,bar,hand,slot,row}=state)
    controls();drawScore()
  }
  function change(fn){
    stop()
    const old=snapshot()
    try{
      fn()
      if(s.review?.[bar]&&old.bar===bar&&old.s.review?.length===s.review.length&&
        JSON.stringify(old.s.tracks[0].bars[bar])!==JSON.stringify(s.tracks[0].bars[bar]))s.review[bar].checked=false
      update(old)
    }
    catch(e){restore(old);toast(e.message)}
  }
  function step(from,to){
    if(!from.length)return
    stop()
    to.push(snapshot());restore(from.pop());commit(clone(s))
  }
  bind('undoNote',()=>step(undo,redo))
  bind('redoNote',()=>step(redo,undo))
  function write(key,number){
    const fx=piano()?'':$('tech').value
    const len=+$('lengthNote').value
    change(()=>{
      let e=here()
      if(!e){e={at:slot,len,notes:{}};voice().push(e);voice().sort((a,b)=>a.at-b.at)}
      e.notes[key]={v:number,fx}
    })
    const n=here()?.notes[key]
    if(n)sound(audio(),current(),key,n,context.currentTime,.55)
  }
  const fret=()=>{
    const f=$('number').valueAsNumber
    if(!Number.isInteger(f)||f<0||f>24){toast('品位范围为 0 到 24');return}
    write(row+1,f)
  }
  bind('number',fret,'change')
  bind('number',e=>{if(e.key==='Enter')matrix.focus()},'keydown')
  bind('stroke',()=>change(()=>here().stroke=$('stroke').selectedIndex),'change')
  bind('tech',()=>{
    const n=here()?.notes[row+1]
    if($('tech').value==='custom'){
      const input=prompt('输入 2 到 4 个推弦高度，用空格分隔。每单位为 ¼ 全音，范围 0 到 8。','0 4 0')
      if(!input||!/^[0-8](\s+[0-8]){1,3}$/.test(input.trim())){
        if(input!==null)toast('需要 2 到 4 个 0–8 的整数')
        drawGrid();return
      }
      selectFx('b ('+input.trim().split(/\s+/).join(' ')+')')
    }
    if(n)change(()=>n.fx=$('tech').value)
  },'change')
  bind('feel',()=>change(()=>s.swing=$('feel').selectedIndex===1),'change')
  bind('triplet',()=>change(()=>{
    const start=toggleTriplet(voice(),slot)
    if(track===0&&s.review?.[bar]){
      const pts=s.review[bar].points.filter(p=>p.at>=start&&p.at<start+4)
      const notes=voice().filter(e=>e.at>=start&&e.at<start+4&&Object.keys(e.notes).length)
      if(pts.length===notes.length)pts.forEach((pt,i)=>pt.at=notes[i].at)
    }
    slot=start
  }))
  bind('tie',()=>change(()=>{
    if(here().tie)delete here().tie
    else here().tie=true
  }))
  bind('lengthNote',()=>{
    const e=here()
    if(e)change(()=>e.len=+$('lengthNote').value)
  },'change')
  function erase(){
    if(!here())return
    change(()=>{
      const e=here()
      if(!piano())delete e.notes[row+1]
      if(piano()||!Object.keys(e.notes).length)eraseEmpty()
    })
  }
  bind('erase',erase)
  bind('silence',()=>change(()=>{
    if(here()){here().notes={};delete here().tie}
    else {voice().push({at:slot,len:+$('lengthNote').value,notes:{}});voice().sort((a,b)=>a.at-b.at)}
  }))
  function select(b,t,r){
    bar=b;row=r
    const v=current().bars[bar][piano()?r:0]
    t=Math.min(t,size(s,bar)-1)
    const hit=v.find(e=>e.at<=t&&end(e)>ticks(t))
    slot=triplet(hit)?hit.at:Math.floor(t);lastDigits=''
    if(piano())hand=row
    drawGrid()
    matrix.focus({preventScroll:true})
  }
  let rangeBuffer,baseMeta,drag
  api.beatMouseUp.on(beat=>{
    if(!editing&&drag!==undefined&&beat&&beat.voice.bar.index!==drag){
      const last=beat.voice.bar.index
      loopBars(Math.min(drag,last),Math.max(drag,last))
    }
    drag=undefined
  })
  bind('jumpSection',()=>{
    if(!$('jumpSection').value)return
    stop()
    const b=+$('jumpSection').value
    select(b,0,0);highlight(b,0)
    if(!editing)seek(b,0,true)
  },'change')
  function barValues(){
    const i=+$('barStart').value-1
    if(i<0||i>=current().bars.length)return
    const m=measure(s,i)
    $('barMeter').value=meter(s,i)
    $('barBpm').value=m.tempo||''
    $('pickup').disabled=i!==0
    $('pickup').value=m.pickup||''
    $('sectionLabel').value=m.section||''
    $('chordLabel').value=m.chord||''
    $('lyricLabel').value=m.lyrics||''
    $('repeatType').selectedIndex=m.repeatStart?1:m.repeatEnd||0
    $('ending').selectedIndex=m.ending||0
    $('keySig').selectedIndex=(m.key??0)+7
    $('dyn').selectedIndex=m.dynamic??5
    $('pedal').selectedIndex=m.pedal?1:0
    baseMeta={meter:meter(s,i),tempo:m.tempo||0}
  }
  bind('barSettings',()=>{
    $('barForm').reset()
    $('keySig').replaceChildren(...['C♭','G♭','D♭','A♭','E♭','B♭','F','C','G','D','A','E','B','F♯','C♯'].map(x=>new Option(x)))
    $('barMeter').replaceChildren(...meters.map(x=>new Option(x,x)))
    for(const id of ['repeatType','ending']){
      const el=$(id)
      for(let i=el.length;i<=8;i++)el.add(new Option(id==='ending'?'第 '+i+' 遍':'终点 · '+i+' 次'))
    }
    $('barStart').max=$('barEnd').max=current().bars.length
    $('barStart').value=$('barEnd').value=bar+1
    $('rangePaste').disabled=!rangeBuffer||rangeBuffer.type!==current().type
    barValues()
    $('barDialog').showModal()
  })
  bind('barClose',()=>$('barDialog').close())
  bind('barStart',barValues,'change')
  function range(){
    const start=+$('barStart').value-1,last=+$('barEnd').value
    if(!Number.isInteger(start)||!Number.isInteger(last)||start<0||last<=start||last>current().bars.length)throw Error('请选择有效的小节范围')
    return [start,last]
  }
  function finishRange(fn){
    $('barDialog').close()
    change(()=>{
      const [start,last]=range()
      fn(start,last)
      bar=start;slot=0
    })
  }
  bind('barForm',e=>{
    e.preventDefault()
    finishRange((start,last)=>{
      const priorPickup=measure(s,start).pickup||0
      s.measures??=Array(current().bars.length).fill(null)
      const shift=+$('barPitch').value
      for(let i=start;i<last;i++){
        const m=s.measures[i]??={}
        if(i===start||baseMeta.meter!==$('barMeter').value)m.meter=$('barMeter').value
        if(i===start||baseMeta.tempo!==+$('barBpm').value)m.tempo=+$('barBpm').value||undefined
        if(shift)for(const v of current().bars[i])for(const e of v){
          if(piano())e.notes=Object.fromEntries(Object.entries(e.notes).map(([k,n])=>[+k+shift,n]))
          else for(const n of Object.values(e.notes))if(n.fx!=='x')n.v+=shift
        }
        if(shift&&track===0&&s.review?.[i])s.review[i].checked=false
      }
      const r=$('repeatType').selectedIndex
      Object.assign(s.measures[start],{section:$('sectionLabel').value.trim(),chord:$('chordLabel').value.trim(),
        lyrics:$('lyricLabel').value.trim(),pickup:start?0:+$('pickup').value,
        key:$('keySig').selectedIndex-7,dynamic:$('dyn').selectedIndex,repeatStart:r===1,repeatEnd:r>=2?r:0,ending:$('ending').selectedIndex,pedal:!!$('pedal').selectedIndex})
      if(baseMeta.meter!==$('barMeter').value||priorPickup!==measure(s,start).pickup)s.layout=crypto.randomUUID()
    })
  },'submit')
  bind('rangeCopy',()=>{
    $('barDialog').close()
    try{
      const [start,last]=range()
      rangeBuffer={type:current().type,bars:clone(current().bars.slice(start,last))}
      toast('已复制 '+(last-start)+' 小节')
    }catch(e){toast(e.message)}
  })
  function replaceBars(start,list){
    if(start+list.length>current().bars.length)throw Error('目标范围超过谱尾，请先插入小节')
    current().bars.splice(start,list.length,...clone(list))
    if(!track)for(let i=start;i<start+list.length;i++)if(s.review?.[i])s.review[i].checked=false
  }
  bind('rangePaste',()=>finishRange(start=>replaceBars(start,rangeBuffer.bars)))
  bind('rangeMove',()=>{
    const target=prompt('目标起始小节（覆盖该范围原有音符，可撤销）')
    if(!target)return
    finishRange((start,last)=>{
      const to=+target-1
      if(to<0||!Number.isInteger(to))throw Error('无效目标')
      const list=current().bars.slice(start,last)
      replaceBars(start,list.map(()=>current().bars[0].map(()=>[])))
      replaceBars(to,list)
    })
  })
  api.beatMouseDown.on(beat=>{
    const b=beat.voice.bar,staff=b.staff
    if(!editing){drag=b.index;seek(b.index,beat.displayStart/(240*size(s,b.index)));return}
    const at=Math.min(size(s,b.index)-1,Math.max(0,beat.displayStart/240))
    switchTrack(staff.track.index)
    controls()
    const event=staff.track.staves.length===2?staff.index+beat.voice.index*2:6-(beat.notes[0]?.string||6)
    select(b.index,at,event)
  })
  bind('matrix',e=>{
    const key=e.key
    if((e.ctrlKey||e.metaKey)&&key.toLowerCase()==='z'){
      e.preventDefault();$(e.shiftKey?'redoNote':'undoNote').click();return
    }
    if(['Delete','Backspace'].includes(key)){e.preventDefault();erase();return}
    if(key.startsWith('Arrow')){
      e.preventDefault()
      const move=key==='ArrowLeft'?-1:key==='ArrowRight'?1:0
      let b=bar
      const list=positions([voice()])
      let at=list[list.indexOf(slot)+move]
      if(at===undefined&&current().bars[bar+move]){
        b+=move;at=positions([current().bars[b][hand]],b).at(move<0?-1:0)
      }
      select(b,at??slot,Math.min(piano()?current().bars[0].length-1:5,Math.max(0,row+(key==='ArrowUp'?-1:key==='ArrowDown'?1:0))))
    }
    if(!piano()&&/^[0-9]$/.test(key)){
      const now=performance.now()
      const digits=(now-lastTime<650?lastDigits:'')+key
      lastDigits=+digits>24||digits.length>2?key:digits
      lastTime=now
      write(row+1,+lastDigits)
    }
  },'keydown')
  const hands=['右手','左手','右手 Ⅱ','左手 Ⅱ']
  function selectFx(fx){
    const select=$('tech')
    if(![...select.options].some(o=>o.value===fx))select.add(new Option('推弦 '+fx.slice(2),fx))
    select.value=fx
  }
  function drawGrid(){
    proof()
    const t=current(),keyboard=piano()
    $('measure').value=bar
    $('prevMeasure').disabled=!bar
    $('nextMeasure').disabled=bar===t.bars.length-1
    $('hand').selectedIndex=hand
    $('hintNote').textContent=(keyboard?'点钢琴键增删音高':'选格后输入品位')+' · 第 '+(bar+1)+' 小节 / 第 '+(Math.floor(slot/4)+1)+' 拍'
    const e=here(),n=e?.notes[row+1]
    $('number').value=n?.v??''
    selectFx(n?.fx||'')
    $('stroke').disabled=!e||!Object.keys(e.notes).length
    $('stroke').selectedIndex=e?.stroke||0
    const tri=triplet(voice().find(x=>x.at<=slot&&end(x)>ticks(slot)))
    $('lengthNote').disabled=tri
    if(tri)$('lengthNote').value='tr'
    else if(e||$('lengthNote').value==='tr')$('lengthNote').value=e?.len||2
    $('triplet').textContent=tri?'解除三连音':'三连音'
    $('tie').disabled=!e||!Object.keys(e.notes).length
    $('tie').textContent=e?.tie?'断开延音':'延音线'
    const grid=positions(t.bars[bar])
    matrix.style.gridTemplateColumns='46px repeat('+grid.length+',minmax(26px,1fr))'
    matrix.classList.toggle('piano',keyboard)
    matrix.replaceChildren()
    const label=text=>{const x=document.createElement('small');x.textContent=text;matrix.append(x)}
    label(meter(s,bar))
    for(const i of grid)label(i%4?(Number.isInteger(i)?'·':'³'):i/4+1)
    for(let r=0;r<(keyboard?t.bars[bar].length:6);r++){
      const events=t.bars[bar][keyboard?r:0]
      label(keyboard?hands[r]:pitch(t.tuning[r]))
      for(const i of grid){
        const cell=document.createElement('button')
        cell.tabIndex=-1
        cell.dataset.slot=i
        cell.dataset.row=r
        cell.classList.toggle('beat',i%4===0)
        cell.classList.toggle('selected',r===row&&slot===i)
        if(omr&&track===0&&!s.review[bar]?.checked&&s.review[bar]?.points.some(p=>p.at===i&&p.strings?.includes(r+1)))cell.classList.add('unsure')
        const event=events.find(x=>x.at<=i&&end(x)>ticks(i))
        if(event){
          const keys=Object.keys(event.notes)
          const note=event.notes[r+1]
          if(keyboard||note||!keys.length){
            cell.classList.add('filled')
            cell.textContent=i!==event.at?'–':!keys.length?'休':keyboard?keys.map(k=>pitch(+k)).join(' '):note.fx==='x'?'×':note.v
            if(!keyboard&&i===event.at&&note?.fx==='sod')cell.textContent+='↘'
            if(!keyboard&&i===event.at&&note?.fx==='sl')cell.textContent+='滑'
            if(event.tie&&i===event.at)cell.textContent+='⌒'
            cell.title=keyboard?cell.textContent:note?effects[note.fx]||note.fx:'休止'
          }
        }
        cell.onclick=()=>select(bar,event?.at??i,r)
        matrix.append(cell)
      }
    }
    if(keyboard)drawKeys()
  }
  function drawKeys(){
    const root=$('pianoKeys')
    root.replaceChildren()
    function button(text,fn){
      const b=document.createElement('button');b.textContent=text;b.onclick=fn;root.append(b);return b
    }
    button('−',()=>{octave=Math.max(0,octave-1);drawKeys()})
    for(let n=(octave+1)*12;n<(octave+2)*12;n++){
      const k=button(pitch(n),()=>{
        if(here()?.notes[n])change(()=>{
          delete here().notes[n]
          if(!Object.keys(here().notes).length)eraseEmpty()
        })
        else write(n,0)
      })
      k.disabled=n<21||n>108
      k.className=here()?.notes[n]?'on':pitch(n).includes('#')?'black':''
    }
    button('＋',()=>{octave=Math.min(8,octave+1);drawKeys()})
  }
  function eraseEmpty(){
    if(triplet(here())){here().notes={};delete here().tie}
    else voice().splice(voice().indexOf(here()),1)
  }
  function controls(){
    $('editNotes').textContent=editing?'完成编辑':'编辑乐谱'
    $('entry').hidden=!editing
    for(const id of ['partSetup','addPart'])$(id).hidden=!editing
    $('feel').disabled=$('tempo').disabled=!editing
    $('feel').selectedIndex=s.swing?1:0
    $('tempo').value=s.tempo
    $('undoNote').disabled=!undo.length
    $('redoNote').disabled=!redo.length
    $('pasteMeasure').disabled=!clipboard||clipboard.type!==current().type
    $('delMeasure').disabled=current().bars.length<=1
    $('part').replaceChildren(...s.tracks.map((t,i)=>new Option((i+1)+' · '+t.name+(t.mute?' (静音)':''),i)))
    $('part').value=track
    const sections=(s.measures||[]).flatMap((m,i)=>m?.section?[new Option((i+1)+' · '+m.section,i)]:[])
    $('jumpSection').hidden=!sections.length
    $('jumpSection').replaceChildren(new Option('段落导航',''),...sections)
    $('measure').replaceChildren(...current().bars.map((b,i)=>new Option('第 '+(i+1)+' 小节',i)))
    for(const id of ['numLabel','tech','chords','stroke'])$(id).hidden=piano()
    $('secondVoice').hidden=!piano()||current().bars[0].length===4
    $('hand').replaceChildren(...hands.slice(0,current().bars[0].length).map(x=>new Option(x)))
    $('pianoKeys').hidden=$('hand').hidden=!piano()
    drawGrid()
  }
  bind('editNotes',()=>{stop();editing=!editing;modeChanged(editing);if(editing)beforePlay();controls()})
  bind('tempo',()=>change(()=>s.tempo=$('tempo').valueAsNumber),'change')
  function switchTrack(i){
    track=i;row=hand=slot=0;lastDigits=''
  }
  bind('part',()=>{stop();switchTrack(+$('part').value);controls();drawScore()},'change')
  bind('viewPart',()=>{stop();drawScore()},'change')
  bind('tabView',()=>{stop();drawScore()},'change')
  bind('measure',()=>select(+$('measure').value,0,row),'change')
  bind('prevMeasure',()=>select(bar-1,0,row))
  bind('nextMeasure',()=>select(bar+1,0,row))
  bind('secondVoice',()=>change(()=>{
    for(const b of current().bars)b.push([],[])
    row=hand=2;slot=0
  }))
  bind('hand',()=>select(bar,slot,$('hand').selectedIndex),'change')
  bind('addMeasure',()=>change(()=>{
    for(const t of s.tracks)t.bars.splice(bar+1,0,t.bars[0].map(()=>[]))
    s.review?.splice(bar+1,0,null)
    s.measures?.splice(bar+1,0,{meter:meter(s,bar),tempo:measure(s,bar).tempo})
    s.layout=crypto.randomUUID()
    bar++;slot=0
  }))
  bind('delMeasure',()=>{
    if(confirm('从所有音轨删除当前小节？'))change(()=>{
      for(const t of s.tracks)t.bars.splice(bar,1)
      s.review?.splice(bar,1)
      s.measures?.splice(bar,1)
      s.layout=crypto.randomUUID()
      bar=Math.min(bar,current().bars.length-1);slot=0
    })
  })
  bind('copyMeasure',()=>{clipboard={type:current().type,data:clone(current().bars[bar])};controls();toast('已复制当前音轨的小节')})
  bind('pasteMeasure',()=>change(()=>current().bars[bar]=clone(clipboard.data)))
  bind('keys',()=>alert('每格为十六分音符。选格后方向键移动，数字输入品位，Delete 删除，Ctrl / ⌘ + Z 撤销，加 Shift 重做。同一列的音同时发声，共用时值。空白自动补休止。钢琴点击琴键增删和弦音，删除键清除当前手的整列。'))
  $('tech').replaceChildren(...Object.entries(effects).map(([fx,name])=>new Option(name,fx)),new Option('自定义推弦…','custom'))
  bind('addPart',()=>combine((type,name,source)=>change(()=>{
    const t=source?clone(source):part(type,name,current().bars.length)
    t.name=name
    s.tracks.push(t)
    switchTrack(s.tracks.length-1)
  }),s))
  bind('partSetup',()=>{
    const t=current()
    $('tone').replaceChildren(...Object.entries(tones).map(([id,label])=>new Option(label,id)))
    $('tone').value=tone(t)
    $('pan').value=t.pan||0
    $('trackName').value=t.name
    $('volume').value=t.volume
    $('mutePart').checked=!!t.mute
    $('soloPart').checked=!!t.solo
    $('guitarSetup').hidden=piano()
    $('capo').value=t.capo
    $('tune').value=t.tuning.map(pitch).join(' ')
    $('retune').selectedIndex=0
    $('trackError').textContent=''
    $('dropPart').disabled=s.tracks.length===1
    $('trackDialog').showModal()
  })
  bind('dismissTrack',()=>$('trackDialog').close())
  bind('trackForm',e=>{
    e.preventDefault()
    const t=clone(current())
    try{
      t.name=$('trackName').value.trim();t.program=+$('tone').value;t.pan=+$('pan').value
      if(!t.name)throw Error('请填写声部名')
      t.mute=$('mutePart').checked;t.solo=$('soloPart').checked;t.volume=+$('volume').value
      if(!piano())retune(t,$('tune').value.trim().split(/\s+/).map(midi),+$('capo').value,$('retune').selectedIndex===1)
      validate({...s,tracks:[t]})
    }catch(err){$('trackError').textContent=err.message;return}
    change(()=>s.tracks[track]=t)
    $('trackDialog').close()
  },'submit')
  bind('dropPart',()=>{
    if(confirm('移除当前音轨？')){change(()=>{s.tracks.splice(track,1);switchTrack(0)});$('trackDialog').close()}
  })
  bind('chords',()=>{
    const code=prompt('从粗弦到细弦输入 6 个品位，x 表示不弹。示例为 C 大三和弦。','x 3 2 0 1 0')
    if(!code)return
    const frets=code.trim().toLowerCase().split(/\s+/).reverse()
    if(frets.length!==6||frets.some(f=>!/^([0-9]{1,2}|x)$/.test(f)))return toast('请用空格分隔六个品位')
    const notes={}
    frets.forEach((v,i)=>{if(v!=='x')notes[i+1]={v:+v,fx:''}})
    change(()=>{
      if(here())here().notes=notes
      else {voice().push({at:slot,len:+$('lengthNote').value,notes});voice().sort((a,b)=>a.at-b.at)}
    })
  })
  function drawDiagrams(){
    const root=$('diagrams')
    root.replaceChildren()
    if(piano())return
    current().bars.forEach(([events],i)=>{
      for(const e of events){
        if(Object.keys(e.notes).length<3)continue
        const fig=document.createElement('figure'),c=document.createElement('canvas')
        fig.textContent='第 '+(i+1)+' 小节 · 第 '+(e.at+1)+' 格'
        c.width=184;c.height=156
        const g=c.getContext('2d')
        g.fillStyle=g.strokeStyle='#185842';g.font='18px sans-serif';g.textAlign='center'
        const high=Math.max(...Object.values(e.notes).map(n=>n.v))
        const low=Math.max(1,Math.min(high-4,...Object.values(e.notes).filter(n=>n.v).map(n=>n.v)))
        const rows=Math.max(5,high-low+1)
        if(low>1)g.fillText(low,12,49)
        for(let j=0;j<=rows;j++)g.fillRect(32,32+j*120/rows,140,1)
        for(let j=0;j<6;j++){
          const n=e.notes[6-j],x=32+j*28
          g.fillRect(x,32,1,120)
          g.fillText(n?String(n.v):'×',x,21)
          if(n?.v){g.beginPath();g.arc(x,32+(n.v-low+.5)*120/rows,Math.min(9,55/rows),0,7);g.fill()}
        }
        fig.append(c);root.append(fig)
      }
    })
  }
  bind('listen',async()=>{
    if(playing)return stop()
    beforePlay()
    const ctx=audio(),token=++session
    playing=true
    $('listen').textContent='■ 停止'
    try{
      const plan=await synth(a,s,editing?bar:0)
      if(token!==session)return
      const start=ctx.currentTime+.08
      let queued=0,done=false,last=''
      function schedule(){
        if(token!==session)return
        while(!done&&start+queued<ctx.currentTime+.65){
          const samples=plan.render(300)
          if(!samples?.length){done=true;break}
          const buffer=ctx.createBuffer(2,samples.length/2,plan.rate)
          for(let c=0;c<2;c++){
            const data=buffer.getChannelData(c)
            for(let j=0;j<data.length;j++)data[j]=samples[j*2+c]
          }
          const node=ctx.createBufferSource()
          node.buffer=buffer;node.connect(ctx.destination)
          node.start(start+queued)
          queued+=buffer.duration
        }
        if(!done)timer=setTimeout(schedule,100)
      }
      function paint(){
        if(token!==session)return
        const elapsed=Math.max(0,ctx.currentTime-start)
        if(done&&elapsed>=queued)return stop()
        const time=elapsed+plan.offset
        const item=plan.bars.findLast(x=>x.start<=time)
        if(item){
          if(item.i!==bar){bar=item.i;slot=0;drawGrid()}
          let local=(time-item.start)/item.unit
          const base=Math.floor(local/4)*4
          if(s.swing&&swingOffsets(voice()).has(base*3+6)){
            const v=local-base
            local=base+(v<8/3?v*.75:2+(v-8/3)*1.5)
          }
          const tick=positions([voice()]).findLast(x=>x<=local)
          if(last!==bar+'-'+tick){
            highlight(bar,tick)
            matrix.querySelectorAll('button').forEach(n=>n.classList.toggle('playing',+n.dataset.slot===tick))
            last=bar+'-'+tick
          }
        }
        frame=requestAnimationFrame(paint)
      }
      schedule();paint()
    }catch(err){if(token===session){stop();toast(err.message)}}
  })
  bind('wavFile',async()=>{
    const button=$('wavFile')
    button.disabled=true
    try{
      const data=await wav(a,clone(s),n=>button.textContent='合成 '+n+'%')
      if(!events.signal.aborted)download(data,'.wav')
    }catch(err){$('exportDialog').close();toast(err.message)}
    finally{button.disabled=false;button.textContent='音频 WAV'}
  })
  bind('downloadScore',()=>$('exportDialog').showModal())
  bind('closeDownload',()=>$('exportDialog').close())
  function download(bytes,extension){
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
    link.download=bookName+extension;link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    $('exportDialog').close()
  }
  bind('nativeFile',()=>{
    const data=clone(s)
    delete data.review
    download(JSON.stringify(data),'.tabscore')
  })
  bind('xmlFile',()=>download(musicXML(s),'.musicxml'))
  bind('midiFile',()=>{
    const f=new a.midi.MidiFile()
    const handler=new a.midi.AlphaSynthMidiFileHandler(f,true)
    new a.midi.MidiFileGenerator(toScore(a,s),new a.Settings(),handler).generate()
    download(f.toBinary(),'.mid')
  })
  bind('gpFile',()=>download(new a.exporter.Gp7Exporter().export(toScore(a,s),new a.Settings()),'.gp'))
  bind('printScore',()=>window.print())
  $('viewPart').selectedIndex=$('tabView').selectedIndex=0
  $('lengthNote').value=4
  controls();drawScore()
  return {stop,follow(pos){
    if(playing||editing)return
    if(!pos){marker.remove();return}
    const [index,fraction]=pos
    let tick=fraction*size(s,index)
    if(s.swing){
      const base=Math.floor(tick/4)*4,v=tick-base
      if(swingOffsets(current().bars[index][hand]).has(base*3+6))tick=base+(v<8/3?v*.75:2+(v-8/3)*1.5)
    }
    highlight(index,tick)
  },destroy(){stop();events.abort();matrix.replaceChildren();$('pianoKeys').replaceChildren();$('diagrams').replaceChildren();$('composer').hidden=true}}
}
