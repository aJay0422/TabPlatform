import {size,measure,meter} from './rhythm.js'
const $=id=>document.getElementById(id)
const round=t=>Math.round(t*1000)/1000

// Half-wave energy flux sampled at 100 Hz. Only retain onset strength.
export function transients(samples,rate){
  const flux=new Float32Array(Math.floor(samples.length*100/rate))
  let prev=0
  for(let i=0;i<flux.length;i++){
    let energy=0
    for(let j=Math.floor(i*rate/100);j<Math.floor((i+1)*rate/100);j++)energy+=samples[j]**2
    energy=Math.sqrt(energy)
    flux[i]=Math.max(0,energy-prev)
    prev=energy
  }
  return flux
}
export function estimate(flux,start,end,hint){
  if(!flux)return
  const a=Math.max(0,Math.round(start*100)),b=Math.min(flux.length,Math.round(end*100))
  let best=0,lag=0
  for(let k=27;k<=100&&3*k<b-a;k++){
    let sum=0,x=0,y=0
    for(let j=a+k;j<b;j++){
      sum+=flux[j]*flux[j-k];x+=flux[j]**2;y+=flux[j-k]**2
    }
    const score=sum/Math.sqrt(x*y||1)/(1+.3*Math.abs(Math.log2(k*hint/6000)))
    if(score>best){best=score;lag=k}
  }
  if(best<.16)return
  return round(6000/lag)
}
export function interpolate(anchors,weights,flux){
  const entries=[...anchors].sort(([a],[b])=>a-b)
  const times=[]
  for(let i=1;i<entries.length;i++){
    const [lo,a]=entries[i-1],[hi,b]=entries[i]
    if(!Number.isFinite(a)||!Number.isFinite(b)||b-a<.08*(hi-lo))throw Error('各段起点需依次递增，每段至少 0.08 秒')
    const unit=(b-a)/weights.slice(lo,hi).reduce((a,b)=>a+b,0)
    times[lo]=round(a)
    let t=a
    for(let j=lo+1;j<hi;j++){
      t+=unit*weights[j-1]
      let aligned=t
      if(flux){
        const radius=Math.min(.09,unit*.18)
        let best=0
        for(let k=Math.ceil((t-radius)*100);k<=(t+radius)*100;k++){
          const score=flux[k]*(1-.6*Math.abs(k/100-t)/radius)
          if(score>best){best=score;aligned=k/100}
        }
      }
      times[j]=round(aligned)
    }
    times[hi]=round(b)
  }
  return times
}
export function validMap(page,id){
  const doc=page?.notation,map=page?.alignments?.[id]
  if(!map||!doc||map.layout!==doc.layout||!Array.isArray(map.times)||!Number.isInteger(map.first)||map.first<0||
    map.times.length<2||map.first+map.times.length-1>doc.tracks[0].bars.length||
    !map.times.every((n,i)=>Number.isFinite(n)&&n>=0&&(!i||n>map.times[i-1])))return null
  return map
}
export function locate(map,time){
  if(!map||time<map.times[0]||time>=map.times.at(-1))return
  const i=map.times.findLastIndex(t=>t<=time)
  return [map.first+i,(time-map.times[i])/(map.times[i+1]-map.times[i])]
}

export function clickAt(map,score,time){
  const pos=locate(map,time)
  if(!pos||!score)return
  const [i,fraction]=pos
  const unit=+meter(score,i).split('/')[1]
  const beat=Math.floor(fraction*size(score,i)*unit/16)
  return {id:i+'-'+beat,accent:beat===0}
}

