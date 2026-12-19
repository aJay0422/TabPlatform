import {createHash,randomUUID} from 'node:crypto'
import {createReadStream,statSync,existsSync,mkdirSync,lstatSync} from 'node:fs'
import {join} from 'node:path'

const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const valid=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const history=s=>Array.isArray(s.lineage)?s.lineage.filter(valid).slice(-128):[]
export function advance(song,old){
  delete song.copyOf
  if(old)song.lineage=[...history(old),sha(old)].slice(-128)
  else delete song.lineage
}
export function inventory(songs,assets,file){
  const data={format:'TabIndex/1',songs:songs.map(s=>[s.id,sha(s)]),
    seen:songs.map(s=>s.source).filter(valid),files:[...assets(songs)].filter(key=>existsSync(file(key)))}
  return {...data,checksum:sha(data)}
}

export function compare(index,songs,assets,file,check){
  const {checksum,...data}=index
  check(data.format==='TabIndex/1'&&checksum===sha(data)&&Array.isArray(data.songs)&&
    Array.isArray(data.files)&&data.files.every(valid)&&Array.isArray(data.seen),'请选择接收端导出的完整 .tabindex 清单')
  const remote=new Map(data.songs),stamps=new Set(remote.values()),known=new Set(data.files),seen=new Set(data.seen)
  let added=0,changed=0,uncertain=0
  const selected=songs.filter(s=>{
    const old=remote.get(s.id),stamp=sha(s)
    if(s.copyOf&&stamps.has(s.copyOf)||seen.has(stamp))return false
    if(stamp===old&&!Array.from(assets([s])).some(key=>!known.has(key)))return false
    if(!old)added++
    else if(history(s).includes(old))changed++
    else uncertain++
    return true
  })
  const missing=[...assets(selected)].filter(k=>!known.has(k))
  const bytes=missing.reduce((n,k)=>n+statSync(file(k)).size,0)
  return {selected,known,summary:{added,changed,uncertain,bytes,files:missing.length}}
}

export async function verify(path,key,check){
  check(existsSync(path)&&lstatSync(path).isFile(),'缺少资料库素材，请从原设备重新导出')
  const h=createHash('sha256')
  for await(const chunk of createReadStream(path))h.update(chunk)
  check(h.digest('hex')===key,'已有素材校验失败，未更改歌曲')
}

export function backup(db,dir){
  const folder=join(dir,'backups')
  mkdirSync(folder,{recursive:true})
  const path=join(folder,'before-'+Date.now()+'-'+randomUUID().slice(0,8)+'.sqlite')
  db.prepare('VACUUM INTO ?').run(path)
  return path
}

// Only replace a local song when its entire saved state is an ancestor.
export function merge(songs,current,put,delta){
  const local=new Map(current.map(s=>[s.id,s]))
  const seen=new Set(current.map(s=>s.source))
  const stamps=new Set(current.map(sha))
  let added=0,updated=0,conflicts=0
  const titles=[]
  for(const song of songs){
    if(delta&&song.copyOf&&stamps.has(song.copyOf))continue
    const old=local.get(song.id)
    if(old){
      const next=sha(song),prev=sha(old)
      if(prev===next||seen.has(next)||delta&&history(old).includes(next))continue
      if(delta&&history(song).includes(prev)){
        put(song)
        updated++
        continue
      }
      seen.add(next)
      song.source=next
      song.copyOf=next
      song.id=randomUUID()
      titles.push(song.title)
      song.title+=' · 导入副本'
      conflicts++
    }
    put(song)
    added++
  }
  return {added,updated,conflicts,titles}
}
