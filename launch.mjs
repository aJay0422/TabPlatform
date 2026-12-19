import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))
if(Number(process.versions.node.split('.')[0])<24)throw Error('Please install Node.js 24 or newer.')
if(!existsSync('node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2')||!existsSync('node_modules/pdfjs-dist/package.json'))
  throw Error('Missing dependencies. Run npm ci in the TabPlatform directory first.')
const base='http://127.0.0.1:5174/'
const open=()=>{
  console.log('TabPlatform '+base)
  if(process.argv.includes('--no-open'))return
  const command=process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open'
  const browser=spawn(command,[base],{stdio:'ignore',windowsHide:true})
  browser.on('error',()=>console.log('Open '+base+' in your browser.'))
  browser.unref()
}
let running=false
try{
  const res=await fetch(base,{signal:AbortSignal.timeout(1500)})
  running=res.ok&&(await res.text()).includes('TabPlatform')
}catch{}
if(running&&existsSync('dist/mac-runtime/bin/node')&&process.platform==='darwin'){
  console.error('端口 5174 已有 TabPlatform 正在运行。请先关闭旧服务，再打开当前曲库。')
  process.exitCode=1
}else if(running)open()
else{
  const {library}=await import('./server.mjs')
  const server=library('library-data')
  server.on('error',e=>{console.error(e.message);process.exitCode=1})
  server.listen(5174,'127.0.0.1',open)
}
