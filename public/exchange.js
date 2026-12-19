import {part,validate,tone} from './notation.js'
import {size,meter,meters,measure,ticks,triplet,end} from './rhythm.js'

const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const types={1:'16th',2:'eighth',3:'eighth',4:'quarter',6:'quarter',8:'half',12:'half',16:'whole'}
function spelled(midi,prefix=''){
  const step='CCDDEFFGGAAB'[midi%12],sharp=[1,3,6,8,10].includes(midi%12)
  const field=(name,v)=>'<'+prefix+name+'>'+v+'</'+prefix+name+'>'
  return field('step',step)+(sharp?field('alter',1):'')+field('octave',Math.floor(midi/12)-1)
}
function noteXml(e,t,voice,next){
  const piano=t.type==='piano'
  const staff=piano?voice%2+1:1
  const notes=Object.entries(e.notes)
  if(!notes.length)notes.push([0,null])
  return notes.map(([key,n],i)=>{
    let pitch='<rest/>',notation=''
    if(n){
      const midi=piano?+key:t.tuning[key-1]+t.capo+n.v
      pitch='<pitch>'+spelled(midi)+'</pitch>'
      if(!piano)notation='<technical><string>'+key+'</string><fret>'+n.v+'</fret></technical>'
    }
    const ties=[e.tie?'stop':'',next?.tie?'start':''].filter(Boolean)
    const tuplet=triplet(e)?'<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>':''
    return '<note>'+(i?'<chord/>':'')+pitch+'<duration>'+ticks(e.len)+'</duration>'+
      ties.map(type=>'<tie type="'+type+'"/>').join('')+'<voice>'+(voice+1)+'</voice>'+
      '<type>'+(types[e.len]||'eighth')+'</type>'+([3,6,12].includes(e.len)?'<dot/>':'')+tuplet+
      '<staff>'+staff+'</staff><notations>'+ties.map(type=>'<tied type="'+type+'"/>').join('')+notation+'</notations></note>'
  }).join('')
}
export function musicXML(s){
  validate(s)
  let xml='<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>'
  s.tracks.forEach((t,i)=>{
    const id='P'+(i+1)
    xml+='<score-part id="'+id+'"><part-name>'+esc(t.name)+'</part-name><score-instrument id="'+id+'I"><instrument-name>'+esc(t.name)+'</instrument-name></score-instrument><midi-instrument id="'+id+'I"><midi-program>'+(tone(t)+1)+'</midi-program></midi-instrument></score-part>'
  })
  xml+='</part-list>'
  s.tracks.forEach((t,index)=>{
    const piano=t.type==='piano'
    xml+='<part id="P'+(index+1)+'">'
    t.bars.forEach((bar,i)=>{
      const m=measure(s,i),[num,den]=meter(s,i).split('/'),length=ticks(size(s,i))
      xml+='<measure number="'+(i+1)+'"'+(m.pickup?' implicit="yes"':'')+'>'
      if(!i||meter(s,i)!==meter(s,i-1)||m.key!==measure(s,i-1).key){
        xml+='<attributes><divisions>12</divisions><key><fifths>'+(m.key||0)+'</fifths></key><time><beats>'+num+'</beats><beat-type>'+den+'</beat-type></time>'
        if(!i)xml+=piano?'<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>':'<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>'
        if(!i&&!piano)xml+='<staff-details><staff-lines>6</staff-lines>'+
          t.tuning.toReversed().map((n,k)=>'<staff-tuning line="'+(k+1)+'">'+spelled(n,'tuning-')+'</staff-tuning>').join('')+
          '<capo>'+t.capo+'</capo></staff-details>'
        xml+='</attributes>'
      }
      if(m.repeatStart||m.ending)xml+='<barline location="left">'+(m.ending?'<ending number="'+m.ending+'" type="start"/>':'')+(m.repeatStart?'<repeat direction="forward"/>':'')+'</barline>'
      for(const text of [m.section,m.chord,m.lyrics])if(text)xml+='<direction><direction-type><words>'+esc(text)+'</words></direction-type></direction>'
      if(!i||m.tempo!==measure(s,i-1).tempo||m.repeatStart||m.ending)xml+='<sound tempo="'+(m.tempo||s.tempo)+'"/>'
      bar.forEach((events,h)=>{
        if(h)xml+='<backup><duration>'+length+'</duration></backup>'
        let at=0
        function gap(until){
          while(at<until){
            const len=[16,8,4,2,1].find(v=>at+ticks(v)<=until)
            if(!len)throw Error('休止时值无法导出')
            xml+=noteXml({len,notes:{}},t,h)
            at+=ticks(len)
          }
        }
        for(const [j,e] of events.entries()){
          gap(ticks(e.at))
          xml+=noteXml(e,t,h,events[j+1]||t.bars[i+1]?.[h][0])
          at=end(e)
        }
        gap(length)
      })
      if(m.repeatEnd||m.ending)xml+='<barline location="right">'+(m.ending?'<ending number="'+m.ending+'" type="stop"/>':'')+(m.repeatEnd?'<repeat direction="backward" times="'+m.repeatEnd+'"/>':'')+'</barline>'
      xml+='</measure>'
    })
    xml+='</part>'
  })
  return xml+'</score-partwise>'
}

