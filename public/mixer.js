const $=id=>document.getElementById(id)
const labels={vocals:'人声',drums:'鼓',bass:'贝斯',guitar:'吉他',piano:'钢琴',other:'其他乐器'}
const types={four:'四轨',six:'六轨',import:'导入'}
const group=m=>m?.groups?.find(g=>g.id===m.group)
const name=g=>types[g.model]+' · '+new Date(g.created).toLocaleString('zh-CN')
const params=tracks=>tracks.map(({gain,pan,mute,solo})=>({gain,pan,mute,solo}))
function mixURL(g){
  const solo=g.tracks.some(t=>t.solo)
  const values=g.tracks.map(t=>{
    const v=t.mute||solo&&!t.solo?0:t.gain/100
    const left=v*Math.min(1,1-t.pan/100),right=v*Math.min(1,1+t.pan/100)
    return 't='+t.file.hash+','+left.toFixed(5)+','+right.toFixed(5)
  })
  return '/mix.wav?'+values.join('&')
}
export const mixed=m=>!!(m?.mix&&group(m))
export const mixSource=m=>mixURL(group(m))
export async function detect(request){
  const info=await request('/stem-device','')
  const available=info.models.map(key=>types[key]).join('、')
  const message=info.error||(!available?'未找到校验通过的模型，请按 P4 说明安装权重':
    (info.device==='cuda'?info.gpu+' · CUDA':'CPU 模式，分离可能较慢'+(info.mps?'，MPS 尚未验证':''))+' · 可用模型：'+available)
  return {...info,message}
}
// Normalize imported sources once. The server can then mix fixed-size blocks without Python.
function pcmFile(buffer,count){
  const bytes=new ArrayBuffer(44+count*4)
  const view=new DataView(bytes)
  const tag=(i,str)=>[...str].forEach((ch,j)=>view.setUint8(i+j,ch.charCodeAt(0)))
  tag(0,'RIFF');tag(8,'WAVEfmt ');tag(36,'data')
  for(const [i,n] of [[4,count*4+36],[16,16],[24,44100],[28,176400],[40,count*4]])view.setUint32(i,n,true)
  for(const [i,n] of [[20,1],[22,2],[32,4],[34,16]])view.setUint16(i,n,true)
  const l=buffer.getChannelData(0),r=buffer.numberOfChannels>1?buffer.getChannelData(1):l
  const value=v=>Math.max(-32768,Math.min(32767,Math.round(v*32768)))
  for(let i=0;i<Math.min(count,l.length);i++){
    view.setInt16(44+i*4,value(l[i]),true)
    view.setInt16(46+i*4,value(r[i]),true)
  }
  return new File([bytes],'track.wav',{type:'audio/wav'})
}
export function mixer({player,request,save,upload,url,refresh,toast,prepare}){
  let m,env,poll,jobId,serial=0
  const notice=t=>$('mixNotice').textContent=t
  const action=(id,fn,event='click')=>$(id).addEventListener(event,async e=>{
    try{await fn(e)}catch(err){notice(err.message)}
  })
  const command=(op,extra='')=>request('/stems?hash='+m.file.hash+'&op='+op+extra,'')
  function button(text,fn){
    const b=document.createElement('button')
    b.textContent=text;b.onclick=fn
    return b
  }
  function slider(title,min,max,value,show,change){
    const label=document.createElement('label'),input=document.createElement('input')
    const titleNode=document.createElement('span')
    input.type='range';input.min=min;input.max=max;input.value=value
    input.oninput=()=>titleNode.textContent=title+' '+show(+input.value)
    input.onchange=()=>change(+input.value)
    input.oninput()
    label.append(titleNode,input)
    return label
  }
  function updateButtons(){
    $('audition').textContent=player.paused?'▶ 试听':'暂停'
    $('mixer').textContent=mixed(m)?'混音中 · 调整':'分轨与混音'
    $('mixer').classList.toggle('on',mixed(m))
  }
  player.addEventListener('play',updateButtons)
  player.addEventListener('pause',updateButtons)
  function draw(){
    if(!m)return
    const g=group(m)
    updateButtons()
    $('mixSource').textContent=m.file.name+'　/　'+(mixed(m)?'混音伴奏':'原曲')
    for(const key of ['groups','toggleMix','channels','mixPresets','bounce'])$(key).hidden=!g
    $('channels').replaceChildren()
    if(!g)return
    $('groups').replaceChildren(...m.groups.map((v,i)=>new Option((i+1)+' · '+name(v),v.id)))
    $('groups').value=g.id
    $('bounce').href=mixURL(g)+'&export=1'
    $('bounce').download=m.file.name.replace(/\.[^.]*$/,'')+'-伴奏.wav'
    $('toggleMix').textContent=mixed(m)?'切换原曲':'使用混音'
    for(const t of g.tracks){
      const row=document.createElement('div'),title=document.createElement('strong')
      title.textContent=labels[t.name]||t.name
      if(t.level<=-30){
        const hint=document.createElement('small')
        hint.textContent='信号很弱'
        hint.title='整轨平均电平相对原曲 '+t.level+' dB，可能没有该声部或分离不充分，建议独奏核对。'
        title.append(hint)
      }
      row.className='channel'
      const mute=button('静音',()=>{t.mute=!t.mute;apply()})
      const solo=button('独奏',()=>{t.solo=!t.solo;apply()})
      mute.classList.toggle('muted',!!t.mute)
      solo.classList.toggle('on',!!t.solo)
      mute.setAttribute('aria-pressed',!!t.mute)
      solo.setAttribute('aria-pressed',!!t.solo)
      const gain=slider('音量',0,150,t.gain,v=>v+'%',v=>{t.gain=v;apply()})
      const pan=slider('声像',-100,100,t.pan,v=>v===0?'居中':(v<0?'左':'右')+Math.abs(v),v=>{t.pan=v;apply()})
      const download=document.createElement('a')
      download.href=url(t.file);download.download=t.name+'.wav';download.textContent='单轨'
      row.append(title,mute,solo,gain,pan,download)
      $('channels').append(row)
    }
    $('mixList').replaceChildren(...g.presets.map((p,i)=>new Option(p.name,i)))
    if(!g.presets.length)$('mixList').add(new Option('暂无预设',''))
    $('applyMix').disabled=$('deleteMix').disabled=!g.presets.length
  }
  function apply(enabled=true){
    m.mix=enabled
    refresh()
    draw()
    return save()
  }
  async function attach(data){
    const g={...data,start:0,sampleRate:44100,source:m.file.hash,presets:[]}
    m.groups??=[]
    m.groups.push(g);m.group=g.id
    await apply()
  }
  async function pollJobs(){
    clearTimeout(poll)
    const token=serial
    const jobs=await command('list')
    if(token!==serial||!m)return
    const active=jobs.find(j=>j.state==='running')
    $('jobRow').hidden=!active
    $('separate').disabled=!!active||!env?.models.length
    if(active){
      jobId=active.id
      $('jobState').textContent=types[active.model]+' · '+active.stage+' '+active.progress+'%'
      $('jobProgress').value=active.progress
      poll=setTimeout(()=>pollJobs().catch(err=>notice(err.message)),900)
    }else if(jobs[0]&&jobs[0].state!=='done')notice(jobs[0].stage+'，可以重新开始')
    $('results').replaceChildren()
    for(const j of jobs.filter(j=>j.state==='done'&&!m.groups?.some(g=>g.id===j.id))){
      const add=async()=>{
        if(token!==serial||m.groups?.some(g=>g.id===j.id))return
        await attach({id:j.id,created:j.created,tracks:j.tracks,model:j.model,device:j.device,frames:j.frames,
          engine:'Demucs 4.0.1',weights:j.model==='six'?'5c90dfd2':'955717e8',overlap:.25,shifts:0})
        if(token!==serial)return
        if($('mixDialog').open)notice('分轨已保存。切换原曲可对照试听。')
        else toast('分轨已完成，已关联当前伴奏')
        $('results').replaceChildren()
      }
      if(j.id===jobId){jobId=null;await add()}
      else $('results').append(button('载入本机结果 · '+name(j),add))
    }
  }
  action('mixer',async()=>{
    notice('')
    $('mixName').value=''
    $('modelPanel').hidden=!env
    draw()
    $('mixDialog').showModal()
    await pollJobs()
  })
  action('dismissMix',()=>$('mixDialog').close())
  action('audition',async()=>{
    if(player.paused){prepare();await player.play()}
    else player.pause()
  })
  action('toggleMix',()=>apply(!m.mix))
  action('groups',e=>{m.group=e.target.value;return apply()},'change')
  action('saveMix',async()=>{
    const g=group(m),name=$('mixName').value.trim()
    if(!name||g.presets.some(p=>p.name===name))return notice('请填写不重复的预设名')
    g.presets.push({name,settings:params(g.tracks)})
    $('mixName').value=''
    draw()
    $('mixList').selectedIndex=g.presets.length-1
    await save();notice('已保存混音预设')
  })
  action('applyMix',()=>{
    const g=group(m),preset=g.presets[+$('mixList').value]
    g.tracks.forEach((t,i)=>Object.assign(t,{mute:false,solo:false},preset.settings[i]))
    return apply()
  })
  action('deleteMix',()=>{
    if(!confirm('移除当前混音预设？'))return
    group(m).presets.splice(+$('mixList').value,1)
    draw();return save()
  })
  action('importTracks',()=>$('trackFiles').click())
  action('trackFiles',async e=>{
    const files=[...e.target.files],token=serial
    e.target.value=''
    if(!files.length)return
    if(files.length>16)return notice('一次最多导入 16 条分轨')
    const context=new OfflineAudioContext(2,1,44100)
    const tracks=[]
    const duration=player.duration
    let frames
    $('importTracks').disabled=true
    try{
      for(const f of files){
        notice('正在导入 '+f.name)
        if(f.size>320*1024**2)throw Error('单轨文件超过 320 MiB')
        const buffer=await context.decodeAudioData(await f.arrayBuffer())
        if(token!==serial)return
        frames??=buffer.length
        if(buffer.numberOfChannels>2||buffer.duration>1200)throw Error('请使用 20 分钟以内的单声道或双声道文件')
        if(Math.abs(duration-buffer.duration)>.25||Math.abs(buffer.length-frames)>4410)
          throw Error('时长不匹配。请用同起点、同长度的分轨和原曲。')
        const original=await upload(f)
        const file=await upload(pcmFile(buffer,frames))
        if(token!==serial)return
        tracks.push({name:f.name.replace(/\.[^.]+$/,''),file,original,gain:100,pan:0})
      }
      await attach({id:crypto.randomUUID(),created:Date.now(),model:'import',tracks,frames})
      notice('已导入 '+tracks.length+' 条分轨')
    }finally{$('importTracks').disabled=false}
  },'change')
  action('detect',async()=>{
    $('modelPanel').hidden=false
    $('detect').disabled=true
    $('capability').textContent='正在检查模型文件和计算设备…'
    try{
      env=await detect(request)
      $('capability').textContent=env.message+'。四轨的其他乐器包含吉他。六轨为实验功能，吉他和钢琴可能串音。'
      for(const opt of $('model').options)opt.disabled=!env.models.includes(opt.value)
      $('model').value=env.models[0]||''
      if(m)await pollJobs()
    }finally{$('detect').disabled=false}
  })
  action('separate',async()=>{
    if(!env?.models.includes($('model').value))return
    if(env.device==='cpu'&&!confirm('当前使用 CPU，分离可能耗时较长。继续？'))return
    const token=serial
    $('separate').disabled=true
    try{
      notice('')
      const job=await command('start','&model='+$('model').value+'&device='+env.device)
      if(token!==serial)return
      jobId=job.id
      await pollJobs()
    }catch(err){$('separate').disabled=false;throw err}
  })
  action('cancelJob',async()=>{await command('cancel','&id='+jobId);notice('正在取消任务…')})
  return {
    bind(next){
      clearTimeout(poll);serial++
      m=next;jobId=null
      $('results').replaceChildren()
      $('jobRow').hidden=true
      $('mixer').hidden=!m
      updateButtons()
    }
  }
}
