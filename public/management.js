const $=id=>document.getElementById(id)
export async function management(request,toast){
  const status=$('manageStatus')
  const tabs=[...$('manageTabs').children]
  let state,candidate
  function panel(name){
    for(const tab of tabs){
      const chosen=tab.dataset.panel===name
      $(tab.dataset.panel).hidden=!chosen
      tab.setAttribute('aria-pressed',String(chosen))
    }
    status.textContent=''
    $('archiveDialog').scrollTop=0
  }
  tabs.forEach(t=>t.onclick=()=>panel(t.dataset.panel))
  panel('backups')
  const post=(action,extra)=>request('/management',JSON.stringify({action,...extra}))
  for(const id of ['loadDelta','restoreFolder'])$(id).onclick=()=>{
    $('archiveDialog').close()
    $('restore').click()
  }
  $('indexFile').onchange=async e=>{
    const f=e.target.files[0]
    e.target.value=''
    const out=$('diffSummary'),a=$('deltaDownload')
    a.hidden=true
    if(!f)return
    out.textContent='正在比对…'
    try{
      const r=await request('/compare',f)
      const total=r.added+r.changed+r.uncertain
      out.textContent=total?'新增 '+r.added+' 首 · 更新 '+r.changed+' 首 · 需核对 '+r.uncertain+
        ' 首。附带 '+r.files+' 个素材（'+(r.bytes/1048576).toFixed(2)+' MB）。'+
        (r.uncertain?'接收端会跳过旧版本，双端修改保留双方。':''):'无需向对方发送歌曲。'
      a.href='/delta?id='+r.id
      a.hidden=!total
    }catch(err){out.textContent=err.message}
  }
  async function run(action,extra){
    const dialog=$('archiveDialog')
    const busy=['check','install','rollback'].includes(action)?'正在处理版本，请稍候…':'正在检查资料库及素材…'
    status.textContent=busy
    const enabled=[...dialog.querySelectorAll('button:enabled,select:enabled')]
    for(const b of enabled)b.disabled=true
    try{
      const r=await post(action,extra)
      if(r.same){status.textContent='当前已使用此目录';return}
      if(r.restarting){
        status.textContent='正在重启，请稍候…'
        for(let i=0;i<80;i++){
          await new Promise(ok=>setTimeout(ok,500))
          try{
            const res=await fetch('/management')
            if(res.ok){location.reload();return}
          }catch{}
        }
        throw Error('重启尚未完成，请检查启动窗口后刷新')
      }
      candidate=r
      $('installVersion').hidden=!!r.current
      $('releaseNotes').hidden=false
      $('releaseNotes').href='https://github.com/aJay0422/TabPlatform/'+(r.current?'commit/'+r.sha:'compare/'+state.sha+'...'+r.sha)
      status.textContent=(r.current?'已是所选版本 · ':'可切换至 ')+r.ref+' · '+r.sha.slice(0,8)
    }catch(err){status.textContent=err.message}
    finally{for(const b of enabled)b.disabled=false}
  }
  for(const op of ['open','create'])$(op+'Folder').onclick=()=>{
    const path=$('folderPath').value.trim()
    if(!path){status.textContent='请先填写文件夹路径';return}
    if(confirm((op==='open'?'打开已有库':'创建空库')+'并重启？\n'+path))run(op,{path})
  }
  $('releaseTrack').onchange=()=>{$('installVersion').hidden=$('releaseNotes').hidden=true;status.textContent=''}
  $('checkVersion').onclick=()=>{
    $('releaseTrack').onchange()
    run('check',{channel:$('releaseTrack').value})
  }
  $('installVersion').onclick=()=>{
    if(confirm('从 GitHub 下载并运行 '+candidate.ref+' · '+candidate.sha.slice(0,8)+'？会先备份数据库，再重启。'))run('install',{sha:candidate.sha})
  }
  $('undoVersion').onclick=()=>{
    if(confirm('切换回上一版程序并重启？保留当前曲库的最新内容。'))run('rollback')
  }
  state=await request('/management')
  $('activeDir').textContent=state.dir
  $('runningVersion').textContent=state.sha?.slice(0,8)||'本地副本'
  $('undoVersion').hidden=!state.rollback
  $('checkVersion').disabled=$('releaseTrack').disabled=!state.updates
  if(!state.updates)$('runningVersion').textContent+=' · 请从 GitHub 克隆后更新'
  if(state.platform==='win32'){
    $('folderPath').placeholder='D:\\TabPlatformData'
    $('releaseTrack').value='main'
  }
  if(state.notice&&!sessionStorage.getItem('seen-'+state.notice+state.sha+state.dir)){
    toast(state.notice)
    sessionStorage.setItem('seen-'+state.notice+state.sha+state.dir,'1')
  }
  if(state.first&&!sessionStorage.getItem('welcome-'+state.dir)){
    sessionStorage.setItem('welcome-'+state.dir,'1')
    $('archive').click()
    panel('location')
  }
}
