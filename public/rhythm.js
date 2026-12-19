// Keep TabScore's sixteenth units. Each quarter spans 12 integral ticks.
export const meters=['2/4','3/4','4/4','5/4','6/8','7/8','9/8','12/8']
export const measure=(s,i)=>s.measures?.[i]||{}
export const meter=(s,i)=>measure(s,i).meter||'4/4'
export function size(s,i){
  const [n,d]=meter(s,i).split('/').map(Number)
  return measure(s,i).pickup||n*16/d
}
export const ticks=n=>Math.round(n*3)
export const lengths=[16,12,8,6,4,3,2,1,4/3]
export const triplet=e=>e?.len===4/3
export const end=e=>ticks(e.at)+ticks(e.len)
export function slots(voices,length=16){
  const positions=new Set()
  for(const voice of voices)for(let beat=0;beat<length*3;beat+=12){
    const step=voice.some(e=>ticks(e.at)===beat&&triplet(e))?4:3
    for(let j=beat;j<beat+12&&j<length*3;j+=step)positions.add(j/3)
  }
  return [...positions].sort((a,b)=>a-b)
}
export function checkRhythm(voice,previous,check,length=16,prior=16){
  let pos=0,last=previous?.at(-1)
  for(const e of voice){
    const start=ticks(e.at)
    check(lengths.includes(e.len)&&start/3===e.at&&start>=pos&&end(e)<=length*3)
    if(triplet(e)){
      check(start%4===0&&(start%12===0||pos===start&&triplet(last)))
    }else check(start%3===0)
    if(pos%3)check(start===pos&&triplet(e))
    check(e.tie===undefined||typeof e.tie==='boolean')
    if(e.tie){
      const keys=Object.keys(e.notes)
      if(!last||end(last)!==(start||prior*3)||!keys.length||Object.keys(last.notes).length!==keys.length||
        keys.some(k=>last.notes[k]?.v!==e.notes[k].v))throw Error('延音线需要紧接前一个同音或相同和弦')
    }
    last=e;pos=end(e)
  }
  check(pos%3===0)
}
export function toggleTriplet(voice,slot){
  const start=Math.floor(slot/4)*4
  const group=voice.filter(e=>e.at>=start&&e.at<start+4)
  const undo=triplet(group[0])
  if(group.length>3||group.some(e=>end(e)>3*start+12)||voice.some(e=>e.at<start&&end(e)>start*3))
    throw Error('请先调整跨拍音符或将本拍减至三个起音以内')
  const rest=voice.filter(e=>!group.includes(e))
  for(let i=0;i<3;i++){
    const e=group[i]||{notes:{}}
    if(undo&&!Object.keys(e.notes).length)continue
    e.at=undo?start+i:(start*3+i*4)/3
    e.len=undo?(i===2?2:1):4/3
    rest.push(e)
  }
  voice.splice(0,voice.length,...rest.sort((a,b)=>a.at-b.at))
  return start
}
export function swingOffsets(v){
  const offsets=new Set()
  for(let j=0;j<72;j+=12){
    const group=v.filter(e=>ticks(e.at)<j+12&&end(e)>j)
    if(group.every(e=>ticks(e.at)%6===0&&e.len===2)&&
      group.some(e=>ticks(e.at)===j+6||end(e)===j+6))offsets.add(j+6)
  }
  return offsets
}
// Swing pairs of eighths only. Written triplets and sixteenth subdivisions stay straight.
export function playback(s,t,first){
  const plan=[]
  for(let h=0;h<t.bars[0].length;h++){
    let prev,offset=0
    for(let i=first;i<t.bars.length;i++){
      const v=t.bars[i][h]

      const swing=s.swing?swingOffsets(v):new Set()
      const time=k=>offset+k+(swing.has(k)?2:0)
      for(const e of v){
        const at=time(ticks(e.at)),until=time(end(e))
        if(e.tie&&prev){prev.until=until;continue}
        const item={at,until,t,e}
        if(prev)prev.after=e
        plan.push(item);prev=item
      }
      offset+=size(s,i)*3
    }
  }
  return plan
}
