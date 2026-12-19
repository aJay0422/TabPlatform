import {management} from '/management.js'
import {setupDesk} from '/desk.js'
import {importMidi} from '/exchange.js'
import {preciseLoop} from '/precise.js'
import {meter,size,measure} from '/rhythm.js'
import {workspace,collection,goalText} from '/workspace.js'
import {practiceLab} from '/lab.js'
import {alignment,validMap,locate,clickAt} from '/alignment.js'
import {practice} from '/practice.js'
import {mixer,mixed,mixSource,detect} from '/mixer.js'
import {editor} from '/editor.js'
import {initScan,pageCanvas} from '/omr.js'
import {fresh,validate,toScore,fromScore} from '/notation.js'
const $=id=>document.getElementById(id)
const uuid=()=>crypto.randomUUID()
function el(tag,text,cls){
  const n=document.createElement(tag)
  if(text!=null)n.textContent=text
  if(cls)n.className=cls
  return n
}
let timer
function toast(text){
  $('notice').textContent=text
  $('notice').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('notice').hidden=true,4000)
}
window.onunhandledrejection=e=>toast(e.reason.message)
let session
async function request(url,body){
  const res=await fetch(url,body==null?{}:{method:'POST',headers:{'X-Tab':'1','X-Library':session},body})
  session??=res.headers.get('X-Library')
  const data=await res.json()
  if(!res.ok)throw Error(data.error)
  return data
}
const url=f=>'/asset/'+f.hash+'?type='+encodeURIComponent(f.type)
async function upload(f){
  return {...await request('/asset',f),name:f.name||'page.jpg',type:f.type}
}
const songs=await request('/songs')
$('device').onclick=async()=>{
  const env=await request('/environment')
  toast('正在检测本地分轨环境…')
  const device=await detect(request)
  alert([env.os+' / '+env.arch+' · 资料库可用空间 '+env.free+' GiB',
    '歌曲库、图片、PDF、看谱、已有分轨混音和导出无需独立显卡。',
    '本地分离 · '+device.message,
    '印刷六线谱识别使用浏览器本地 CPU，节奏需人工校对。',
    '练习室 · 麦克风'+(navigator.mediaDevices?.getUserMedia?'可申请授权':'不可用')+' · 录音'+(window.MediaRecorder?'可用':'不支持')+' · MIDI '+(navigator.requestMIDIAccess?'可申请授权':'不可用'),
    '目前已验证 Windows Chrome。M1 和 Safari 待真机测试。'].join('\n\n'))
}
let song,book,media,filter='all',mode,active,zoom=100,version=0,api,scrollTimer
setupDesk()
const player=$('player')
const displayMedia=workspace({player,songs,request,current:()=>media,save,toast})
management(request,toast)
$('scoreFull').onclick=()=>$('full').click()
$('readMode').onclick=()=>{
  if(!$('composer').hidden&&!$('entry').hidden)$('editNotes').click()
  lab.close()
  $('detail').classList.toggle('reading')
  const reading=$('detail').classList.contains('reading')
  $('readMode').textContent=reading?'显示工具':'看谱'
  $('readMode').setAttribute('aria-pressed',String(reading))
  if(book?.kind==='image')focusPage(active)
  else api?.renderer?.resizeRender()
}
let mapping
const trainer=practice(player,{save,sync:syncControls,toast,remember,follow,applyPitch:displayMedia.applyPitch,
  grid:t=>mapping&&clickAt(mapping,pages()[0].notation,t)
})
const lab=practiceLab({player,url,upload,save,sync:syncControls,
  state:()=>({media,doc:book&&pages()[0].notation}),
  prepare(){cancelTaps();trainer.stop();trainer.account();player.pause();studio?.stop();closeOnline();stopScroll()},
  follow(t){follow(t);followImage(t,true)}
})
const bindPrecise=preciseLoop(player,{current:()=>media,save,toast,
  prepare(){lab.close();cancelTaps();trainer.stop();trainer.account();player.pause();studio?.stop();closeOnline();stopScroll()},
  follow(t){follow(t);followImage(t,true)}
})
const align=alignment({player,trainer,save,revise,sync:syncControls,toast})
$('alignOpen').onclick=()=>{
  lab.close();cancelTaps();studio?.stop();closeOnline();align(book,media)
}
function follow(t){
  if(mapping&&studio)studio.follow(locate(mapping,t+(media?.plan?.offset||0)/1000))
}
function loopBars(first,last){
  if(!mapping)return
  const a=mapping.times[first-mapping.first],b=mapping.times[last-mapping.first+1]
  if(a==null||b==null)return toast('选区超出同步范围')
  trainer.stop();studio.stop()
  Object.assign(media,{a,b,loop:true})
  syncControls();player.currentTime=a;save()
  toast('已选第 '+(first+1)+'–'+(last+1)+' 小节，按空格循环')
}
function seek(index,fraction,quiet=false){
  if(!mapping&&quiet)return
  if(!mapping)return toast('先用「辅助对齐」绑定这份谱和本地伴奏')
  const i=index-mapping.first,a=mapping.times[i],b=mapping.times[i+1]
  if(a==null||b==null)return toast('该小节不在已同步的范围内')
  trainer.stop();studio.stop()
  const time=a+fraction*(b-a)
  if(media.loop&&(time<media.a||time>=media.b)){media.loop=false;syncControls()}
  player.currentTime=time
}
const mixUI=mixer({player,request,save,upload,url,toast,
  prepare(){lab.close();studio?.stop();closeOnline()},
  refresh(){
    const resume=!player.paused
    remember()
    loadMedia(media,true,resume)
  }
})
for(let percent=25;percent<=200;percent+=5){
  const value=String(percent/100).replace(/^0\./,'.')
  if(!Array.from($('rate').options).some(o=>Number(o.value)===percent/100))
    $('rate').add(new Option(percent+'%',value))
}
$('rate').replaceChildren(...Array.from($('rate').options).sort((a,b)=>a.value-b.value))
for(const o of $('rate').options)o.textContent=Math.round(+o.value*100)+'%'
const pages=()=>book.revisions.at(-1)
const writes=new WeakMap()
function save(s=song){
  s.updated=Date.now()
  const body=structuredClone(s)
  $('status').textContent='保存中…'
  const job=(writes.get(s)||Promise.resolve()).catch(()=>{}).then(async()=>{
    body.rev=s.rev
    const result=await request('/songs',JSON.stringify(body))
    s.rev=result.rev
    if(song===s)$('status').textContent='已保存到本机'
  }).catch(e=>{
    $('status').textContent='保存失败'
    toast('保存失败 · '+e.message)
    throw e
  })
  writes.set(s,job)
  return job
}
for(let r=78;r<193;r+=5)$('rings').insertAdjacentHTML('beforeend','<circle cx="337" cy="131" r="'+r+'"/>')
function home(){
  $('home').hidden=false
  $('detail').hidden=true
  const recent=songs.toSorted((a,b)=>b.updated-a.updated)[0]
  $('backup').hidden=!recent
  $('all').querySelector('b').textContent=songs.length
  $('list').replaceChildren()
  if(recent){
    $('recent').textContent=recent.title
    $('description').textContent=[recent.artist,recent.books.length+' 个谱本',recent.media.length+' 个伴奏'].filter(Boolean).join('　·　')
    $('eyebrow').textContent='最近使用　 /　 LAST SESSION'
    $('resume').textContent='▶　继续练习'
  }
  $('resume').onclick=()=>recent?openSong(recent):location.assign('/demo')
  const term=$('search').value.toLowerCase().trim()
  const match=collection(songs)
  const list=songs.filter(s=>match(s)&&(filter==='all'||(filter==='stars'?s.star:filter==='today'?+s.goal>0:s.state==='练习中'))&&
    [s.title,s.artist,s.album,s.tags,s.folder,s.playlists].join(' ').toLowerCase().includes(term))
  list.sort((a,b)=>$('sort').selectedIndex?a.title.localeCompare(b.title,'zh'):b.updated-a.updated)
  $('count').textContent='歌曲列表　'+list.length
  if(!list.length){
    const empty=el('div',null,'empty')
    empty.append(el('h3',songs.length?'没有匹配的歌曲':'还没有歌曲'),el('p',songs.length?'试试其他关键词或筛选条件':'添加第一首歌，把谱图和伴奏放在一起。'))
    const add=el('button','＋ 添加歌曲')
    add.onclick=()=>dialog('create')
    empty.append(add)
    $('list').append(empty)
  }
  for(const s of list){
    const row=el('div',null,'item')
    const art=el(s.cover?'img':'div',s.cover?null:'♫','art')
    if(s.cover)art.src=url(s.cover)
    const info=el('div',null,'info')
    info.append(el('strong',s.title),el('span',[s.artist||'未知艺术家',s.folder,s.album,s.tags].filter(Boolean).join(' · ')+goalText(s)))
    const star=el('button',s.star?'★':'☆','star')
    star.title='切换收藏'
    star.onclick=async e=>{e.stopPropagation();s.star=!s.star;await save(s);home()}
    row.append(art,info,el('span',s.books.length+' 个谱本'),el('span',s.state,'badge'),star,el('span','›'))
    row.tabIndex=0
    row.onkeydown=e=>{if(e.key==='Enter'&&e.target===row)openSong(s)}
    row.onclick=()=>openSong(s)
    $('list').append(row)
  }
}
for(const id of ['all','stars','ongoing','today'])$(id).onclick=async()=>{
  await leave()
  $(filter).classList.remove('active')
  filter=id
  $(id).classList.add('active')
  $('headline').textContent=['全部歌曲','我的收藏','练习中','今日计划'][['all','stars','ongoing','today'].indexOf(id)]
  home()
}
$('search').oninput=home
$('folderFilter').onchange=$('playlistFilter').onchange=$('sort').onchange=home
$('restore').onclick=()=>$('pack').click()
$('pack').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  e.target.value=''
  await leave()
  toast('正在校验资料包…')
  if(f.name.endsWith('.tabdelta')&&!confirm('导入增量包？会先备份数据库，冲突将保留双方。')){home();return}
  const {added,updated,conflicts,titles}=await request('/import',f)
  songs.splice(0,songs.length,...await request('/songs'))
  home()
  toast('新增 '+(added-conflicts)+' 首，更新 '+updated+' 首，保留 '+conflicts+' 份冲突副本')
  if(conflicts)alert('以下歌曲存在不同版本，已保留为「导入副本」：\n'+titles.join('\n'))
}
function dialog(kind){
  lab.close()
  trainer.stop()
  if(song)player.pause()
  mode=kind
  $('form').reset()
  $('message').textContent=''
  $('fields').hidden=!['create','edit'].includes(kind)
  $('form').elements.title.required=!$('fields').hidden
  $('sheetField').hidden=!['create','book'].includes(kind)
  $('audioField').hidden=!['create','media'].includes(kind)
  $('sheets').required=kind==='book'
  $('audio').required=kind==='media'
  $('formTitle').textContent={create:'新建歌曲',edit:'编辑歌曲',book:'导入新谱本',media:'关联音视频'}[kind]
  if(kind==='edit')for(const n of $('fields').querySelectorAll('[name]'))n.value=song[n.name]||''
  $('modal').showModal()
}
$('add').onclick=()=>dialog('create')
$('editMeta').onclick=()=>dialog('edit')
$('newBook').onclick=()=>dialog('book')
$('newMedia').onclick=()=>dialog('media')
$('cancel').onclick=()=>$('modal').close()
$('modal').oncancel=e=>{if($('submit').disabled)e.preventDefault()}
function canvasBlob(c){return new Promise((ok,fail)=>c.toBlob(b=>b?ok(b):fail(Error('图像过大')),'image/jpeg',.96))}
async function engine(){
  if(!window.alphaTab)await new Promise((ok,fail)=>{
    const s=el('script')
    s.onload=ok;s.onerror=()=>fail(Error('乐谱引擎加载失败'))
    s.src='/alpha.js'
    document.head.append(s)
  })
  return window.alphaTab
}
let studio,editingId,addTrack,targetScore,sources
function closeStudio(){
  studio?.destroy()
  studio=null
  $('proof').hidden=$('proofToggle').hidden=true
}
function notationBook(name,notation,file){
  return {id:uuid(),name,kind:'score',revisions:[[{file,id:uuid(),turn:0,marks:[],notation}]]}
}
function createDialog(callback,score){
  addTrack=callback;targetScore=score
  $('createHeading').textContent=callback?'添加音轨':'新建乐谱'
  $('instrument').selectedIndex=0
  $('instrument').disabled=false
  $('notationTitle').value=callback?'电吉他':song.title+' · 电吉他'
  sources=[]
  $('combine').replaceChildren(new Option('新建空白音轨',''))
  if(callback)for(const other of song.books){
    const data=other.revisions.at(-1)[0].notation
    if(other===book||!data)continue
    for(const t of data.tracks){
      $('combine').add(new Option(other.name+' / '+t.name,sources.length))
      sources.push({t,data})
    }
  }
  $('combineLabel').hidden=!sources.length
  $('newScore').showModal()
}
$('instrument').onchange=()=>{
  $('notationTitle').value=(addTrack?'':song.title+' · ')+$('instrument').selectedOptions[0].text
}
$('combine').onchange=()=>{
  const src=sources[$('combine').value]
  $('instrument').disabled=!!src
  if(src){$('instrument').value=src.t.type;$('notationTitle').value=src.t.name}
  else $('instrument').onchange()
}
$('compose').onclick=()=>createDialog(null)
const scan=initScan({url,upload,async finish(source,doc,report){
  const owner=song
  toScore(await engine(),doc)
  const n=owner.books.filter(b=>b.parent===source.id&&b.omr).length+1
  const name=source.name+' · 识谱草稿 '+n
  const file=await upload(new File([JSON.stringify(doc)],'draft.tabscore',{type:'application/json'}))
  if(song!==owner||book!==source)throw Error('已切换歌曲或谱本，请重新选择')
  const draft=notationBook(name,doc,file)
  draft.parent=source.id
  draft.omr=report
  owner.books.push(draft)
  owner.book=draft.id
  try{await save(owner)}catch(err){
    owner.books.pop()
    owner.book=source.id
    throw err
  }
  editingId=draft.id
  choose(draft)
  toast('新建 '+doc.review.length+' 小节草稿，请核对弦品和节奏')
}})
$('scan').onclick=()=>{
  stopScroll()
  trainer.stop()
  player.pause()
  scan(book,active)
}
$('convert').onclick=async()=>{
  if(!api?.score)return toast('乐谱仍在加载，请稍后再试')
  if(!confirm('将音符复制到独立谱本。反复、变速、力度、指法与部分技巧可能简化，原件不变。继续？'))return
  const source=book,owner=song
  try{
    const data=fromScore(api.score)
    toScore(window.alphaTab,data)
    const name=source.name+' · 编辑副本'
    const file=await upload(new File([JSON.stringify(data)],name+'.tabscore',{type:'application/json'}))
    if(song!==owner||book!==source)return
    const copy=notationBook(name,data,file)
    copy.parent=source.id
    song.books.push(copy)
    editingId=copy.id
    choose(copy);await save()
  }catch(e){toast(e.message)}
}
$('dismissCreate').onclick=()=>$('newScore').close()
$('createNotation').onsubmit=async e=>{
  e.preventDefault()
  const type=$('instrument').value,name=$('notationTitle').value.trim()
  if(!name)return
  if(addTrack){
    const src=sources[$('combine').value]
    if(src&&(src.data.tempo!==targetScore.tempo||src.t.bars.length!==targetScore.tracks[0].bars.length||src.t.bars.some((_,i)=>meter(src.data,i)!==meter(targetScore,i)||size(src.data,i)!==size(targetScore,i)||measure(src.data,i).tempo!==measure(targetScore,i).tempo))){
      alert('速度、拍号或小节数不一致，请先对齐再复制。');return
    }
    addTrack(type,name,src?.t)
    $('newScore').close()
    return
  }
  $('createPart').disabled=true
  try{
    const data=fresh(type,$('instrument').selectedOptions[0].text)
    toScore(await engine(),data)
    const file=await upload(new File([JSON.stringify(data)],name+'.tabscore',{type:'application/json'}))
    const b=notationBook(name,data,file)
    song.books.push(b)
    editingId=b.id
    $('newScore').close()
    choose(b)
    await save()
  }catch(err){$('newScore').close();toast(err.message)}
  finally{$('createPart').disabled=false}
}
async function readBooks(files){
  const result=[],images=[]
  const make=(name,list,kind)=>({id:uuid(),name,kind,revisions:[list]})
  for(const f of files){
    $('message').textContent='正在读取 '+f.name
    const file=await upload(f)
    const page=()=>({file,id:uuid(),marks:[],turn:0})
    if(/\.midi?$/i.test(f.name)){
      if(f.size>16*1024*1024)throw Error('MIDI 导入限制为 16 MB')
      const data=importMidi(await f.arrayBuffer())
      toScore(await engine(),data)
      result.push(notationBook(f.name+' · 钢琴草稿',data,file))
    }else if(/\.tabscore$/i.test(f.name)){
      const data=validate(JSON.parse(await f.text()))
      toScore(await engine(),data)
      result.push(notationBook(f.name.replace(/\.tabscore$/i,''),data,file))
    }else if(/\.pdf$/i.test(f.name)){
      const pdf=await import('/pdf.mjs')
      pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.mjs'
      const task=pdf.getDocument({data:await f.arrayBuffer(),isEvalSupported:false})
      const doc=await task.promise
      try{
        for(let n=1;n<=doc.numPages;n++){
          $('message').textContent='转换 PDF 第 '+n+' / '+doc.numPages+' 页'
          const p=await doc.getPage(n),c=el('canvas')
          const box=p.getViewport({scale:1})
          const viewport=p.getViewport({scale:Math.min(3,2600/Math.max(box.width,box.height))})
          c.width=viewport.width;c.height=viewport.height
          await p.render({canvasContext:c.getContext('2d'),viewport}).promise
          images.push({...page(),number:n,preview:await upload(await canvasBlob(c))})
          p.cleanup()
        }
      }finally{await task.destroy()}
    }else if(/\.(png|jpe?g)$/i.test(f.name)){
      const bitmap=await createImageBitmap(f)
      bitmap.close()
      images.push(page())
    }else{
      const a=await engine()
      a.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(await f.arrayBuffer()))
      result.push(make(f.name,[page()],'score'))
    }
  }
  if(images.length)result.unshift(make(images[0].file.name.replace(/\.[^.]+$/,''),images,'image'))
  return result
}
$('form').onsubmit=async e=>{
  e.preventDefault()
  $('submit').disabled=$('cancel').disabled=true
  try{
    const patch=Object.fromEntries(new FormData(e.target))
    patch.title=patch.title.trim()
    if(!$('fields').hidden&&!patch.title)throw Error('请填写歌曲名')
    if($('cover').files[0])patch.cover=await upload($('cover').files[0])
    const books=await readBooks($('sheets').files)
    const tracks=[]
    for(const f of $('audio').files){
      $('message').textContent='保存 '+f.name
      tracks.push({id:uuid(),file:await upload(f),rate:'1',pos:0,a:0,b:0})
    }
    const s=mode==='create'?{id:uuid(),books:[],media:[]}:song
    if(s===song)remember()
    const draft=structuredClone(s)
    if(!$('fields').hidden)Object.assign(draft,patch)
    draft.books.push(...books)
    draft.media.push(...tracks)
    if(books.length)draft.book=books[0].id
    if(tracks.length)draft.mediaId=tracks[0].id
    if(writes.has(s))await writes.get(s)
    draft.rev=s.rev
    await save(draft)
    Object.assign(s,draft)
    if(mode==='create')songs.unshift(s)
    $('modal').close()
    await openSong(s)
  }catch(err){$('message').textContent='未能导入 · '+err.message}
  finally{$('submit').disabled=$('cancel').disabled=false}
}
function remember(){
  if(media&&player.readyState)media.pos=player.currentTime
}
async function leave(){
  lab.close()
  if(!song)return
  cancelTaps()
  closeOnline()
  bindPrecise(null)
  trainer.bind(null)
  mixUI.bind(null)
  remember()
  player.pause()
  stopScroll()
  await save()
  version++
  pageQueue?.disconnect()
  closeStudio()
  api?.destroy();api=null
  song=media=book=null
  player.removeAttribute('src')
  player.load()
}
$('back').onclick=async()=>{await leave();home()}
function openSong(s){
  $('detail').classList.remove('reading')
  $('readMode').textContent='看谱'
  $('readMode').setAttribute('aria-pressed','false')
  song=s
  $('all').querySelector('b').textContent=songs.length
  $('backup').hidden=false
  $('status').textContent='已保存到本机'
  $('home').hidden=true
  $('detail').hidden=false
  $('title').textContent=s.title
  $('meta').textContent=[s.artist,s.album,s.state,s.tags,s.memo].filter(Boolean).join('　·　')
  $('export').href='/export?id='+s.id
  $('media').replaceChildren(...s.media.map(m=>new Option(m.file.name,m.id)))
  $('media').hidden=!s.media.length
  loadMedia(s.media.find(m=>m.id===s.mediaId)||s.media[0])
  choose(s.books.find(b=>b.id===s.book)||s.books[0])
}
function choose(b){
  studio?.stop()
  cancelTaps()
  $('tap').hidden=b?.kind!=='image'
  trainer.stop()
  $('crop').classList.remove('on')
  lastMark=null
  book=b
  song.book=b?.id
  active=b?.page||b?.revisions.at(-1)[0].id
  zoom=100
  $('books').replaceChildren(...song.books.map((v,i)=>new Option((i+1)+' · '+v.name,v.id)))
  $('books').value=b?.id||''
  for(const id of ['books','copy','rename','remove','history'])$(id).hidden=!b
  render()
}
$('books').onchange=e=>{choose(song.books.find(b=>b.id===e.target.value));save()}
$('copy').onclick=()=>{
  const b={...structuredClone(book),name:book.name+' · 副本',parent:book.id,id:uuid(),revisions:[structuredClone(pages())],draft:false,backups:{}}
  song.books.push(b)
  choose(b);save()
}
$('rename').onclick=()=>{
  const name=prompt('谱本名称',book.name)?.trim()
  if(name){book.name=name;choose(book);save()}
}
$('remove').onclick=()=>{
  if(confirm('移除 '+book.name+' 及其全部备份和标注？其他谱本与伴奏不受影响。')){
    song.books=song.books.filter(b=>b!==book)
    choose(song.books[0]);save()
  }
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function revise(change,redraw=true){
  cancelTaps()
  const list=structuredClone(pages())
  change(list,list.find(p=>p.id===active))
  if(same(list,pages()))return
  // Only the trailing work in progress is replaceable. Pre-existing revisions stay immutable.
  if(book.draft)book.revisions.pop()
  book.revisions.push(list)
  book.draft=true
  if(!list.some(p=>p.id===active))active=book.page=list[0].id
  save()
  if(redraw)render()
}
function showBackups(){
  $('saved').replaceChildren()
  $('old').replaceChildren()
  const frozen=book.revisions.slice(0,book.revisions.length-(book.draft?1:0))
  let duplicate=false
  frozen.forEach((list,i)=>{
    const data=book.backups?.[i]
    const name=i===0?'初始谱面':data?.name||'旧记录 '+i
    const current=same(list,pages())
    const legacy=i>0&&!data
    if(!legacy&&current)duplicate=true
    const row=el('div',null,'backupRow')
    const restore=el('button',current?'当前内容':'恢复')
    restore.disabled=current
    restore.onclick=()=>{
      if(!confirm('恢复「'+name+'」？当前未备份的谱面改动将被替换。如需保留，请先取消并保存备份。'))return
      revise(items=>items.splice(0,items.length,...structuredClone(list)))
      $('versions').close()
    }
    const info=el('div',name)
    info.append(el('small',list.length+' 页'+(data?' · '+new Date(data.at).toLocaleString():'')))
    row.append(info,restore)
    $(legacy?'old':'saved').prepend(row)
  })
  $('legacy').hidden=!$('old').childElementCount
  $('pin').disabled=duplicate
  $('snapshotHint').textContent=duplicate?'当前内容已有备份，无需重复保存。':''
}
$('history').onclick=()=>{
  $('legacy').open=false
  $('snapshot').value=''
  showBackups()
  $('versions').showModal()
}
$('dismiss').onclick=()=>$('versions').close()
$('pin').onclick=async()=>{
  const name=$('snapshot').value.trim()
  if(!name){$('snapshotHint').textContent='请先填写备份名。';return}
  book.backups??={}
  book.backups[book.revisions.length-1]={name,at:Date.now()}
  book.draft=false
  $('snapshot').value=''
  showBackups()
  try{await save();$('snapshotHint').textContent='已保存「'+name+'」'}
  catch(err){$('snapshotHint').textContent=err.message}
}
function move(id,index){
  revise(list=>list.splice(index,0,...list.splice(list.findIndex(p=>p.id===id),1)))
}
$('rotate').onclick=()=>revise((l,p)=>p.turn=(p.turn+1)%4)
$('reset').onclick=()=>revise((l,p)=>{p.turn=0;delete p.crop})
$('crop').onclick=()=>{if($('crop').classList.toggle('on'))toast('拖框裁剪页面 · 再次点击框选裁剪可取消')}
$('left').onclick=()=>move(active,pages().findIndex(p=>p.id===active)-1)
$('right').onclick=()=>move(active,pages().findIndex(p=>p.id===active)+1)
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('detail').requestFullscreen()
const strip=$('pages')
const horizontal=()=>strip.classList.contains('horizontal')
$('layout').value=localStorage.getItem('reading')||'row'
function setLayout(){
  const image=book?.kind==='image'
  strip.classList.toggle('horizontal',image&&$('layout').value!=='column')
  strip.classList.toggle('fitHeight',image&&$('layout').value==='height')
}
$('layout').onchange=()=>{
  localStorage.setItem('reading',$('layout').value)
  stopScroll()
  setLayout()
  strip.scrollTo(0,0)
  scale(100)
  focusPage(active)
}
strip.addEventListener('wheel',e=>{
  if(!horizontal()||e.ctrlKey||e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return
  if(strip.scrollHeight>strip.clientHeight+1||strip.scrollWidth<=strip.clientWidth)return
  e.preventDefault()
  strip.scrollLeft+=e.deltaY*(e.deltaMode?24:1)
},{passive:false})
document.addEventListener('fullscreenchange',()=>{
  $('detail').classList.remove('reveal')
  if(book?.kind!=='image'){api?.renderer?.resizeRender();return}
  if(document.fullscreenElement===$('detail'))document.activeElement?.blur()
  focusPage(active)
})
let hideTimer
$('detail').onpointermove=e=>{
  if(document.fullscreenElement!==$('detail'))return
  const show=e.clientY>innerHeight-22||$('controls').contains(e.target)
  $('detail').classList.toggle('reveal',show)
  clearTimeout(hideTimer)
  hideTimer=setTimeout(()=>$('detail').classList.remove('reveal'),3200)
}
document.addEventListener('fullscreenchange',()=>lab.close())
document.addEventListener('keydown',e=>{
  if(document.fullscreenElement!==$('detail')||e.target.matches('input,select,video'))return
  if(e.code==='Space'&&media){
    e.preventDefault()
    if(player.paused)player.play()
    else player.pause()
  }
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault()
    strip.scrollBy({left:(e.key==='ArrowRight'?1:-1)*strip.clientWidth*.45,behavior:'smooth'})
  }
  if(book?.kind!=='image')return
  if(e.key.toLowerCase()==='s'&&!e.ctrlKey&&!e.metaKey)$('scroll').click()
  if(e.key==='+'||e.key==='=')scale(zoom+10)
  if(e.key==='-')scale(zoom-10)
})
function stopScroll(){clearInterval(scrollTimer);scrollTimer=null;$('scroll').textContent='自动滚动'}
$('scroll').onclick=()=>{
  if(scrollTimer)return stopScroll()
  $('scroll').textContent='暂停滚动'
  let time=performance.now(),fraction=0
  scrollTimer=setInterval(()=>{
    const now=performance.now()
    fraction+=(now-time)*Number($('pace').value)/1000
    time=now
    const step=Math.floor(fraction)
    fraction-=step
    if(horizontal()){
      if(strip.scrollLeft+strip.clientWidth>=strip.scrollWidth-1)return stopScroll()
      strip.scrollLeft+=step
    }else{
      if(strip.scrollTop+strip.clientHeight>=strip.scrollHeight-1)return stopScroll()
      strip.scrollTop+=step
    }
  },25)
}
function focusPage(id,scroll=true){
  active=book.page=id
  const index=pages().findIndex(p=>p.id===id)
  const p=pages()[index]
  $('left').disabled=index===0
  $('right').disabled=index===pages().length-1
  $('original').href=url(p.file)
  $('original').download=p.file.name
  Array.from($('thumbs').children).forEach((n,i)=>n.classList.toggle('on',index===i))
  if(scroll){
    const d=$('pages'),n=d.children[index]
    const pad=document.fullscreenElement?0:8
    if(horizontal())d.scrollLeft+=n.getBoundingClientRect().left-d.getBoundingClientRect().left-pad
    else d.scrollTop+=n.getBoundingClientRect().top-d.getBoundingClientRect().top-pad
  }
}
function scale(z){
  zoom=Math.min(250,Math.max(30,z))
  $('zoom').textContent=zoom+'%'
  strip.style.setProperty('--scale',zoom/100)
}
$('minus').onclick=()=>scale(zoom-10)
$('plus').onclick=()=>scale(zoom+10)
const bounds=p=>p.crop||[0,0,1,1]
// Map normalized original coordinates through the crop and quarter turns.
function transform(p,x,y,reverse=false){
  const [u,v,w,h]=bounds(p)
  if(!reverse){x=(x-u)/w;y=(y-v)/h}
  for(let i=0;i<(reverse?(4-p.turn)%4:p.turn);i++)[x,y]=[1-y,x]
  return reverse?[u+w*x,v+h*y]:[x,y]
}
function rect(a,b){
  return [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])]
}
function position(node,[x,y,w,h]){
  Object.assign(node.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'})
}
function annotate(d,p){
  for(const m of p.marks){
    if(m.media&&m.media!==media?.id)continue
    const n=el('div',m.text,'mark')
    const [x,y,w,h]=m.rect
    position(n,rect(transform(p,x,y),transform(p,x+w,y+h)))
    n.title=m.text
    n.dataset.id=m.id
    n.onclick=()=>{
      focusPage(p.id,false)
      if(m.media){
        trainer.stop()
        media.a=m.a;media.b=m.b;media.loop=true
        syncControls()
        player.currentTime=m.a
        player.play().catch(e=>{if(e.name!=='AbortError')toast(e.message)})
        save()
      }
    }
    n.oncontextmenu=e=>{
      e.preventDefault()
      focusPage(p.id,false)
      if(confirm('移除标注？'))revise((l,q)=>q.marks=q.marks.filter(k=>k.id!==m.id))
    }
    d.append(n)
  }
  function point(e){
    const r=d.getBoundingClientRect()
    return [(e.clientX-r.x)/r.width,(e.clientY-r.y)/r.height].map(v=>Math.min(1,Math.max(0,v)))
  }
  let a,box
  d.onpointerdown=e=>{
    if(document.fullscreenElement||e.button!==0||e.target.classList.contains('mark'))return
    focusPage(p.id,false)
    d.setPointerCapture(e.pointerId)
    a=point(e)
    box=el('div',null,'mark')
    d.append(box)
  }
  d.onpointermove=e=>{if(a)position(box,rect(a,point(e)))}
  d.onpointercancel=()=>{a=null;box?.remove()}
  d.onpointerup=e=>{
    if(!a)return
    const b=point(e),start=a
    d.onpointercancel()
    if(Math.abs(start[0]-b[0])<.01||Math.abs(start[1]-b[1])<.01)return
    const area=rect(transform(p,...start,true),transform(p,...b,true))
    if($('crop').classList.contains('on')){
      $('crop').classList.remove('on')
      revise((l,q)=>q.crop=area)
      return
    }
    const text=prompt('标注名称（可留空）','')
    if(text===null)return
    const mark={id:uuid(),rect:area,text}
    if(media&&media.b>media.a)Object.assign(mark,{media:media.id,a:media.a,b:media.b})
    revise((l,q)=>q.marks.push(mark))
  }
}
async function drawPage(d,p,thumb){
  const c=await pageCanvas(p,url)
  d.prepend(c)
  d.style.setProperty('--ratio',c.width/c.height)
  const preview=el('canvas')
  preview.width=160
  preview.height=Math.min(360,160*c.height/c.width)
  preview.getContext('2d').drawImage(c,0,0,preview.width,preview.height)
  thumb.firstChild.replaceWith(preview)
}
let pageQueue
async function render(){
  pageQueue?.disconnect()
  lab.close()
  const token=++version
  mapping=null
  stopScroll()
  closeStudio()
  api?.destroy();api=null
  const root=$('pages')
  root.replaceChildren()
  $('thumbs').replaceChildren()
  $('thumbs').hidden=$('actions').hidden=book?.kind!=='image'
  $('scoreFull').hidden=!book
  $('scan').hidden=book?.kind!=='image'
  setLayout()
  strip.classList.toggle('single',book?.kind==='image'&&pages().length===1)
  $('history').hidden=book?.kind!=='image'&&!book?.revisions.at(-1)[0].notation
  $('convert').hidden=book?.kind!=='score'||!!book.revisions.at(-1)[0].notation
  if(!book){
    root.append(el('div','还没有乐谱，打开「谱本」可新建乐谱或导入图片、PDF 和 Guitar Pro 文件。','empty'))
    return
  }
  if(book.kind==='score'){
    const {file,notation}=pages()[0]
    const a=await engine(),buf=notation?null:await (await fetch(url(file))).arrayBuffer()
    if(token!==version)return
    const d=el('div')
    d.style.background='white'
    root.append(d)
    api=new a.AlphaTabApi(d,{core:{fontDirectory:'/font/',useWorkers:false,engine:'svg'}})
    if(notation){
      const editing=editingId===book.id
      editingId=null
      const beforePlay=()=>{lab.close();trainer.stop();player.pause();closeOnline()}
      if(editing)beforePlay()
      $('composer').hidden=false
      mapping=validMap(pages()[0],media?.id)
      if(!mapping&&pages()[0].alignments?.[media?.id])toast('小节结构已变化，旧同步暂停，请重新辅助对齐')
      studio=editor({a,api,seek,loopBars,modeChanged(editing){
        mapping=validMap(pages()[0],media?.id)
        if(!editing&&!mapping&&pages()[0].alignments?.[media?.id])toast('小节结构已变，请重新辅助对齐')
      },doc:notation,omr:book.omr,url,editing,toast,bookName:book.name,combine:createDialog,beforePlay,
        commit:data=>revise(list=>{list[0].notation=data},false)})
    }else api.load(new Uint8Array(buf))
    return
  }
  const jobs=pages().map((p,i)=>{
    const thumb=el('button'),img=el('img')
    img.src=url(p.preview||p.file)
    img.loading='lazy'
    thumb.append(img,document.createTextNode('第 '+(i+1)+' 页'))
    thumb.onclick=()=>{focusPage(p.id);save()}
    thumb.draggable=true
    thumb.ondragstart=e=>e.dataTransfer.setData('text/plain',p.id)
    thumb.ondragover=e=>e.preventDefault()
    thumb.ondrop=e=>{
      e.preventDefault()
      const id=e.dataTransfer.getData('text/plain')
      if(pages().some(q=>q.id===id))move(id,i)
    }
    $('thumbs').append(thumb)
    const d=el('div',null,'page')
    d.style.overflow='hidden'
    root.append(d)
    annotate(d,p)
    return ()=>drawPage(d,p,thumb)
  })
  scale(zoom)
  focusPage(active,false)
  if(jobs.length>8){
    pageQueue=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const d=entry.target,i=Number(d.dataset.pageIndex)
        if(token!==version)return
        d.visible=entry.isIntersecting
        if(d.visible){
          if(d.busy||d.querySelector('canvas'))continue
          d.busy=true
          jobs[i]().catch(e=>toast(e.message)).finally(()=>{d.busy=false;if(!d.visible)d.querySelector('canvas')?.remove()})
        }else d.querySelector('canvas')?.remove()
      }
    },{root,rootMargin:'110%'})
    for(const [i,d] of [...root.children].entries()){
      d.dataset.pageIndex=i;d.style.aspectRatio='var(--ratio,0.71)'
      pageQueue.observe(d)
    }
  }else for(const job of jobs){
    if(token!==version)return
    await job()
  }
  if(token===version)focusPage(active)
}
function syncControls(){
  for(const id of ['start','end','rate','loop','markStart','markEnd'])$(id).disabled=!media
  $('start').value=media?.a||0
  $('end').value=media?.b||0
  $('loop').classList.toggle('on',!!media?.loop)
  $('loop').textContent=media?.loop?'关闭循环':'开启循环'
  $('rate').value=media?.rate||'1'
  player.playbackRate=Number($('rate').value)
  player.preservesPitch=true
  trainer.refresh();lab.refresh()
}
function loadMedia(m,remix=false,resume=false){
  lab.close()
  cancelTaps()
  mapping=null
  bindPrecise(m)
  trainer.bind(m)
  if(!remix)mixUI.bind(m)
  media=m
  displayMedia(m)
  lastMark=null
  player.pause()
  player.hidden=!m
  syncControls()
  if(!m)return
  if(book)mapping=validMap(pages()[0],m.id)
  song.mediaId=m.id
  $('media').value=m.id
  player.classList.toggle('movie',!mixed(m)&&m.file.type.startsWith('video'))
  player.onloadedmetadata=()=>{
    if(!m.b)m.b=Math.floor(player.duration*100)/100
    player.currentTime=m.pos||0
    syncControls()
    trainer.ready()
    if(resume)player.play().catch(e=>{if(e.name!=='AbortError')toast(e.message)})
  }
  player.onerror=()=>toast('浏览器不支持此媒体编码，原件已保存')
  player.src=mixed(m)?mixSource(m):url(m.file)
}
$('media').onchange=e=>{
  remember()
  loadMedia(song.media.find(m=>m.id===e.target.value))
  save();render()
}
function setRange(){
  const a=$('start').valueAsNumber,b=$('end').valueAsNumber
  if(!(a>=0&&b>a&&b<=player.duration)){
    toast('起点必须早于终点，终点不能超过伴奏时长。')
    syncControls()
    return false
  }
  media.a=a;media.b=b
  trainer.refresh();lab.refresh()
  return true
}
for(const id of ['start','end'])$(id).onchange=()=>{if(setRange())save()}
for(const [button,field] of [['markStart','start'],['markEnd','end']]){
  $(button).onclick=()=>{
    $(field).value=Math.floor(player.currentTime*100)/100
    if(setRange())save()
  }
}
$('loop').onclick=()=>{
  if(!setRange())return
  media.loop=!media.loop
  if(media.loop)player.currentTime=media.a
  syncControls();save()
}
$('rate').onchange=e=>{media.rate=e.target.value;syncControls();save()}
let lastSave=0,lastMark
let taps
function cancelTaps(){
  if(taps&&media){
    media.loop=taps.loop
    syncControls()
    save()
  }
  taps=null
  $('tap').classList.remove('on')
  $('tap').textContent='逐段打点'
  $('run').disabled=false
  $('settings').disabled=false
  strip.querySelectorAll('.target').forEach(n=>n.classList.remove('target'))
}
function nextTap(){
  if(!taps){
    if(!media||!book||book.kind!=='image')return toast('先打开图片谱并关联伴奏')
    const order=pages().flatMap(p=>p.marks.filter(m=>!m.media||m.media===media.id).map(m=>[p.id,m.id]))
    if(!order.length)return toast('先在谱面上依次框选要同步的段落')
    if(!confirm('按页序、同页按框选顺序打点。播放到每段开头按 T，最后一段结束再按一次。全部打完才更新当前伴奏的标注时间。按 X 取消。'))return
    trainer.stop()
    taps={order,times:[],loop:media.loop}
    media.loop=false
    syncControls()
    $('run').disabled=$('settings').disabled=true
    $('tap').classList.add('on')
  }else{
    const t=player.currentTime
    if(t<=taps.times.at(-1))return toast('下一次打点时间应晚于上一次')
    taps.times.push(t)
    if(taps.times.length>taps.order.length){
      const {order,times}=taps
      revise(list=>{
        for(const [i,[pid,id]] of order.entries()){
          const marks=list.find(p=>p.id===pid).marks
          const mark=marks.find(m=>m.id===id)
          Object.assign(mark,{media:media.id,a:times[i],b:times[i+1]})
        }
      })
      lastMark=null
      toast('已同步 '+order.length+' 段')
      return
    }
  }
  const i=taps.times.length
  strip.querySelectorAll('.target').forEach(n=>n.classList.remove('target'))
  const item=taps.order[i]
  if(item){
    focusPage(item[0])
    strip.querySelector('[data-id="'+CSS.escape(item[1])+'"]')?.classList.add('target')
  }
  $('tap').textContent=(item?'第 '+(i+1)+' 段起点':'结束打点')+' (T)'
}
$('tap').onclick=nextTap
document.addEventListener('keydown',e=>{
  if(!taps||e.repeat||e.target.matches('input,textarea,select')||document.querySelector('dialog[open]'))return
  if(e.code==='KeyT')nextTap()
  if(e.code==='KeyX')cancelTaps()
})
player.ontimeupdate=()=>{
  if(!media||!song)return
  trainer.update()
  lab.refresh()
  followImage(player.currentTime,!player.paused)
  if(!player.paused&&Date.now()-lastSave>3000){lastSave=Date.now();remember();save()}
}
function followImage(time,scroll){
  const t=time+(media.plan?.offset||0)/1000
  if(book?.kind==='image'&&!taps){
    let first
    for(const p of pages())for(const m of p.marks){
      if(m.media!==media.id)continue
      const lit=t>=m.a&&t<m.b
      const node=document.querySelector('[data-id="'+CSS.escape(m.id)+'"]')
      node?.classList.toggle('current',lit)
      if(lit&&!first)first=p
    }
    if(scroll){
      if(first&&first.id!==lastMark)focusPage(first.id)
      lastMark=first?.id
    }
  }
}
player.onpause=()=>{if(media&&song&&player.readyState){remember();save()}}
player.onseeked=()=>{if(media&&song&&player.paused&&Math.abs(player.currentTime-media.pos)>.1){remember();save()}}
document.onvisibilitychange=()=>{
  if(document.hidden&&song&&media&&!player.paused){remember();save()}
}
$('export').onclick=async e=>{
  e.preventDefault()
  remember()
  await save()
  location.assign($('export').href)
}
$('backup').onclick=async e=>{
  if(!song)return
  e.preventDefault()
  remember()
  await save()
  location.assign($('backup').href)
}
home()



