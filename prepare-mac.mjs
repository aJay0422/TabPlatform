// Optional build step on machines that create Apple Silicon bundles.
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,mkdirSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs'
import {createWriteStream} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pipeline} from 'node:stream/promises'
import {execFileSync} from 'node:child_process'
import {expectedNode} from './portable.mjs'
const output='dist/mac-runtime'
const version='v24.14.0'
const archive='node-'+version+'-darwin-arm64'
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const license='4573185d56580da2b890ba34a85a409257640f1c5632eade4300137266194d18'
const ready=dir=>existsSync(join(dir,'bin/node'))&&existsSync(join(dir,'LICENSE'))&&
  digest(join(dir,'bin/node'))===expectedNode&&digest(join(dir,'LICENSE'))===license
if(!ready(output)){
  const temp=mkdtempSync(join(tmpdir(),'tab-mac-build-'))
  try{
    const file=join(temp,'node.tar.gz')
    const res=await fetch('https://nodejs.org/dist/'+version+'/'+archive+'.tar.gz')
    if(!res.ok)throw Error('下载失败 '+res.status)
    await pipeline(res.body,createWriteStream(file))
    if(digest(file)!=='a1a54f46a750d2523d628d924aab61758a51c9dad3e0238beb14141be9615dd3')throw Error('Node 压缩包校验失败')
    execFileSync('tar',['-xzf',file,'-C',temp,'--strip-components=1',archive+'/bin/node',archive+'/LICENSE'])
    if(!ready(temp))throw Error('运行时校验失败')
    mkdirSync(join(output,'bin'),{recursive:true})
    for(const name of ['bin/node','LICENSE'])copyFileSync(join(temp,name),join(output,name))
  }finally{rmSync(temp,{recursive:true,force:true})}
}
console.log('Mac arm64 runtime verified · '+version)
