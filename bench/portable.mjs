import {library} from '../server.mjs'
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const root=mkdtempSync(join(tmpdir(),'tab-mac-')),cwd=process.cwd(),servers=[]
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1280,height:800}})
page.setDefaultTimeout(10000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const boot=async server=>{
  servers.push(server)
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  return 'http://127.0.0.1:'+server.address().port
}
try{
  const base=await boot(library(join(root,'original')))
  const info=await fetch(base+'/mac-info').then(r=>r.json())
  assert.ok(!info.error,info.error)
  writeFileSync(join(root,'original','unrelated.txt'),'omit')
  writeFileSync(join(root,'original','a'.repeat(64)),'orphan')
  await page.goto(base)
  await page.click('#add')
  await page.fill('[name=title]','电吉他 · 迁移')
  await page.setInputFiles('#sheets',['public/demo/clear-0.jpg','public/demo/clear-1.jpg'])
  await page.setInputFiles('#audio','public/demo/lead.wav')
  await page.click('#submit')
  await page.waitForSelector('#pages canvas')
  for(const width of [1152,1280,1440]){
    await page.setViewportSize({width,height:800})
    for(const name of ['pageMenu','bookMenu','audioMenu','loopMenu']){
      await page.click('[popovertarget='+name+']')
      await page.waitForFunction(id=>document.getElementById(id).style.top!=='',name)
      const b=await page.locator('#'+name).boundingBox()
      assert.ok(b.x>=0&&b.y>=0&&b.x+b.width<=width&&b.y+b.height<=800,name)
      await page.keyboard.press('Escape')
      await page.waitForSelector('#'+name,{state:'hidden'})
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await page.click('#back')
  await page.click('#archive')
  await page.waitForSelector('#macZip')
  const data=await fetch(base+'/songs').then(r=>r.json())
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#macZip')])
  const target=join(root,'transfer.zip')
  await download.saveAs(target)
  assert.equal(await download.failure(),null)
  execFileSync('tar',['-xf',target,'-C',root])
  process.chdir(join(root,'TabPlatform'))
  assert.ok(!existsSync('library-data/unrelated.txt')&&!existsSync('library-data/'+'a'.repeat(64)))
  assert.equal(readFileSync('dist/mac-runtime/bin/node').readUInt32LE(4),0x100000c)
  assert.ok(!readFileSync('start.command','utf8').includes('\r'))
  for(const file of ['LICENSE','NOTICE'])assert.deepEqual(readFileSync(file),readFileSync(join(cwd,file)))
  const copy=await import(pathToFileURL(join(process.cwd(),'server.mjs')))
  const dest=await boot(copy.library('library-data'))
  assert.deepEqual(await fetch(dest+'/songs').then(r=>r.json()),data)
  for(const url of ['/alpha.js','/pdf.mjs','/pdf.worker.mjs','/sonivox.sf2','/desk.css','/font/Bravura.woff2']){
    const res=await fetch(dest+url)
    assert.equal(res.status,200,url)
    await res.arrayBuffer()
  }
  await page.goto(dest)
  await page.click('#resume')
  await page.waitForFunction(()=>document.querySelectorAll('#pages .page canvas').length===2&&player.duration===9)
  assert.deepEqual(errors,[])
  console.log('Mac ZIP download, isolated extraction, app, library, assets, menus and playback metadata passed')
}finally{
  await browser.close()
  for(const s of servers)await new Promise(r=>s.close(r))
  process.chdir(cwd)
  rmSync(root,{recursive:true,force:true})
}
