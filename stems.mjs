import {createReadStream,existsSync,statSync,mkdirSync,rmSync,statfsSync} from 'node:fs'
import {open} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'

const python=resolve(process.env.TAB_ROOT||'.',process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python')
const hashOK=key=>/^[a-f0-9]{64}$/.test(key)
const fail=message=>{throw Object.assign(Error(message),{status:400})}

function launch(args,onData){
  const child=spawn(python,['-u','separate.py',...args],{windowsHide:true,stdio:['ignore','pipe','pipe']})
  const lines=createInterface({input:child.stdout})
  let message
  lines.on('line',line=>{
    try{
      const update=JSON.parse(line)
      if(update.error)message=update.error
      else onData(update)
    }catch{/* Library diagnostic output */}
  })
  child.stderr.on('data',data=>console.error(data.toString().trimEnd()))
  const done=new Promise((ok,reject)=>{
    child.on('error',reject)
    child.on('close',code=>code===0?ok():reject(Error(message||'分轨环境启动失败，请检查 Python 虚拟环境')))
  })
  return {child,done}
}

export function stemService(dir,db,install){
  db.exec('CREATE TABLE IF NOT EXISTS separations (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
  const list=()=>db.prepare('SELECT body FROM separations ORDER BY rowid DESC').all().map(r=>JSON.parse(r.body))
  const store=job=>db.prepare('INSERT OR REPLACE INTO separations VALUES (?,?)').run(job.id,JSON.stringify(job))
  for(const j of list())if(j.state==='running')store({...j,state:'failed',stage:'上次任务已中断，可重试'})
  let active,probe
  async function environment(){
    if(!existsSync(python)||process.env.TAB_DISABLE_MODELS==='1')return {models:[],error:'未配置本地推理环境，仍可导入分轨和混音'}
    if(!probe){
      let result
      const {done,child}=launch(['probe'],data=>result=data)
      const timeout=setTimeout(()=>child.kill(),45000)
      probe=done.then(()=>result||{models:[],error:'未检测到可用后端'})
        .catch(e=>({models:[],error:e.message})).finally(()=>{clearTimeout(timeout);probe=null})
    }
    return probe
  }
  async function execute(job){
    const tmp=join(dir,job.id)
    try{
      mkdirSync(tmp)
      const source=join(dir,job.hash)
      const worker=launch([job.model,job.device,source,tmp],data=>{
        Object.assign(job,data)
        store(job)
      })
      active.child=worker.child
      await worker.done
      const tracks=[]
      for(const name of job.names){
        if(job.cancelled)throw Error()
        if(!['drums','bass','other','vocals','guitar','piano'].includes(name))fail('未知声部')
        const path=join(tmp,name+'.wav')
        if(statSync(path).size!==44+job.frames*4)fail('分轨长度不一致')
        const hash=createHash('sha256')
        for await(const chunk of createReadStream(path))hash.update(chunk)
        const key=hash.digest('hex')
        install(path,key)
        tracks.push({name,file:{name:name+'.wav',type:'audio/wav',hash:key},gain:100,pan:0,level:job.levels[tracks.length]})
      }
      if(job.cancelled)throw Error()
      Object.assign(job,{tracks,state:'done',stage:'完成',progress:100})
    }catch(e){
      job.state=job.cancelled?'cancelled':'failed'
      job.stage=job.cancelled?'已取消':e.message
    }finally{
      active=null
      store(job)
      rmSync(tmp,{recursive:true,force:true,maxRetries:3})
    }
  }
  return {
    environment,
    async command(params){
      const hash=params.get('hash'),op=params.get('op')
      if(!hashOK(hash)||!existsSync(join(dir,hash)))fail('找不到源音频')
      if(op==='list')return list().filter(j=>j.hash===hash)
      if(op==='cancel'){
        if(active?.job.id!==params.get('id')||active?.job.hash!==hash)fail('任务已结束')
        active.job.cancelled=true
        active.child?.kill()
        return {ok:true}
      }
      const model=params.get('model'),device=params.get('device')
      if(op!=='start'||!['four','six'].includes(model)||!['cpu','cuda'].includes(device))fail('无效的分轨参数')
      if(active)fail('当前有分轨任务运行，请稍后重试')
      if(!existsSync(python)||process.env.TAB_DISABLE_MODELS==='1')fail('本机没有可用的推理环境')
      const {bavail,bsize}=statfsSync(dir)
      if(bavail*bsize<512*1024**2)fail('磁盘空间不足 512 MiB')
      const job={id:randomUUID(),hash,model,device,state:'running',stage:'准备中',progress:0,created:Date.now()}
      active={job}
      store(job)
      active.done=execute(job).catch(console.error)
      return job
    },
    close(){
      active?.child?.kill()
      if(active)active.done.finally(()=>db.close())
      else db.close()
    }
  }
}

// All assets use the same PCM format. One HTTP stream drives playback, seeks and export.
export async function mix(req,res,params,file){
  const parts=params.getAll('t')
  if(!parts.length||parts.length>16)fail('需要 1–16 条分轨')
  const tracks=[]
  try{
    let size
    for(const part of parts){
      const [key,l,r]=part.split(',')
      if(!hashOK(key)||![l,r].every(v=>+v>=0&&+v<=2))fail('分轨参数无效')
      const fd=await open(file(key),'r')
      tracks.push({fd,left:+l,right:+r})
      const info=await fd.stat()
      const h=Buffer.alloc(44)
      await fd.read(h,0,44,0)
      if(h.toString('ascii',0,4)!=='RIFF'||h.toString('ascii',36,40)!=='data'||h.readUInt16LE(20)!==1||
         h.readUInt16LE(22)!==2||h.readUInt32LE(24)!==44100||h.readUInt16LE(34)!==16||
         info.size!==44+h.readUInt32LE(40)||info.size%4||size&&size!==info.size)fail('分轨格式或长度不一致')
      size=info.size
      tracks.at(-1).header=h
    }
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
    const start=range?+range[1]:0,end=range?.[2]?Math.min(+range[2],size-1):size-1
    if(start>end){res.writeHead(416);res.end();return}
    if(range)res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
    if(params.has('export'))res.setHeader('Content-Disposition','attachment; filename="backing.wav"')
    res.writeHead(range?206:200,{'Content-Type':'audio/wav','Content-Length':end-start+1,'Accept-Ranges':'bytes'})
    async function* pcm(){
      if(start<44)yield tracks[0].header.subarray(start,Math.min(44,end+1))
      const audible=tracks.filter(t=>t.left||t.right)
      for(let pos=Math.max(44,start-start%4);pos<=end;){
        const len=Math.min(131072,Math.ceil((end+1-pos)/4)*4)
        const out=Buffer.alloc(len)
        const sum=new Float32Array(len/2)
        await Promise.all(audible.map(async({fd,left,right})=>{
          const block=Buffer.alloc(len)
          const {bytesRead}=await fd.read(block,0,len,pos)
          if(bytesRead!==len)fail('分轨文件读取不完整')
          for(let i=0;i<len;i+=4){
            sum[i/2]+=block.readInt16LE(i)*left
            sum[i/2+1]+=block.readInt16LE(i+2)*right
          }
        }))
        for(let i=0;i<sum.length;i++)out.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(sum[i]))),2*i)
        yield out.subarray(Math.max(0,start-pos),Math.min(len,end-pos+1))
        pos+=len
      }
    }
    await pipeline(Readable.from(pcm()),res)
  }finally{await Promise.all(tracks.map(t=>t.fd.close()))}
}
