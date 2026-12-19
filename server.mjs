import {controls} from './control.mjs'
import {inventory,compare,verify,merge,advance,backup} from './transfer.mjs'
import {macArchive,macPlan} from './portable.mjs'
import {createServer} from 'node:http'
import {stemService,mix} from './stems.mjs'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {join,extname,resolve} from 'node:path'
import {readdirSync,mkdirSync,existsSync,statSync,statfsSync,renameSync,rmSync,createReadStream,createWriteStream,openSync,readSync,closeSync} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {Readable,Transform} from 'node:stream'
import {fileURLToPath} from 'node:url'

const digest=()=>createHash('sha256')
function check(ok,message='无效的资料格式',status=400){
  if(!ok)throw Object.assign(new Error(message),{status})
}
const idOK=id=>typeof id==='string' && /^[a-f0-9-]{36}$/.test(id)
function assets(songs){
  const keys=new Set()
  const visit=x=>{
    if(!x||typeof x!=='object')return
    for(const [k,v] of Object.entries(x)){
      if(k==='hash'){
        check(typeof v==='string' && /^[a-f0-9]{64}$/.test(v))
        keys.add(v)
      }else visit(v)
    }
  }
  for(const s of songs){
    check(idOK(s.id)&&typeof s.title==='string'&&s.title.trim()&&Array.isArray(s.books)&&Array.isArray(s.media))
    check(s.rev===undefined||idOK(s.rev))
    check(!s.book||s.books.some(b=>b.id===s.book))
    check(!s.mediaId||s.media.some(m=>m.id===s.mediaId))
    for(const b of s.books){
      check(idOK(b.id)&&typeof b.name==='string'&&Array.isArray(b.revisions)&&b.revisions.length)
      check(['image','score'].includes(b.kind))
      check(!b.page||b.revisions.at(-1).some(p=>p.id===b.page))
      for(const pages of b.revisions){
        check(Array.isArray(pages)&&pages.length)
        for(const p of pages){
          check(idOK(p.id)&&p.file?.hash&&Array.isArray(p.marks)&&[0,1,2,3].includes(p.turn))
          for(const mark of p.marks)check(idOK(mark.id)&&mark.rect?.length===4&&mark.rect.every(Number.isFinite))
        }
      }
    }
    for(const m of s.media){
      check(idOK(m.id)&&m.file?.hash)
      if(m.groups===undefined)continue
      check(Array.isArray(m.groups)&&(!m.group||m.groups.some(g=>g.id===m.group)))
      for(const g of m.groups){
        check(idOK(g.id)&&g.source===m.file.hash&&g.sampleRate===44100&&g.start===0)
        check(Array.isArray(g.tracks)&&g.tracks.length>=1&&g.tracks.length<=16&&Array.isArray(g.presets))
        const settings=t=>Number.isInteger(t.gain)&&t.gain>=0&&t.gain<=150&&Number.isInteger(t.pan)&&Math.abs(t.pan)<=100
        for(const t of g.tracks)check(t.file?.hash&&typeof t.name==='string'&&settings(t))
        for(const p of g.presets)check(Array.isArray(p.settings)&&p.settings.length===g.tracks.length&&p.settings.every(settings))
      }
    }
    visit(s)
  }
  return keys
}
const mime={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css','.woff2':'font/woff2','.jpg':'image/jpeg','.wav':'audio/wav','.json':'application/json','.mp4':'video/mp4'}
async function sendFile(req,res,path,type){
  check(existsSync(path),'找不到文件',404)
  const size=statSync(path).size
  const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
  const start=match?+match[1]:0,end=match?.[2]?Math.min(+match[2],size-1):size-1
  check(start<=end,'无效范围',416)
  if(match)res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
  res.writeHead(match?206:200,{'Content-Type':type||mime[extname(path)]||'application/octet-stream','Content-Length':end-start+1,'Accept-Ranges':'bytes'})
  await pipeline(createReadStream(path,{start,end}),res)
}
export function library(dir,config){
  const session=randomUUID()
  let restarting=false,plan
  mkdirSync(dir,{recursive:true})
  const db=new DatabaseSync(join(dir,'library.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS songs(id TEXT PRIMARY KEY, body TEXT NOT NULL)')
  const rows=()=>db.prepare('SELECT body FROM songs ORDER BY rowid DESC').all().map(r=>JSON.parse(r.body))
  const read=id=>db.prepare('SELECT body FROM songs WHERE id=?').get(id)?.body
  const put=s=>db.prepare('INSERT OR REPLACE INTO songs VALUES (?,?)').run(s.id,JSON.stringify(s))
  const file=key=>join(dir,key)
  function install(tmp,key){
    if(!existsSync(file(key)))renameSync(tmp,file(key))
  }
  const stems=stemService(dir,db,install)
  db.exec('CREATE TABLE IF NOT EXISTS snapshots(day TEXT PRIMARY KEY, body TEXT NOT NULL)')
  const manage=config&&controls(config,dir,db,assets,check)
  const snapshots=()=>db.prepare('SELECT day FROM snapshots ORDER BY day DESC').all().map(r=>r.day)
  const snapshot=day=>JSON.parse(db.prepare('SELECT body FROM snapshots WHERE day=?').get(day)?.body||'[]')
  const recycle=join(dir,'recycle')
  function storage(op){
    const live=assets(rows())
    for(const day of snapshots())for(const key of assets(snapshot(day)))live.add(key)
    for(const row of db.prepare('SELECT body FROM separations').all()){
      const job=JSON.parse(row.body)
      live.add(job.hash)
      for(const t of job.tracks||[])live.add(t.file.hash)
    }
    const hashes=root=>existsSync(root)?readdirSync(root,{withFileTypes:true}).filter(f=>f.isFile()&&/^[a-f0-9]{64}$/.test(f.name)).map(f=>f.name):[]
    const unused=hashes(dir).filter(k=>!live.has(k)&&Date.now()-statSync(file(k)).mtimeMs>7*86400000)
    const trash=hashes(recycle)
    if(op==='recycle'){
      mkdirSync(recycle,{recursive:true})
      for(const k of unused)if(!existsSync(join(recycle,k)))renameSync(file(k),join(recycle,k))
    }else if(op==='recover'){
      for(const k of trash)install(join(recycle,k),k)
    }
    if(op)return {ok:true}
    return {days:snapshots(),unused:unused.length,bytes:unused.reduce((n,k)=>n+statSync(file(k)).size,0),trash:trash.length}
  }
  // Immutable assets and a single query snapshot keep the export consistent during playback.
  async function* pack(songs,known){
    const files=[...assets(songs)].filter(k=>!known?.has(k)).map(hash=>({hash,size:statSync(file(hash)).size}))
    const meta=Buffer.from(JSON.stringify({format:known?'TabDelta/1':'TabPlatform/1',songs,files}))
    check(meta.length<=32*1024*1024,'资料清单过大，请分曲导出')
    const header=Buffer.alloc(36)
    header.writeUInt32BE(meta.length)
    digest().update(meta).digest().copy(header,4)
    yield header
    yield meta
    for(const {hash} of files)yield* createReadStream(file(hash))
  }
  async function unpack(path){
    const fd=openSync(path,'r')
    let meta,offset
    try{
      const head=Buffer.alloc(36)
      check(readSync(fd,head)===36)
      const n=head.readUInt32BE()
      check(n>0&&n<=32*1024*1024)
      const buf=Buffer.alloc(n)
      check(readSync(fd,buf)===n&&digest().update(buf).digest().equals(head.subarray(4)),'清单损坏')
      meta=JSON.parse(buf.toString())
      offset=36+n
    }finally{closeSync(fd)}
    const delta=meta.format==='TabDelta/1'
    check((delta||meta.format==='TabPlatform/1')&&Array.isArray(meta.files)&&Array.isArray(meta.songs),'不支持的资料包版本')
    const keys=assets(meta.songs)
    check(new Set(meta.songs.map(s=>s.id)).size===meta.songs.length,'清单中歌曲重复')
    let total=offset
    for(const {hash,size} of meta.files){
      check(keys.delete(hash)&&Number.isSafeInteger(size)&&size>0)
      total+=size
    }
    if(delta)for(const key of keys)await verify(file(key),key,check)
    check((delta||!keys.size)&&total===statSync(path).size,'文件缺失或长度异常')
    const {bavail,bsize}=statfsSync(dir)
    check(bavail*bsize>total-offset,'剩余空间不足')
    const staging=file(randomUUID())
    mkdirSync(staging)
    let result
    try{
      for(const {hash,size} of meta.files){
        const h=digest()
        await pipeline(createReadStream(path,{start:offset,end:offset+size-1}),new Transform({
          transform(chunk,_,cb){h.update(chunk);cb(null,chunk)}
        }),createWriteStream(join(staging,hash)))
        check(h.digest('hex')===hash,'素材校验失败，资料库未变更')
        offset+=size
      }
      for(const {hash} of meta.files)if(existsSync(file(hash)))await verify(file(hash),hash,check)
      if(delta)backup(db,dir)
      for(const key of keys)check(existsSync(file(key)),'素材已移动，请重新导出清单')
      for(const {hash} of meta.files)install(join(staging,hash),hash)
      db.exec('BEGIN IMMEDIATE')
      try{
        result=merge(meta.songs,rows(),put,delta)
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
    }finally{rmSync(staging,{recursive:true,force:true})}
    return result
  }
  const server=createServer(async(req,res)=>{
    if(restarting){res.writeHead(503,{Connection:'close'});res.end();return}
    const host='127.0.0.1:'+req.socket.localPort
    const json=x=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(x))}
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('X-Frame-Options','DENY')
    try{
      check(req.headers.host===host&&(!req.headers.origin||req.headers.origin==='http://'+host),'仅支持本机访问',403)
      const url=new URL(req.url,'http://'+host),p=url.pathname
      res.setHeader('X-Library',session)
      if(req.method==='GET'){
        if(p==='/management')return json(manage?await manage({action:'info'}):{dir:resolve(dir)})
        if(p==='/inventory'){
          res.setHeader('Content-Disposition','attachment; filename="Receiver.tabindex"')
          return json(inventory(rows(),assets,file))
        }
        if(p==='/delta'){
          check(plan&&plan.id===url.searchParams.get('id')&&plan.until>Date.now(),'请重新载入接收端清单')
          res.setHeader('Content-Disposition','attachment; filename="TabPlatform.tabdelta"')
          return await pipeline(Readable.from(pack(plan.selected,plan.known)),res)
        }
        if(p==='/library.zip'){
          const songs=rows()
          const files=[...assets(songs)].map(sha=>({path:file(sha),name:'library-data/'+sha,sha}))
          res.setHeader('Content-Type','application/zip')
          res.setHeader('Content-Disposition','attachment; filename="TabPlatform-Library.zip"')
          return await pipeline(Readable.from(macArchive({files},songs),{objectMode:false}),res)
        }
        if(p==='/mix.wav')return await mix(req,res,url.searchParams,file)
        if(p==='/environment'){
          const {bavail,bsize}=statfsSync(dir)
          return json({os:process.platform,arch:process.arch,free:Math.floor(bavail*bsize/2**30)})
        }
        if(p==='/songs')return json(rows())
        if(p==='/storage')return json(storage())
        if(p==='/mac.zip'||p==='/mac-info'){
          const songs=rows()
          const plan=macPlan(songs,assets(songs),file)
          if(p==='/mac-info'){
            const {bytes,pending,count,error}=plan
            return json({bytes,pending,count,error})
          }
          check(!plan.error,plan.error)
          res.setHeader('Content-Type','application/zip')
          res.setHeader('Content-Disposition','attachment; filename="TabPlatform-Mac-arm64.zip"')
          return await pipeline(Readable.from(macArchive(plan,songs),{objectMode:false}),res)
        }
        if(p==='/sonivox.sf2')return await sendFile(req,res,'node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2')
        if(p==='/export'){
          const id=url.searchParams.get('id')
          const day=url.searchParams.get('day'),since=Number(url.searchParams.get('since'))
          const songs=(day?snapshot(day):rows()).filter(s=>(!id||s.id===id)&&(!since||s.updated>=since))
          check(songs.length,'没有可导出的歌曲')
          res.setHeader('Content-Disposition','attachment; filename="TabPlatform.tabpack"')
          return await pipeline(Readable.from(pack(songs)),res)
        }
        if(/^\/asset\/[a-f0-9]{64}$/.test(p)){
          const type=url.searchParams.get('type')
          return await sendFile(req,res,file(p.slice(7)),/^(audio|video|image)\/[a-z0-9.+-]+$/.test(type)&&type!=='image/svg+xml'?type:'application/octet-stream')
        }
        const vendor={'/pdf.mjs':'pdfjs-dist/build/pdf.min.mjs','/pdf.worker.mjs':'pdfjs-dist/build/pdf.worker.min.mjs','/alpha.js':'@coderline/alphatab/dist/alphaTab.min.js','/font/Bravura.woff2':'@coderline/alphatab/dist/font/Bravura.woff2'}
        if(vendor[p])return await sendFile(req,res,'node_modules/'+vendor[p])
        if(p==='/demo')return await sendFile(req,res,'public/index.html')
        if(/^\/(demo\/)?[\w-]+\.(js|css|wav|jpg|json|mp4)$/.test(p)&&!p.startsWith('/library.'))return await sendFile(req,res,'public'+p)
        check(['/','/library.js','/library.css'].includes(p),'页面不存在',404)
        return await sendFile(req,res,p==='/'?'web/index.html':'web'+p)
      }
      check(req.method==='POST'&&req.headers['x-tab']==='1','请求无效',403)
      check(!req.headers['x-library']||req.headers['x-library']===session,'资料库已切换，请刷新此页面',409)
      if(p==='/management'||p==='/compare'){
        check(Number(req.headers['content-length'])<=16*1024*1024,'清单过大')
        const buf=[]
        for await(const chunk of req)buf.push(chunk)
        let data
        try{data=JSON.parse(Buffer.concat(buf))}catch{check(false,'无法读取清单')}
        if(p==='/compare'){
          plan={...compare(data,rows(),assets,file,check),id:randomUUID(),until:Date.now()+15*60000}
          return json({...plan.summary,id:plan.id})
        }
        check(manage&&req.headers['x-library']===session,'请通过启动器打开平台并刷新页面')
        const result=await manage(data)
        if(!result.change)return json(result)
        restarting=true
        res.setHeader('Connection','close')
        res.once('finish',()=>server.close(()=>process.send({change:result.change},()=>process.disconnect())))
        return json({restarting:true})
      }
      if(p==='/recycle'||p==='/recover')return json(storage(p.slice(1)))
      if(p==='/stem-device')return json(await stems.environment())
      if(p==='/stems')return json(await stems.command(url.searchParams))
      if(p==='/asset'||p==='/import'){
        const tmp=file(randomUUID()),h=digest()
        const {bavail,bsize}=statfsSync(dir)
        check(+req.headers['content-length']>0&&+req.headers['content-length']<bavail*bsize,'空文件或可用空间不足')
        try{
          await pipeline(req,new Transform({transform(chunk,_,cb){h.update(chunk);cb(null,chunk)}}),createWriteStream(tmp))
          if(p==='/import')return json(await unpack(tmp))
          const hash=h.digest('hex')
          install(tmp,hash)
          return json({hash})
        }finally{rmSync(tmp,{force:true})}
      }
      check(p==='/songs'&&+req.headers['content-length']<32*1024*1024,'清单过大')
      const chunks=[]
      for await(const chunk of req)chunks.push(chunk)
      const s=JSON.parse(Buffer.concat(chunks))
      for(const key of assets([s]))check(existsSync(file(key)),'素材丢失')
      const prev=read(s.id)
      check((prev?JSON.parse(prev).rev:undefined)===s.rev,'另一窗口已更新，请刷新后再试',409)
      if(prev){
        const day=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
        if(!db.prepare('SELECT 1 FROM snapshots WHERE day=?').get(day)){
          db.prepare('INSERT INTO snapshots VALUES(?,?)').run(day,JSON.stringify(rows()))
          db.exec('DELETE FROM snapshots WHERE day NOT IN (SELECT day FROM snapshots ORDER BY day DESC LIMIT 14)')
        }
      }
      advance(s,prev&&JSON.parse(prev))
      s.rev=randomUUID()
      put(s)
      json({rev:s.rev})
    }catch(e){
      if(!res.headersSent){res.statusCode=e.status||400;json({error:e.status?e.message:'读取或保存失败，请检查文件和磁盘空间'})}
      else res.destroy()
    }
  })
  server.on('close',()=>stems.close())
  return server
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.includes('--managed')&&process.send){
    const config=JSON.parse(process.env.TAB_CONTROL)
    process.on('disconnect',()=>process.exit())
    library(config.dir,config).listen(config.port,'127.0.0.1',()=>process.send({ready:true}))
  }else{
    const {supervise}=await import('./supervisor.mjs')
    supervise(process.cwd(),()=>console.log('TabPlatform http://127.0.0.1:5174/'))
  }
}
