import {fresh,midi,validate} from './notation.js'

const $=id=>document.getElementById(id)
const message=text=>$('scanStatus').textContent=text
function extract(canvas,rect){
  const [x,y,w,h]=rect
  const c=document.createElement('canvas')
  c.width=Math.round(w);c.height=Math.round(h)
  c.getContext('2d').drawImage(canvas,x,y,w,h,0,0,c.width,c.height)
  return c
}
function correct(canvas,angle){
  if(!angle)return canvas
  const c=document.createElement('canvas'),w=c.width=canvas.width,h=c.height=canvas.height
  const ctx=c.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h)
  ctx.translate(w/2,h/2);ctx.rotate(-angle*Math.PI/180)
  ctx.drawImage(canvas,-w/2,-h/2)
  return c
}
function png(canvas){
  return new Promise((ok,fail)=>canvas.toBlob(blob=>blob?ok(new File([blob],'tab.png',{type:'image/png'})):fail(Error('无法生成对照图'))))
}
function analyze(worker,bitmap,signal){
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(Error('已停止'))
    signal.addEventListener('abort',abort,{once:true})
    worker.onmessage=e=>{
      signal.removeEventListener('abort',abort)
      if(e.data.error)reject(Error(e.data.error))
      else resolve(e.data)
    }
    worker.onerror=()=>reject(Error('当前浏览器未能运行本地识别，请使用桌面 Chrome'))
    worker.postMessage(bitmap,[bitmap])
  })
}
let selection,source,active,controller
function point(e){
  const r=$('scanPreview').getBoundingClientRect()
  return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(v=>Math.max(0,Math.min(1,v)))
}
let start
$('scanRegion').onpointerdown=e=>{
  $('scanRegion').setPointerCapture(e.pointerId)
  start=point(e);selection=null
  $('scanBox').hidden=true
}
$('scanRegion').onpointermove=e=>{
  if(!start)return
  const [x,y]=point(e),[u,v]=start
  selection=[Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v)]
  $('scanBox').hidden=false
  const [left,top,width,height]=selection.map(n=>n*100+'%')
  Object.assign($('scanBox').style,{left,top,width,height})
}
$('scanRegion').onpointerup=$('scanRegion').onpointercancel=()=>{start=null}
$('scanRange').onchange=()=>{
  $('scanPick').hidden=$('scanRange').value!=='pick'
  $('scanArea').hidden=$('scanRange').value!=='area'
}
function busy(running){
  for(const n of $('scanForm').elements)n.disabled=running&&n.id!=='scanStop'
  $('scanStop').hidden=!running
}
$('scanStop').onclick=()=>controller?.abort()
$('scanDialog').oncancel=e=>{if(controller){e.preventDefault();controller.abort()}}
$('scanClose').onclick=()=>$('scanDialog').close()

async function pageCanvas(page,url){
  const img=new Image()
  img.src=url(page.preview||page.file)
  await img.decode()
  const [x,y,w,h]=page.crop||[0,0,1,1]
  const width=w*img.width,height=h*img.height
  const c=document.createElement('canvas'),factor=Math.min(1,2800/Math.max(width,height))
  c.width=(page.turn%2?height:width)*factor
  c.height=(page.turn%2?width:height)*factor
  const ctx=c.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
  ctx.translate(c.width/2,c.height/2)
  ctx.rotate(Math.PI/2*page.turn)
  ctx.scale(factor,factor)
  ctx.drawImage(img,x*img.width,y*img.height,width,height,-width/2,-height/2,width,height)
  return c
}
export {pageCanvas}