// SMF 0/1 with a PPQN clock. Keep the file as the original and make an editable piano reduction.
export function importMidi(bytes){
  const data=new DataView(bytes)
  let pos=0,limit=bytes.byteLength,events=0
  const ensure=(test,message='MIDI 文件结构不完整')=>{if(!test)throw Error(message)}
  const take=n=>{ensure(pos+n<=limit);pos+=n;return pos-n}
  const u8=()=>data.getUint8(take(1)),u16=()=>data.getUint16(take(2)),u32=()=>data.getUint32(take(4))
  function delta(){
    let num=0
    for(let i=0;i<4;i++){
      const n=u8();num=num*128+(n&127)
      if(n<128)return num
    }
    throw Error('MIDI 时间值无效')
  }
  ensure(u32()===0x4d546864&&u32()===6&&u16()<2,'仅支持标准 MIDI 0/1')
  const tracks=u16(),ppqn=u16()
  ensure(tracks>0&&tracks<=256&&ppqn>0&&ppqn<32768,'需要 PPQN 时间格式，最多 256 源轨')
  const notes=[],tempos=new Map(),signatures=new Map()
  const slot=t=>Math.round(t*4/ppqn)
  let last=0
  for(let i=0;i<tracks;i++){
    ensure(u32()===0x4d54726b)
    const length=u32()
    limit=pos+length
    ensure(limit<=bytes.byteLength)
    const active=new Map()
    let time=0,running=0
    while(pos<limit){
      ensure(++events<500000,'MIDI 事件过多')
      time+=delta()
      let code=u8()
      if(code<128){ensure(running);code=running;pos--}
      running=code<240?code:0
      if(code===255){
        const type=u8(),n=delta(),at=slot(time)
        if(type===81&&n===3)tempos.set(at,Math.round(60000000/(u8()*65536+u8()*256+u8())))
        else if(type===88&&n===4){signatures.set(at,u8()+'/'+2**u8());take(2)}
        else take(n)
      }else if(code===240||code===247)take(delta())
      else{
        ensure(code<240)
        const kind=code>>4,ch=code&15,key=u8(),v=kind===12||kind===13?0:u8()
        if(ch===9||kind!==8&&kind!==9)continue
        ensure(key>=21&&key<=108,'MIDI 超出 88 键范围')
        const id=128*ch+key
        if(kind===9&&v){
          ensure(!active.has(id),'同一 MIDI 通道中有重叠同音')
          active.set(id,slot(time))
        }else if(active.has(id)){
          const start=active.get(id),until=Math.max(slot(time),start+1)
          ensure(until<=24000&&notes.length<50000,'MIDI 时长或音符数超出限制')
          notes.push({key,start,until})
          active.delete(id)
          last=Math.max(last,until)
        }
      }
    }
    ensure(!active.size,'MIDI 音符缺失结束事件')
    limit=bytes.byteLength
  }
  ensure(notes.length,'未找到可导入的非鼓组音符')
  const tempo=tempos.get(0)||120,measures=[],starts=[]
  let bpm=tempo,signature='4/4'
  for(let at=0;at<last;){
    signature=signatures.get(at)||signature
    bpm=tempos.get(at)||bpm
    ensure(meters.includes(signature)&&bpm>=30&&bpm<=300&&starts.length<1000,'不支持该 MIDI 的拍号、速度或长度')
    starts.push(at);measures.push({meter:signature,tempo:bpm===tempo?undefined:bpm})
    at+=size({measures},measures.length-1)
  }
  for(const at of [...tempos.keys(),...signatures.keys()])ensure(at>=last||starts.includes(at),'暂不支持小节内部变速或变拍')
  const result=part('piano','MIDI · 钢琴',starts.length)
  const groups=new Map()
  for(const {key,start,until} of notes){
    const hand=key>=60?0:1,id=[start,until,hand].join()
    if(!groups.has(id))groups.set(id,{start,until,hand,notes:{}})
    groups.get(id).notes[key]={v:0,fx:''}
  }
  const free=[0,0,0,0]
  for(const group of [...groups.values()].sort((a,b)=>a.start-b.start||b.until-a.until)){
    let {start,until,hand}=group
    if(free[hand]>start)hand+=2
    ensure(free[hand]<=start,'同时发声的独立节奏超过每手两声部')
    if(hand>=2&&result.bars[0].length===2)for(const b of result.bars)b.push([],[])
    free[hand]=until
    let bar=starts.findLastIndex(n=>n<=start)
    while(start<until){
      const max=Math.min(until,starts[bar+1]??until)-start
      const len=[16,12,8,6,4,3,2,1].find(n=>n<=max)
      result.bars[bar][hand].push({at:start-starts[bar],len,notes:structuredClone(group.notes),tie:start!==group.start})
      start+=len
      if(start===starts[bar+1])bar++
    }
  }
  return validate({format:'TabScore/1',tempo,measures,tracks:[result]})
}
