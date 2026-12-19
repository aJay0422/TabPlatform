import {library} from '../server.mjs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {mkdtempSync,rmSync,readdirSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright-core'

const root=mkdtempSync(join(tmpdir(),'tab-increment-')),servers=[]
async function start(dir){
  const server=library(join(root,dir))
  servers.push(server)
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  return 'http://127.0.0.1:'+server.address().port
}
const post=(url,body)=>fetch(url,{method:'POST',headers:{'X-Tab':'1'},body})
async function json(url,body){
  const res=body?await post(url,JSON.stringify(body)):await fetch(url)
  const data=await res.json()
  assert.ok(res.ok,JSON.stringify(data))
  return data
}
const buf=async url=>Buffer.from(await (await fetch(url)).arrayBuffer())
const songs=url=>json(url+'/songs')
async function send(a,b){
  const info=await json(a+'/compare',await json(b+'/inventory'))
  const data=await buf(a+'/delta?id='+info.id)
  return {info,data}
}
const browser=await chromium.launch({channel:'chrome'})
try{
  const a=await start('a'),b=await start('b'),empty=await start('empty')
  const {hash}=await (await post(a+'/asset',readFileSync('public/demo/lead.wav'))).json()
  const id=randomUUID()
  const song={id,title:'一',media:[{id:randomUUID(),file:{hash}}],books:[]}
  await json(a+'/songs',song)
  const first=await send(a,b)
  assert.equal(first.info.files,1)
  const broken=Buffer.from(first.data)
  broken[broken.length-1]^=1
  assert.equal((await post(b+'/import',broken)).status,400)
  assert.deepEqual(await songs(b),[])
  assert.ok((await post(b+'/import',first.data)).ok)
  assert.deepEqual(await songs(a),await songs(b))
  const edit=async(url,title)=>json(url+'/songs',{...(await songs(url)).find(s=>s.id===id),title})
  await edit(a,'只改标签')
  const next=await send(a,b)
  assert.equal(next.info.changed,1)
  assert.equal(next.info.files,0)
  assert.ok(next.data.length<2048)
  assert.equal((await post(empty+'/import',next.data)).status,400)
  assert.equal((await (await post(b+'/import',next.data)).json()).updated,1)
  assert.equal((await (await post(b+'/import',next.data)).json()).updated,0)
  await edit(b,'Mac 修改')
  const back=await send(b,a)
  assert.equal((await (await post(a+'/import',back.data)).json()).updated,1)
  assert.deepEqual(await songs(a),await songs(b))
  await edit(a,'甲')
  await edit(b,'乙')
  const conflict=await send(a,b)
  assert.equal(conflict.info.uncertain,1)
  assert.equal((await (await post(b+'/import',conflict.data)).json()).conflicts,1)
  assert.equal((await (await post(b+'/import',conflict.data)).json()).added,0)
  assert.deepEqual((await songs(b)).map(x=>x.title).sort(),['乙','甲 · 导入副本'].sort())
  const reverse=await send(b,a)
  assert.equal(reverse.info.added,0)
  assert.equal((await (await post(a+'/import',reverse.data)).json()).conflicts,1)
  assert.equal((await songs(a)).length,2)
  assert.ok(readdirSync(join(root,'b','backups')).length)
  const zip=join(root,'library.zip')
  writeFileSync(zip,await buf(a+'/library.zip'))
  execFileSync('tar',['-xf',zip,'-C',root])
  assert.deepEqual(readdirSync(join(root,'TabPlatform/library-data')).sort(),[hash,'library.sqlite'].sort())
  assert.deepEqual(await songs(await start('TabPlatform/library-data')),await songs(a))
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  page.setDefaultTimeout(6000)
  await page.goto(a)
  await page.click('#archive')
  await page.click('[data-panel=transfer]')
  await page.setInputFiles('#indexFile',{name:'receiver.tabindex',mimeType:'application/json',buffer:await buf(b+'/inventory')})
  await page.waitForFunction(()=>document.querySelector('#diffSummary').textContent.includes('无需'))
  await page.setInputFiles('#indexFile',{name:'receiver.tabindex',mimeType:'application/json',buffer:await buf(empty+'/inventory')})
  await page.waitForSelector('#deltaDownload')
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#deltaDownload')])
  assert.equal(download.suggestedFilename(),'TabPlatform.tabdelta')
  assert.equal(await download.failure(),null)
  console.log('Independent ZIP, inventory, media dedup, missing asset, corruption, stale revisions, conflict and return trip passed')
}finally{
  await browser.close()
  for(const server of servers)await new Promise(r=>server.close(r))
  rmSync(root,{recursive:true,force:true})
}