export function initScan({url,upload,finish}){
  $('scanForm').onsubmit=async e=>{
    e.preventDefault()
    const range=$('scanRange').value,all=source.revisions.at(-1)
    const indexes=range==='all'?all.map((_,i)=>i):range==='pick'?
      [...$('scanPick').querySelectorAll(':checked')].map(n=>+n.value):[active]
    if(!indexes.length)return message('请选择要识别的页面')
    if(range==='area'&&(!selection||selection[2]<.03||selection[3]<.03))return message('请先框选一块完整的六线谱')
    const tune=$('scanTune').value.trim().split(/\s+/).map(midi)
    if(tune.length!==6||!tune.every(n=>n>=21&&n<=91))return message('请填写六个有效音名，例如 E4 B3 G3 D3 A2 E2')
    const doc=fresh($('scanInstrument').value,$('scanInstrument').selectedOptions[0].text)
    doc.tempo=+$('scanTempo').value
    doc.swing=$('scanFeel').selectedIndex===1
    const combined=$('scanType').selectedIndex!==1
    const unit=+$('scanUnit').value
    const track=doc.tracks[0]
    Object.assign(track,{capo:+$('scanCapo').value,tuning:tune,bars:[]})
    doc.review=[]
    const report={engine:'TabLines/3',created:Date.now(),type:$('scanType').value,unit,segments:[],issues:[],pages:indexes.map(i=>i+1)}
    const seen=new Set()
    let worker
    controller=new AbortController()
    const {signal}=controller
    busy(true)
    try{
      worker=new Worker('/tab-worker.js')
      for(const index of indexes){
        if(signal.aborted)break
        const page=all[index],number=index+1
        message('正在识别第 '+number+' 页 · 已生成 '+doc.review.length+' 小节')
        try{
          let image=await pageCanvas(page,url)
          if(range==='area')image=extract(image,selection.map((n,i)=>n*(i%2?image.height:image.width)))
          const bitmap=await createImageBitmap(image)
          if(signal.aborted){bitmap.close();break}
          const result=await analyze(worker,bitmap,signal)
          if(!result.measures.some(m=>m.groups.length))throw Error(result.rows?'没有读到可用的品位数字':'未找到完整的六条弦线，请换清晰原图或框选谱行')
          const corrected=correct(image,result.angle)
          const signature=JSON.stringify([(page.preview||page.file).hash,page.crop,page.turn])
          if(seen.has(signature))report.issues.push('第 '+number+' 页与前页使用相同图片，请检查是否重复')
          seen.add(signature)
          for(const measure of result.measures){
            const {groups,warnings}=measure
            const rect=combined&&measure.staffRect||measure.rect
            if(combined)for(const group of groups){
              if(group.staffStep==null)continue
              const [key,n]=Object.entries(group.notes)[0]
              const midi=track.tuning[key-1]+track.capo+n.v
              // F5 on the top line = sounding F4. Allow enharmonic spellings.
              const step=38-(Math.floor(midi/12)*7+[0,0,1,1,2,3,3,4,4,5,5,6][midi%12])
              if(Math.abs(step-group.staffStep)>1){
                group.uncertain=true
                if(!group.strings.includes(+key))group.strings.push(+key)
                if(!warnings.includes('五线谱音高与弦品可能不符'))warnings.push('五线谱音高与弦品可能不符')
              }
            }
            const events=[]
            const onsets=[]
            if(combined&&measure.timing){
              for(const {at,len,k} of measure.timing){
                if(k===-1){
                  const prev=events.at(-1)??track.bars.at(-1)?.[0].at(-1)
                  if(!prev||!Object.keys(prev.notes).length||Math.round((prev.at+prev.len)*3)!==Math.round((at||16)*3)){
                    events.length=0;break
                  }
                  const notes=structuredClone(prev.notes)
                  for(const n of Object.values(notes))n.fx=''
                  events.push({at,len,notes,tie:true})
                }else{
                  if(k!=null)onsets[k]=at
                  events.push({at,len,notes:k==null?{}:groups[k].notes})
                }
              }
            }
            const rhythm=events.length>0
            if(rhythm){
              if(measure.continuation)warnings.push('额外符干按延音推断，请确认连线')
              if(measure.slashes)warnings.push('节奏斜线仅留拍位，未添加伴奏')
              if(measure.inferred)warnings.push('部分时值按整小节拍数推断')
            }else{
              if(combined)warnings.push(measure.staffRect?'节奏证据不足，已用占位时值':'未匹配五线谱，已用占位时值')
              if(groups.length*unit!==16)warnings.push('占位时值未填满或超过一小节')
            }
            const file=await upload(await png(extract(corrected,rect)))
            const segment=report.segments.length
            report.segments.push({number,rect,rhythm,angle:result.angle,file,source:page.file,sourceId:page.id,
              crop:page.crop,turn:page.turn,selection:range==='area'?selection:null,warnings})
            const count=rhythm?Math.max(groups.length,1):16/unit
            for(let k=0;k<Math.max(1,groups.length);k+=count){
              const chunk=groups.slice(k,k+count)
              track.bars.push([rhythm?events:chunk.map((g,i)=>({at:i*unit,len:unit,notes:g.notes}))])
              doc.review.push({segment,checked:false,points:chunk.map((g,i)=>({
                at:rhythm?onsets[i]:i*unit,x:(g.x-rect[0])/rect[2],unsure:g.uncertain,strings:g.strings
              }))})
            }
          }
        }catch(err){
          if(signal.aborted)break
          report.issues.push('第 '+number+' 页：'+err.message)
        }
      }
      if(signal.aborted)report.issues.push('已提前停止，仅保留已识别的内容。')
      if(!doc.review.length)return message(report.issues.join('\n')||'未生成草稿')
      message('正在保存校对图和新谱本…')
      await finish(source,validate(doc),report)
      $('scanDialog').close()
    }catch(err){message(err.message)}
    finally{worker?.terminate();controller=null;busy(false)}
  }
  return async (book,pageId)=>{
    source=book
    const all=source.revisions.at(-1)
    active=all.findIndex(p=>p.id===pageId)
    selection=start=null
    $('scanBox').hidden=true
    $('scanPick').replaceChildren()
    for(let i=0;i<all.length;i++){
      const label=document.createElement('label'),input=document.createElement('input')
      input.type='checkbox';input.value=i;input.checked=true
      label.append(input,'第 '+(i+1)+' 页')
      $('scanPick').append(label)
    }
    $('scanTempo').value=120
    $('scanFeel').selectedIndex=0
    $('scanRange').value='all'
    $('scanRange').options[1].text='当前页 · 第 '+(active+1)+' 页'
    $('scanRange').onchange()
    message('')
    const img=await pageCanvas(all[active],url)
    const preview=$('scanPreview')
    preview.width=img.width;preview.height=img.height
    preview.getContext('2d').drawImage(img,0,0)
    $('scanDialog').showModal()
  }
}
