const $=id=>document.getElementById(id)
const split=s=>(s||'').split(/[,，、]/).map(x=>x.trim()).filter(Boolean)
const todaySeconds=s=>s.media.reduce((sum,m)=>sum+(m.daily?.[day()]||0),0)
export const day=()=>new Date().toLocaleDateString('sv-SE')
export function credit(m,seconds){
  if(!(seconds>0))return
  m.seconds=(m.seconds||0)+seconds
  m.daily??={}
  const d=day()
  m.daily[d]=(m.daily[d]||0)+seconds
}
function options(id,all,title){
  const select=$(id),old=select.value
  select.replaceChildren(new Option(title,''),...[...new Set(all)].sort().map(s=>new Option(s,s)))
  if(all.includes(old))select.value=old
}
export function collection(songs){
  options('folderFilter',songs.flatMap(s=>s.folder?s.folder.split('/').map((_,i)=>s.folder.split('/').slice(0,i+1).join('/')):[]),'全部文件夹')
  options('playlistFilter',songs.flatMap(s=>split(s.playlists)),'全部歌单')
  const goals=songs.filter(s=>+s.goal>0)
  const total=songs.reduce((sum,s)=>sum+todaySeconds(s),0)
  const done=goals.filter(s=>todaySeconds(s)>=60*s.goal).length
  $('stats').textContent='今日练习  '+Math.floor(total/60)+' 分 '+Math.floor(total%60)+' 秒　　 每日目标  '+done+' / '+goals.length+' 首达成'
  const folder=$('folderFilter').value,list=$('playlistFilter').value
  return s=>(!folder||s.folder===folder||s.folder?.startsWith(folder+'/'))&&(!list||split(s.playlists).includes(list))
}
export const goalText=s=>+s.goal?' · 今日 '+Math.floor(todaySeconds(s)/60)+' / '+s.goal+' 分':''
export function workspace({player,songs,request,current,save,toast}){
  const root=document.documentElement
  function pref(id,cls,label,on){
    const render=()=>{
      const value=localStorage.getItem(cls)==='1'
      root.classList.toggle(cls,value)
      $(id).textContent=value?on:label
      $(id).setAttribute('aria-pressed',String(value))
    }
    $(id).onclick=()=>{localStorage.setItem(cls,root.classList.contains(cls)?'0':'1');render()}
    render()
  }
  pref('theme','night','◐　深色模式','◑　浅色模式')
  pref('rail','compact','☰','☰')
  pref('foldWave','folded','收起波形','展开波形')
  $('archiveClose').onclick=()=>$('archiveDialog').close()
  async function storage(){
    const s=await request('/storage')
    $('snapshots').replaceChildren(...s.days.map(day=>{
      const a=document.createElement('a');a.textContent=day;a.href='/export?day='+day;return a
    }))
    if(!s.days.length)$('snapshots').textContent='尚无快照'
    $('unused').textContent='仅统计超过 7 天且未被曲库、快照或分轨任务引用的素材。找到 '+s.unused+' 个，共 '+(s.bytes/1048576).toFixed(1)+' MB。回收区 '+s.trash+' 个。'
    $('quarantine').disabled=!s.unused;$('recover').disabled=!s.trash
  }
  $('archive').onclick=async()=>{
    const seen=new Map()
    for(const s of songs){
      const files=[s.cover,...s.media.map(m=>m.file),...s.books.flatMap(b=>b.revisions.at(-1).map(p=>p.file))]
      for(const f of files.filter(Boolean)){
        if(!seen.has(f.hash))seen.set(f.hash,[])
        seen.get(f.hash).push(s.title+' / '+f.name)
      }
    }
    const dup=[...seen.values()].filter(v=>v.length>1)
    $('usage').textContent=seen.size+' 份不同的原始素材，'+dup.length+' 组内容重复。相同内容只存一份。'
    $('duplicates').textContent=dup.map(v=>v.join('、')).join('\n')
    $('archiveInfo').textContent=''
    $('since').onchange()
    $('archiveDialog').showModal()
    $('macZip').hidden=true
    $('macSize').textContent='检查打包内容…'
    $('macNote').textContent=''
    try{
      const [info]=await Promise.all([request('/mac-info'),storage()])
      $('macSize').textContent=info.error?'':info.count+' 首 · 约 '+Math.ceil(info.bytes/1048576)+' MB'
      $('macZip').hidden=!!info.error
      $('macNote').textContent=info.error||((info.pending?info.pending+' 首仍待 iCloud 补页。':'')+'仅含已入库文件，包含个人录音，不含分轨模型和历史快照。')
    }catch(e){$('macSize').textContent=e.message}
  }
  $('since').onchange=()=>{
    const since=new Date($('since').value+'T00:00:00').getTime()||0
    $('changes').href='/export?since='+since
    $('changes').textContent='下载变更包 · '+songs.filter(s=>s.updated>=since).length+' 首'
  }
  $('changes').onclick=e=>{
    if(!songs.some(s=>s.updated>=Number(new URL(e.target.href).searchParams.get('since')))){
      e.preventDefault();$('archiveInfo').textContent='没有符合条件的歌曲'
    }
  }
  for(const [id,path] of [['quarantine','recycle'],['recover','recover']])$(id).onclick=async()=>{
    if(!confirm('确认'+$(id).textContent+'？请确保其他窗口没有正在进行的导入。'))return
    try{await request('/'+path,'');await storage();$('archiveInfo').textContent='操作完成'}
    catch(e){$('archiveInfo').textContent=e.message}
  }
  let ctx,node,init
  async function apply(cents){
    if(cents&&!init){
      ctx=new AudioContext()
      init=ctx.audioWorklet.addModule('/shift.js').then(()=>{
        node=new AudioWorkletNode(ctx,'tab-shift',{outputChannelCount:[2],processorOptions:{cents}})
        const source=ctx.createMediaElementSource(player)
        source.connect(node);node.connect(ctx.destination)
        node.onprocessorerror=()=>{source.disconnect();source.connect(ctx.destination);toast('移调处理失败，恢复原调，请刷新页面')}
      })
    }
    await init
    node?.port.postMessage(cents)
    $('pitchOpen').textContent=cents?'移调 '+(cents>0?'+':'')+cents+' ¢':'移调'
  }
  player.addEventListener('play',()=>ctx?.resume())
  $('pitchOpen').onclick=()=>{
    const cents=current()?.pitch||0
    $('transpose').value=Math.trunc(cents/100);$('fineTune').value=cents%100
    $('pitchStatus').textContent=''
    $('pitchDialog').showModal()
  }
  $('pitchClose').onclick=()=>$('pitchDialog').close()
  $('pitchReset').onclick=()=>{$('transpose').value=$('fineTune').value=0;$('pitchApply').click()}
  $('pitchApply').onclick=async()=>{
    const m=current()
    if(!m||!$('transpose').reportValidity()||!$('fineTune').reportValidity())return
    try{
      const cents=+$('transpose').value*100+(+$('fineTune').value)
      await apply(cents);await ctx?.resume()
      m.pitch=cents;save();$('pitchDialog').close()
    }catch(e){$('pitchStatus').textContent='当前浏览器无法实时移调 · '+e.message}
  }
  function splitVideo(enabled){
    $('splitSize').hidden=$('videoPane').hidden=!enabled
    $('splitVideo').classList.toggle('on',enabled)
    if(enabled)$('videoPane').append(player)
    else $('controls').append(player)
  }
  $('splitSize').value=localStorage.getItem('splitWidth')||36
  $('splitSize').oninput=()=>{
    $('videoPane').style.width=$('splitSize').value+'%'
    localStorage.setItem('splitWidth',$('splitSize').value)
  }
  $('splitSize').oninput()
  $('splitVideo').onclick=()=>{
    const resume=!player.paused
    splitVideo($('videoPane').hidden)
    if(resume)player.play().catch(e=>toast(e.message))
  }
  $('playNow').onclick=()=>player.paused?player.play().catch(e=>toast(e.message)):player.pause()
  for(const name of ['play','pause'])player.addEventListener(name,()=>$('playNow').textContent=player.paused?'▶ 播放':'Ⅱ 暂停')
  document.addEventListener('keydown',e=>{
    if($('detail').hidden||document.fullscreenElement||document.querySelector('dialog[open]')||
      e.target.closest('input,textarea,button,select,video,#matrix,[contenteditable]')||e.altKey||e.metaKey||e.ctrlKey||e.repeat||$('controls').inert)return
    if(e.code==='Space'&&current()&&$('controls').offsetHeight){e.preventDefault();$('playNow').click()}
    if(e.code==='KeyF'&&$('viewer').offsetHeight)$('full').click()
  })
  const display=m=>{
    splitVideo(false)
    $('transport').hidden=!m
    $('splitVideo').hidden=!m?.file.type.startsWith('video')||!!m.mix
    $('nowMedia').textContent=m?.file.name||''
    display.applyPitch(m?.pitch||0)
  }
  display.applyPitch=cents=>apply(cents).catch(()=>toast('当前浏览器无法恢复移调'))
  return display
}
