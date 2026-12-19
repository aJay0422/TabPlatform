import {checkRhythm,end,ticks,triplet,measure,meter,meters,size} from './rhythm.js'
export const tones={0:'原声钢琴',4:'电钢琴',24:'尼龙弦吉他',25:'钢弦木吉他',27:'清音电吉他',29:'过载电吉他',30:'失真电吉他',33:'电贝斯'}
export const tone=t=>t.program??({electric:27,acoustic:25,piano:0}[t.type])
export const effects={'':'普通','sl':'滑音至下一音','sod':'向下滑出','sou':'向上滑出','sib':'从低音滑入','sia':'从高音滑入','b (0 1)':'推弦 ¼','b (0 2)':'推弦 ½','b (4 4)':'预推弦','b (4 0)':'预推回落','b (0 4 0)':'推弦回落','b (0 4)':'推弦 1','h':'击弦 / 勾弦','v':'揉弦','pm':'闷音','lr':'延续','nh':'自然泛音','t':'点弦','x':'死音'}
export const bend=fx=>typeof fx==='string'&&/^b \([0-8]( [0-8]){1,3}\)$/.test(fx)
const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B']
export const pitch=n=>names[n%12]+(Math.floor(n/12)-1)
export function midi(name){
  const match=/^([A-G]#?)([0-8])$/.exec(name.toUpperCase())
  if(!match||!names.includes(match[1]))return NaN
  return (+match[2]+1)*12+names.indexOf(match[1])
}
export function empty(type){return type==='piano'?[[],[]]:[[]]}
export function part(type,name,count){
  return {type,name,volume:75,capo:0,tuning:[64,59,55,50,45,40],bars:Array.from({length:count},()=>empty(type))}
}
export function fresh(type,name){return {format:'TabScore/1',tempo:120,tracks:[part(type,name,1)]}}
const between=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b
export function validate(s){
  const check=ok=>{if(!ok)throw Error('谱本格式不正确，或音符重叠、超出小节或品位范围')}
  check(s.format==='TabScore/1'&&between(s.tempo,30,300)&&Array.isArray(s.tracks)&&between(s.tracks.length,1,32))
  check(s.swing===undefined||typeof s.swing==='boolean')
  check(!s.measures||Array.isArray(s.measures)&&s.measures.length===s.tracks[0].bars.length)
  let repeat=false
  for(const [i,m] of (s.measures||[]).entries()){
    if(m==null)continue
    check(typeof m==='object'&&!Array.isArray(m))
    check(meters.includes(meter(s,i))&&(!m.tempo||between(m.tempo,30,300)))
    for(const key of ['pedal','repeatStart'])check(m[key]==null||typeof m[key]==='boolean')
    check((m.key==null||between(m.key,-7,7))&&(m.dynamic==null||between(m.dynamic,0,7)))
    if(m.pickup)check(i===0&&between(m.pickup,1,23)&&m.pickup<size({measures:[{meter:m.meter}]},0))
    if(m.repeatStart){check(!repeat);repeat=true}
    if(m.repeatEnd){check(between(m.repeatEnd,2,8));repeat=false}
    if(m.ending)check(between(m.ending,1,8))
    for(const k of ['section','chord','lyrics'])if(m[k])check(typeof m[k]==='string'&&m[k].length<=120)
  }
  for(const t of s.tracks){
    check((t.pan==null||between(t.pan,-100,100))&&(t.program==null||Number.isInteger(t.program)&&Object.hasOwn(tones,t.program)))
    const piano=t.type==='piano'
    check(['electric','acoustic','piano'].includes(t.type)&&typeof t.name==='string'&&t.name.length<=70)
    check(between(t.volume,0,100)&&between(t.capo,0,12)&&t.tuning.length===6&&t.tuning.every(n=>between(n,21,91)))
    check(Array.isArray(t.bars)&&t.bars.length===s.tracks[0].bars.length&&between(t.bars.length,1,1000))
    for(const [i,b] of t.bars.entries()){
      check(Array.isArray(b)&&b.length===t.bars[0].length&&(piano?[2,4].includes(b.length):b.length===1))
      for(const [h,voice] of b.entries()){
        check(Array.isArray(voice))
        checkRhythm(voice,t.bars[i-1]?.[h],check,size(s,i),size(s,i-1))
        for(const e of voice){
          check(e.stroke==null||between(e.stroke,0,2))
          for(const [key,n] of Object.entries(e.notes)){
            check(String(+key)===key&&between(+key,piano?21:1,piano?108:6)&&between(n.v,0,24)&&typeof n.fx==='string'&&(Object.hasOwn(effects,n.fx)||bend(n.fx)))
          }
        }
      }
    }
  }
  return s
}
function bar(voice,piano,length){
  const out=[]
  let pos=0
  function rest(to){
    while(pos<to){
      const len=[16,8,4,2,1].find(l=>pos+l<=to)
      out.push('r.'+16/len)
      pos+=len
    }
  }
  for(const e of voice){
    rest(e.at)
    const duration=triplet(e)?'8{tu 3}':[3,6,12].includes(e.len)?24/e.len+'{d}':16/e.len
    const chord=Object.entries(e.notes).map(([key,n])=>{
      if(piano)return pitch(+key).toLowerCase()+(e.tie?'{-}':'')
      if(e.tie)return n.v+'.'+key+'{-}'
      return (n.fx==='x'?'x':n.v)+'.'+key+(n.fx==='t'?'{tt}':n.fx&&n.fx!=='x'?'{'+n.fx+'}':'')
    })
    out.push((chord.length?'('+chord.join(' ')+')':'r')+'.'+duration)
    pos=end(e)/3
  }
  rest(length)
  return out.join(' ')
}
export function toScore(a,s,view=0){
  validate(s)
  const tex=['\\tempo '+s.tempo+' .']
  for(const [i,t] of s.tracks.entries()){
    const piano=t.type==='piano'
    tex.push('\\track "Part '+(i+1)+'" \\instrument '+tone(t))
    for(let h=0;h<(piano?2:1);h++){
      if(piano)tex.push('\\staff{score} \\tuning piano \\clef '+(h?'F4':'G2'))
      else tex.push('\\staff{'+['score tabs','tabs','score'][view]+'} \\capo '+t.capo+' \\tuning '+t.tuning.map(pitch).join(' '))
      const multi=t.bars[0].length===4
      for(const voice of multi?[h,h+2]:[h]){
        if(multi)tex.push('\\voice')
        tex.push(t.bars.map((b,j)=>(!j||meter(s,j)!==meter(s,j-1)?'\\ts '+meter(s,j).replace('/',' ')+' ':'')+bar(b[voice],piano,size(s,j))).join(' | ')+' |')
      }
    }
  }
  const score=a.importer.ScoreLoader.loadAlphaTex(tex.join(' '))
  if(s.swing)for(const m of score.masterBars)m.tripletFeel=a.model.TripletFeel.Triplet8th
  let tempo=s.tempo
  for(const [i,b] of score.masterBars.entries()){
    const m=measure(s,i),bpm=m.tempo||s.tempo
    if(bpm!==tempo||m.repeatStart||m.ending){
      b.tempoAutomations.length=0
      b.tempoAutomations.push(a.model.Automation.buildTempoAutomation(false,0,bpm,2))
      tempo=bpm
    }
    if(m.section)b.section=Object.assign(new a.model.Section(),{text:m.section})
    if(m.pickup)b.isAnacrusis=true
    if(m.repeatStart)b.isRepeatStart=true
    if(m.repeatEnd)b.repeatCount=m.repeatEnd
    if(m.ending)b.alternateEndings=1<<(m.ending-1)
  }
  score.rebuildRepeatGroups()
  score.tracks.forEach((t,i)=>{
    const src=s.tracks[i]
    t.name=src.name;t.shortName=t.name.slice(0,8)
    Object.assign(t.playbackInfo,{volume:Math.round(src.volume*.15),balance:Math.round(8+(src.pan||0)*.07),isMute:!!src.mute,isSolo:!!src.solo})
    for(const [j,b] of t.staves[0].bars.entries()){
      const m=measure(s,j),beat=b.voices[0].beats[0]
      for(const [h,staff] of t.staves.entries()){
        const bar=staff.bars[j]
        bar.keySignature=m.key??0
        for(const [v,voice] of bar.voices.entries())for(const event of voice.beats){
          const original=src.bars[j][h+2*v]?.find(e=>ticks(e.at)===event.displayStart/80)
          if(original?.stroke)event.pickStroke=original.stroke
          if(m.dynamic!=null){
            event.dynamics=m.dynamic
            for(const n of event.notes)n.dynamics=m.dynamic
          }
        }
      }
      if(m.chord)beat.text=m.chord
      if(m.lyrics)beat.lyrics=[m.lyrics]
      if(src.type==='piano'&&m.pedal){
        for(const pedalType of [0,2])b.sustainPedals.push(Object.assign(new a.model.SustainPedalMarker(),{bar:b,pedalType,ratioPosition:pedalType?.98:0}))
      }
    }
  })
  return score
}
export function retune(track,tuning,capo,keepPitch){
  if(keepPitch)for(const b of track.bars)for(const e of b[0])for(const [k,n] of Object.entries(e.notes)){
    n.v+=track.tuning[k-1]+track.capo-tuning[k-1]-capo
    if(!between(n.v,0,24))throw Error(k+' 弦无法保留原音高。请换调弦或选择保留指法。')
  }
  track.tuning=tuning
  track.capo=capo
}
export function sound(ctx,t,key,n,start,duration,next){
  const piano=t.type==='piano'
  const value=piano?+key:t.tuning[key-1]+t.capo+n.v
  const hz=440*2**((value-69)/12)
  const osc=ctx.createOscillator(),gain=ctx.createGain()
  const len=Math.max(.03,n.fx==='x'?.05:n.fx==='pm'?duration*.45:duration*.97)
  osc.type=piano?'sine':t.type==='electric'?'sawtooth':'triangle'
  osc.frequency.setValueAtTime(hz,start)
  if(bend(n.fx)){
    const points=n.fx.match(/[0-8]/g)
    points.forEach((p,i)=>osc.frequency.exponentialRampToValueAtTime(hz*2**(+p/24),start+len*.8*i/(points.length-1)))
  }
  if(n.fx==='sl'&&next)osc.frequency.exponentialRampToValueAtTime(hz*2**((next.v-n.v)/12),start+len)
  if(n.fx==='sod')osc.frequency.exponentialRampToValueAtTime(hz*2**(-5/12),start+len)
  gain.gain.setValueAtTime(0,start)
  gain.gain.linearRampToValueAtTime(t.volume*.0009,start+.009)
  gain.gain.exponentialRampToValueAtTime(.00001,start+len)
  osc.connect(gain).connect(ctx.destination)
  osc.start(start);osc.stop(start+len+.01)
}

// Only import representable meters and note values.
export function fromScore(score){
  const fail=reason=>{throw Error(reason+'，已保留原谱供查看')}
  const measures=score.masterBars.map(m=>{
    const signature=m.timeSignatureNumerator+'/'+m.timeSignatureDenominator
    if(!meters.includes(signature))fail('暂不支持 '+signature)
    return {meter:signature,section:m.section?.text,repeatStart:m.isRepeatStart,repeatEnd:m.repeatCount||0,
      ending:m.alternateEndings?Math.log2(m.alternateEndings)+1:0,pickup:m.isAnacrusis?m.calculateDuration()/240:0}
  })
  let bpm=score.tempo
  for(const [i,m] of score.masterBars.entries()){
    bpm=m.tempoAutomations[0]?.value||bpm
    if(bpm!==score.tempo)measures[i].tempo=bpm
  }
  const tracks=score.tracks.map(source=>{
    const pg=source.playbackInfo.program
    const piano=source.staves.length===2&&source.staves.every(staff=>!staff.isPercussion&&(!staff.tuning.length||pg<8))
    if(!piano&&(source.staves.length!==1||source.staves[0].tuning.length!==6||source.staves[0].isPercussion))fail('需要六弦吉他或双行钢琴谱')
    const t=part(piano?'piano':pg<27?'acoustic':'electric',source.name||'声部',score.masterBars.length)
    if(Object.hasOwn(tones,pg))t.program=pg
    const info=source.playbackInfo
    Object.assign(t,{volume:Math.min(100,Math.round(info.volume/.15)),pan:Math.max(-100,Math.min(100,Math.round((info.balance-8)/.07))),mute:!!info.isMute,solo:!!info.isSolo})
    const multi=piano&&source.staves.some(st=>st.bars.some(b=>b.voices.length>1))
    if(multi)for(const b of t.bars)b.push([],[])
    if(!piano){
      t.capo=source.staves[0].capo
      t.tuning=[...source.staves[0].tuning]
    }
    source.staves.forEach((staff,h)=>staff.bars.forEach((bar,i)=>{
      if(bar.voices.slice(piano?2:1).some(v=>v.beats.some(b=>b.notes.length)))fail('声部数超出支持范围')
      const first=bar.voices[0].beats[0]
      if(bar.keySignature)measures[i].key??=bar.keySignature
      if(first?.dynamics>=0&&first.dynamics<=7)measures[i].dynamic??=first.dynamics
      if(first?.text)measures[i].chord??=first.text
      if(first?.lyrics?.[0])measures[i].lyrics??=first.lyrics[0]
      if(piano&&bar.sustainPedals.length)measures[i].pedal=true
      for(const [layer,voice] of bar.voices.slice(0,piano?2:1).entries())for(const b of voice.beats){
        if(!b.notes.length&&!b.hasTuplet)continue
        const at=b.displayStart/240,len=b.displayDuration/240
        if(b.graceType||b.notes.some(n=>n.isTieDestination)&&!b.notes.every(n=>n.isTieDestination)||b.hasTuplet&&len!==4/3)fail('含不支持的时值、装饰音或延音线')
        const notes={}
        for(const n of b.notes){
          const key=piano?n.realValue:7-n.string
          if(notes[key])fail('同一位置有重复音符')
          const points=n.bendPoints?.map(p=>p.value)||[]
          if(points.length===4&&points[1]===points[2])points.splice(2,1)
          const curve='b ('+points.join(' ')+')'
          const fx=n.isDead?'x':bend(curve)?curve:n.slideInType===1?'sib':n.slideInType===2?'sia':
            n.slideOutType===4?'sod':n.slideOutType===3?'sou':n.slideOutType?'sl':n.isPalmMute?'pm':
            n.isHammerPullOrigin?'h':n.vibrato?'v':b.tap?'t':n.isLetRing?'lr':n.harmonicType===1?'nh':''
          notes[key]={v:piano?0:n.fret,fx:piano?'':fx}
        }
        t.bars[i][h+layer*2].push({at,len,notes,...(b.pickStroke?{stroke:b.pickStroke}:{}),...(b.notes[0]?.isTieDestination?{tie:true}:{})})
      }
    }))
    return t
  })
  return validate({format:'TabScore/1',tempo:score.tempo,tracks,measures,swing:score.masterBars.every(m=>m.tripletFeel===2)})
}