function videoTarget(raw){
  let u
  try{u=new URL(raw)}catch{return}
  if(u.protocol!=='https:')return
  const host=u.hostname.replace(/^(www|m)\./,'')
  if(host==='youtube.com'||host==='youtu.be'){
    const id=host==='youtu.be'?u.pathname.slice(1):u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]
    if(id&&/^[\w-]{11}$/.test(id))return {name:'YouTube · '+id,source:'https://www.youtube.com/watch?v='+id,embed:'https://www.youtube-nocookie.com/embed/'+id}
  }
  if(host==='bilibili.com'){
    const id=u.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})(?:\/|$)/)?.[1]
    const page=Math.max(1,parseInt(u.searchParams.get('p'))||1)
    if(id)return {name:'哔哩哔哩 · '+id+' · P'+page,source:'https://www.bilibili.com/video/'+id+'?p='+page,embed:'https://player.bilibili.com/player.html?bvid='+id+'&page='+page+'&autoplay=0'}
  }
}
function closeOnline(){
  $('online').hidden=true
  $('embed').replaceChildren()
}
$('closeVideo').onclick=closeOnline
function showLinks(){
  $('savedLinks').replaceChildren()
  for(const [index,raw] of (song.links||[]).entries()){
    const target=videoTarget(raw)
    if(!target)continue
    const row=el('div',null,'tools'),play=el('button','播放'),remove=el('button','移除')
    play.onclick=()=>{
      trainer.stop()
      player.pause()
      const frame=el('iframe')
      frame.title=target.name
      frame.allowFullscreen=true
      frame.referrerPolicy='strict-origin-when-cross-origin'
      frame.src=target.embed
      $('source').href=target.source
      $('embed').replaceChildren(frame)
      $('online').hidden=false
      $('links').close()
    }
    remove.onclick=()=>{
      if(!confirm('移除这条视频链接？'))return
      song.links.splice(index,1)
      closeOnline()
      save();showLinks()
    }
    row.append(el('span',target.name),play,remove)
    $('savedLinks').append(row)
  }
}
$('webVideo').onclick=()=>{
  lab.close()
  $('videoURL').value=''
  $('linkHint').textContent=''
  showLinks()
  $('links').showModal()
}
$('dismissLinks').onclick=()=>$('links').close()
$('addLink').onclick=async()=>{
  const target=videoTarget($('videoURL').value.trim())
  if(!target){$('linkHint').textContent='请使用完整的 HTTPS 视频地址，短链请先在原站展开。';return}
  song.links??=[]
  if(!song.links.includes(target.source))song.links.push(target.source)
  $('videoURL').value=''
  await save()
  $('linkHint').textContent='已保存在当前歌曲'
  showLinks()
}