export function alignment({player,trainer,save,revise,sync,toast}){
  const dlg=$('syncDialog')
  let media,items,score,page,anchors,times,first,weights,stored
  const info=t=>$('alignHint').textContent=t
  function syncedRange(){
    const from=$('alignFirst').valueAsNumber-1,to=$('alignLast').valueAsNumber
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<=from||to>items.length)return
    if(score){
      const map=validMap(page,media.id)
      if(map&&from>=map.first&&to<map.first+map.times.length)return [map.times[from-map.first],map.times[to-map.first]]
    }else{
      const list=items.slice(from,to).map(item=>item.mark)
      if(list.every((m,i)=>m.media===media.id&&m.b>m.a&&(!i||m.a>=list[i-1].b-.001)))return [list[0].a,list.at(-1).b]
    }
  }
  function loop(a,b){
    Object.assign(media,{a,b,loop:true})
    player.currentTime=a;sync();save()
  }
  $('alignRangeOnly').onclick=()=>{
    const range=syncedRange()
    if(!range||range[1]>player.duration+.001)return info('所选范围还没有连续、有效的同步时间')
    loop(...range)
    dlg.close()
    toast('已按原同步时间选段，点击播放或开始训练')
  }
  function preview(reset=false){
    const existing=syncedRange()
    $('alignRangeOnly').hidden=!existing
    if(existing)$('alignRangeOnly').textContent='循环已同步的 '+existing.map(t=>t.toFixed(2)).join(' – ')+' 秒'

    try{
      const a=$('alignA').valueAsNumber,b=$('alignB').valueAsNumber
      if(!(a>=0&&b>a&&b<=player.duration+.0001))throw Error('请检查伴奏起止秒数，终点不能超过伴奏时长')
      const from=$('alignFirst').valueAsNumber,to=$('alignLast').valueAsNumber
      if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||from>to||to>items.length)throw Error('请检查所选范围')
      if(first!==from-1||weights?.length!==to-from+1||reset){
        first=from-1
        weights=items.slice(first,to).map(item=>item.weight||item.mark?.bars||1)
        anchors=new Map()
      }
      anchors.set(0,a);anchors.set(weights.length,b)
      times=interpolate(anchors,weights,$('alignSnap').checked?trainer.flux():null)
      if(times.some((t,i)=>i&&t<=times[i-1]))throw Error('区间太短，请调整起点或终点')
      const scroll=$('alignRows').scrollTop
      $('alignRows').replaceChildren(...weights.map((count,i)=>{
        const row=document.createElement('div'),name=document.createElement('span')
        name.textContent=items[first+i].name
        const width=document.createElement('input')
        width.type='number';width.min=1;width.max=128;width.value=count;width.title='这段包含几小节'
        width.onchange=()=>{
          weights[i]=width.checkValidity()&&width.value?+width.value:1
          preview()
        }
        const input=document.createElement('input')
        input.type='number';input.step=.001;input.min=0;input.value=times[i];input.title='起点（秒），修改后固定'
        input.disabled=!i
        input.onchange=()=>{anchors.set(i,input.valueAsNumber);preview()}
        if(anchors.has(i))input.className='pinned'
        const clear=document.createElement('button')
        clear.textContent='解除固定';clear.disabled=!i||!anchors.has(i)
        clear.onclick=()=>{anchors.delete(i);preview()}
        const play=document.createElement('button')
        play.textContent='试听'
        play.onclick=()=>{
          const audio=$('alignPlayer')
          audio.currentTime=times[i];audio.play().catch(e=>info(e.message))
        }
        const mark=document.createElement('button')
        mark.textContent='取试听位置'
        mark.onclick=()=>{
          const t=round($('alignPlayer').currentTime)
          if(!i)$('alignA').value=t
          anchors.set(i,t);preview()
        }
        row.append(name)
        if(!score)row.append(width)
        row.append(input,clear,play,mark)
        return row
      }))
      $('alignRows').scrollTop=scroll
      $('alignSave').disabled=false
      info('预计 '+weights.length+(score?' 小节':' 段')+' · '+a+' – '+b+' 秒。修改中间起点可固定该处，其余位置自动重算。')
    }catch(e){$('alignSave').disabled=true;info(e.message)}
  }
  for(const id of ['alignFirst','alignLast','alignA','alignB','alignSnap'])$(id).onchange=()=>preview()
  $('alignDetect').onclick=()=>{
    const bpm=estimate(trainer.flux(),+$('alignA').value,+$('alignB').value,+$('alignBpm').value||120)
    if(!bpm)return info('未检测到稳定节拍，请手动输入 BPM 或直接指定起止秒数')
    $('alignBpm').value=bpm
    info('估计 '+bpm+' BPM，请检查倍速或半速误判，确认后点「按 BPM 算终点」。')
  }
  $('alignCalc').onclick=()=>{
    const bpm=$('alignBpm').valueAsNumber
    if(!(bpm>=30&&bpm<=300))return info('速度应为 30–300 BPM')
    const end=+$('alignA').value+weights.reduce((a,b)=>a+b,0)*240/bpm
    $('alignB').value=round(end)
    anchors.clear()
    preview()
  }
  $('alignCurrent').onclick=()=>{
    $('alignA').value=round($('alignPlayer').currentTime)
    preview()
  }
  $('alignReset').onclick=()=>{
    $('alignA').value=media.a;$('alignB').value=media.b
    preview(true)
  }
  $('alignSave').onclick=()=>{
    preview()
    if($('alignSave').disabled)return
    if(score){
      if(stored&&!confirm('替换这份谱与当前伴奏的整组同步时间？可先取消并命名备份。'))return
      revise(list=>{
        list[0].alignments??={}
        list[0].alignments[media.id]={layout:page.notation.layout,first,times}
      })
    }else{
      if(items.slice(first,first+weights.length).some(item=>item.mark.media===media.id)&&
        !confirm('更新所选标注在当前伴奏中的时间？其他伴奏保留原时间。'))return
      revise(list=>{
        for(const [i,item] of items.slice(first,first+weights.length).entries()){
          const marks=list.find(p=>p.id===item.pid).marks
          let m=marks.find(m=>m.id===item.mark.id)
          if(m.media&&m.media!==media.id){
            m={...m,id:crypto.randomUUID(),origin:m.origin||m.id}
            marks.push(m)
          }
          Object.assign(m,{a:times[i],b:times[i+1],media:media.id,bars:weights[i]})
        }
      })
    }
    if($('alignLoop').checked)loop(times[0],times.at(-1))
    dlg.close()
    toast('已应用同步时间，播放伴奏即可跟谱')
  }
  $('alignClose').onclick=()=>dlg.close()
  dlg.onclose=()=>{
    const audio=$('alignPlayer')
    audio.pause();audio.removeAttribute('src');audio.load()
  }
  return (book,m)=>{
    if(!book||!m||!Number.isFinite(player.duration))return toast('请先打开谱本并加载本地伴奏')
    trainer.stop();player.pause()
    media=m
    const pages=book.revisions.at(-1)
    page=pages[0]
    score=page.notation
    if(!score&&book.kind!=='image')return toast('请先为外部谱创建可编辑副本')
    stored=page.alignments?.[media.id]
    const map=validMap(page,media.id)
    items=score?score.tracks[0].bars.map((_,i)=>({name:'第 '+(i+1)+' 小节',weight:size(score,i)/16*score.tempo/(measure(score,i).tempo||score.tempo)})):pages.flatMap((p,i)=>{
      const byId=new Map()
      for(const mark of p.marks){
        const id=mark.origin||mark.id
        if(!byId.has(id)||mark.media===media.id)byId.set(id,mark)
      }
      return [...byId.values()].map((mark,j)=>({pid:p.id,mark,name:'页 '+(i+1)+' · '+(mark.text||'段 '+(j+1))}))
    })
    if(!score&&items.some(item=>!item.mark.media||item.mark.media===media.id))items=items.filter(item=>!item.mark.media||item.mark.media===media.id)
    if(!items.length)return toast('先在图片谱上按演奏顺序框选段落')
    const reused=!score&&items[0].mark.media&&items[0].mark.media!==media.id
    $('alignScope').textContent=book.name+' · '+media.file.name+' · '+(score?'每行一小节':'按页序与框选顺序，填每段小节数')+(reused?' · 从其他伴奏复制框选区域':'')+(stored&&!map?' · 结构已变化，旧同步已停用':'')
    $('alignFirst').max=$('alignLast').max=items.length
    first=map?.first??0
    $('alignFirst').value=first+1
    $('alignLast').value=map?first+map.times.length-1:items.length
    $('alignRows').scrollTop=0
    $('alignA').value=map?.times[0]??media.a
    $('alignB').value=map?.times.at(-1)??media.b
    $('alignBpm').value=media.plan?.bpm||score?.tempo||120
    $('alignSnap').checked=$('alignLoop').checked=false
    $('alignDetect').disabled=$('alignSnap').disabled=!trainer.flux()
    $('alignPlayer').src=player.currentSrc
    weights=items.slice(first,+$('alignLast').value).map(item=>item.weight||item.mark?.bars||1)
    anchors=new Map(map?.times.map((t,i)=>[i,t]))
    $('alignHeading').textContent='段落'+(score?'':'　 /　 小节数')+'　 /　 起点（秒）'
    preview()
    dlg.showModal()
  }
}
