import {createReadStream,statSync,existsSync,mkdtempSync,rmSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {crc32} from 'node:zlib'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const runtime='dist/mac-runtime/bin/node'
const local=path=>process.env.TAB_ROOT&&path.startsWith('dist/')?join(process.env.TAB_ROOT,path):path
export const expectedNode='20a18709f0154d668f1bd6f6ea8c2a7ae001447b4b2c339732f22e57a8767a55'
const alpha='node_modules/@coderline/alphatab/'
const pdf='node_modules/pdfjs-dist/'
const app=[
  'LICENSE','NOTICE','supervisor.mjs','control.mjs','versions.mjs','transfer.mjs','public/management.js',
  'start.command','launch.mjs','server.mjs','stems.mjs','separate.py','portable.mjs','MAC-README.txt',
  'web/index.html','web/library.css','web/library.js',
  ...'alignment app desk editor exchange instrument lab mixer notation omr practice precise rhythm shift soundfont staff tab-worker workspace'.split(' ').map(name=>'public/'+name+'.js'),
  'public/index.html','public/app.css','public/desk.css',
  ...'bass.wav lead.wav mix.wav pluck.wav notes.json intro.mp4 clear-0.jpg clear-1.jpg fixed-0.jpg fixed-1.jpg low-0.jpg low-1.jpg tilt-0.jpg tilt-1.jpg'.split(' ').map(x=>'public/demo/'+x),
  ...['LICENSE','package.json','dist/alphaTab.min.js','dist/font/Bravura.woff2','dist/font/Bravura-OFL.txt','dist/soundfont/sonivox.sf2','dist/soundfont/LICENSE'].map(n=>alpha+n),
  ...['LICENSE','package.json','build/pdf.min.mjs','build/pdf.worker.min.mjs'].map(n=>pdf+n),
  runtime,'dist/mac-runtime/LICENSE'
]
export function macPlan(songs,keys,file){
  const missing=app.filter(p=>!existsSync(local(p)))
  if(missing.length)return {error:'缺少离线组件 '+missing[0]+'，仍可使用全库资料包。'}
  const files=app.map(path=>({path:local(path),name:path,sha:path===runtime?expectedNode:undefined}))
  for(const sha of keys)files.push({path:file(sha),name:'library-data/'+sha,sha})
  const bytes=files.reduce((sum,f)=>sum+statSync(f.path).size,0)
  const pending=songs.filter(s=>s.tags?.includes('iCloud 待补页')).length
  return {files,bytes,pending,count:songs.length}
}

// Make a new database with only the selected point-in-time song records. Never copy a live SQLite file.
function snapshot(dbPath,songs){
  const db=new DatabaseSync(dbPath)
  try{
    db.exec('CREATE TABLE songs(id TEXT PRIMARY KEY, body TEXT NOT NULL); BEGIN')
    const put=db.prepare('INSERT INTO songs VALUES(?,?)')
    for(const s of songs.toReversed())put.run(s.id,JSON.stringify(s))
    db.exec('COMMIT')
  }finally{db.close()}
}
const max=0xffffffff
const word=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b}
const dword=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const wide=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b}
const joinBytes=(...parts)=>Buffer.concat(parts)
const zip64=fields=>fields.length?joinBytes(word(1),word(fields.length*8),...fields.map(wide)):Buffer.alloc(0)

// Stored entries with known sizes and Unix permissions work with Finder's Archive Utility.
// ZIP64 extra fields are used only when the corresponding 32-bit value overflows.
function headers(entry,size,crc,offset){
  const name=Buffer.from('TabPlatform/'+entry.name)
  const mode=entry.name===runtime||entry.name==='start.command'?0o100755:0o100644
  const large=size>=max?[size,size]:[]
  const local=zip64(large),central=zip64(offset>=max?[...large,offset]:large)
  const now=new Date()
  const date=(now.getFullYear()-1980)*512+(now.getMonth()+1)*32+now.getDate()
  const time=now.getHours()*2048+now.getMinutes()*32+(now.getSeconds()>>1)
  const common=joinBytes(word(central.length?45:20),word(0x800),word(0),word(time),word(date),
    dword(crc),dword(Math.min(size,max)),dword(Math.min(size,max)),word(name.length))
  return [
    joinBytes(dword(0x04034b50),common,word(local.length),name,local),
    joinBytes(dword(0x02014b50),word(0x032d),common,word(central.length),word(0),word(0),word(0),
      dword(mode*65536),dword(Math.min(offset,max)),name,central)
  ]
}
function trailer(count,size,offset){
  const n=Math.min(count,65535)
  const end=joinBytes(dword(0x06054b50),dword(0),word(n),word(n),dword(Math.min(max,size)),dword(Math.min(max,offset)),word(0))
  if(count<65535&&size<max&&offset<max)return end
  return joinBytes(dword(0x06064b50),wide(44),word(0x032d),word(45),wide(0),wide(count),wide(count),wide(size),wide(offset),
    dword(0x07064b50),dword(0),wide(offset+size),dword(1),end)
}
export async function* macArchive(plan,songs){
  const tmp=mkdtempSync(join(tmpdir(),'tabplatform-mac-'))
  try{
    const path=join(tmp,'library.sqlite')
    snapshot(path,songs)
    const entries=[{path,name:'library-data/library.sqlite'},...plan.files]
    const directory=[]
    let offset=0
    for(const entry of entries){
      const sha=entry.sha?createHash('sha256'):null
      let crc=0,size=0
      for await(const chunk of createReadStream(entry.path)){
        crc=crc32(chunk,crc)
        sha?.update(chunk)
        size+=chunk.length
      }
      if(sha&&sha.digest('hex')!==entry.sha)throw Error('文件校验失败 '+entry.name)
      const [header,record]=headers(entry,size,crc,offset)
      directory.push(record)
      yield header
      let actual=0,check=0
      for await(const chunk of createReadStream(entry.path)){
        actual+=chunk.length;check=crc32(chunk,check)
        yield chunk
      }
      if(actual!==size||crc!==check)throw Error('打包期间文件发生变化，请重试')
      offset+=header.length+size
    }
    const central=Buffer.concat(directory)
    yield central
    yield trailer(entries.length,central.length,offset)
  }finally{rmSync(tmp,{recursive:true,force:true})}
}
