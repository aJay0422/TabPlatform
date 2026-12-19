import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createServer} from 'node:net'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,cpSync,rmSync,readdirSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {releases} from '../versions.mjs'

const root=mkdtempSync(join(tmpdir(),'tab-update-')),source=join(root,'source'),target=join(root,'local')
const other=join(root,'外置 曲库')
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
const commit=(cwd,message)=>{
  git(cwd,'add','.')
  git(cwd,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-m',message)
  return git(cwd,'rev-parse','HEAD')
}
const listener=createServer()
listener.listen(0,'127.0.0.1')
await once(listener,'listening')
const port=listener.address().port
listener.close()
const url='http://127.0.0.1:'+port
let child
const browser=await chromium.launch({channel:'chrome'})
async function waitFor(fn){
  for(let i=0;i<150;i++){
    const result=await fetch(url+'/management').then(async r=>({...await r.json(),session:r.headers.get('x-library')})).catch(()=>null)
    if(result&&fn(result))return result
    await delay(150)
  }
  throw Error('No matching restart')
}
const post=async(session,action,fields={})=>{
  const r=await fetch(url+'/management',{method:'POST',headers:{'X-Tab':'1','X-Library':session},body:JSON.stringify({action,...fields})})
  return r.json()
}
const boot=()=>{
  child=spawn(process.execPath,['--input-type=module','-e',"import {supervise} from './supervisor.mjs';supervise(process.cwd(),()=>{},"+port+")"],{cwd:target,windowsHide:true,stdio:'inherit'})
}
async function stop(){
  if(child&&child.exitCode===null){
    const done=once(child,'exit')
    child.kill()
    await done
    for(let i=0;i<80;i++){
      if(!await fetch(url+'/management').catch(()=>null))break
      await delay(100)
    }
  }
}
try{
  mkdirSync(source)
  for(const path of ['.gitignore','web','public','server.mjs','stems.mjs','versions.mjs','transfer.mjs','control.mjs','portable.mjs','supervisor.mjs'])cpSync(path,join(source,path),{recursive:true})
  const versions=join(source,'versions.mjs')
  writeFileSync(versions,readFileSync(versions,'utf8').replace('https://github.com/aJay0422/TabPlatform.git',pathToFileURL(source).href))
  writeFileSync(join(source,'package.json'),JSON.stringify({name:'tabplatform',launchProtocol:1}))
  writeFileSync(join(source,'package-lock.json'),JSON.stringify({name:'tabplatform',lockfileVersion:3,packages:{'':{name:'tabplatform'}}}))
  git(source,'init','-b','main')
  const old=commit(source,'base')
  git(root,'clone',source,target)
  mkdirSync(join(target,'library-data'))
  new DatabaseSync(join(target,'library-data','library.sqlite')).close()
  writeFileSync(join(source,'README.md'),'new release')
  const latest=commit(source,'next')
  git(source,'tag','v1.10.0')
  git(source,'tag','v1.9.0',old)
  assert.equal(releases(git(source,'ls-remote',source),'stable').sha,latest)
  boot()
  const initial=await waitFor(x=>x.sha===old)
  const page=await browser.newPage()
  page.setDefaultTimeout(10000)
  page.on('dialog',d=>d.accept())
  await page.goto(url)
  await page.click('#archive')
  await page.click('[data-panel=location]')
  await page.fill('#folderPath',other)
  await page.click('#createFolder')
  const second=await waitFor(x=>x.dir===other)
  await page.waitForFunction(path=>document.querySelector('#activeDir')?.textContent===path,other)
  assert.ok((await post(initial.session,'check')).error)
  assert.ok((await post(second.session,'open',{path:root})).error)
  assert.ok((await post(second.session,'open',{path:initial.dir})).restarting)
  const back=await waitFor(x=>x.dir===initial.dir)
  writeFileSync(join(target,'unsaved.txt'),'pending')
  assert.match((await post(back.session,'check')).error,/未提交/)
  rmSync(join(target,'unsaved.txt'))
  const result=await post(back.session,'check',{channel:'stable'})
  assert.equal(result.sha,latest,JSON.stringify(result))
  assert.ok((await post(back.session,'install',{sha:old})).error)
  const installed=await post(back.session,'install',{sha:latest})
  assert.ok(installed.restarting,JSON.stringify(installed))
  const v2=await waitFor(x=>x.sha===latest)
  assert.ok(v2.rollback)
  assert.equal(v2.dir,initial.dir)
  assert.ok((await post(v2.session,'rollback')).restarting)
  await waitFor(x=>x.sha===old)
  assert.ok(readdirSync(join(initial.dir,'backups')).length>=3)
  writeFileSync(join(source,'server.mjs'),"process.exit(1)")
  const broken=commit(source,'simulated boot failure')
  const rollback=await waitFor(x=>x.sha===old)
  assert.equal((await post(rollback.session,'check',{channel:'main'})).sha,broken)
  assert.ok((await post(rollback.session,'install',{sha:broken})).restarting)
  await waitFor(x=>x.sha===old&&x.notice?.includes('失败'))
  await stop()
  boot()
  await waitFor(x=>x.sha===old&&x.dir===initial.dir)
  console.log('Folder UI, persistence, dirty checkout, version pinning, offline install, restart, rollback and database backups passed')
}finally{
  await browser.close()
  await stop()
  rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
