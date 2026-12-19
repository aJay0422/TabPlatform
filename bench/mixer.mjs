import {choose} from './menus.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {library} from '../server.mjs'
const tmp=mkdtempSync(join(tmpdir(),'tab-mixer-'))
mkdirSync('bench/output',{recursive:true})
let server,base
async function boot(name){
  if(server)await new Promise(r=>server.close(r))
  server=library(join(tmp,name))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  base='http://127.0.0.1:'+server.address().port
}
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1350,height:945},deviceScaleFactor:.75,acceptDownloads:true})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.on('dialog',d=>d.accept())
page.setDefaultTimeout(6500)
const click=id=>choose(page,'#'+id)
const channel=i=>page.locator('.channel').nth(i)
const mute=i=>channel(i).getByText('静音').click()
const seekable=()=>page.waitForFunction(()=>document.querySelector('#player').readyState>=2)
async function download(){
  const event=page.waitForEvent('download')
  await click('bounce')
  return readFileSync(await (await event).path())
}
const gpu=process.argv.includes('--gpu')
try{
  if(!gpu)process.env.TAB_DISABLE_MODELS='1'
  await boot('a')
  await page.goto(base)
  await click('add')
  await page.fill('[name=title]','混音测试')
  await page.setInputFiles('#audio','public/demo/mix.wav')
  await click('submit')
  await seekable()
  await click('mixer')
  await click('detect')
  if(gpu){
    await page.waitForFunction(()=>!document.getElementById('separate').disabled,null,{timeout:45000})
    await page.selectOption('#model','six')
    await click('separate')
    await page.waitForFunction(()=>document.querySelectorAll('.channel').length===6,null,{timeout:90000})
    await mute(4)
    await page.screenshot({path:'bench/output/mixer.png'})
    await mute(2)
    await seekable()
    assert.equal((await download()).length,1587644)
  }else{
    await page.waitForFunction(()=>document.getElementById('capability').textContent.includes('未配置'))
    assert.ok(await page.isDisabled('#separate'))
  }
  await page.setInputFiles('#trackFiles',['public/demo/lead.wav','public/demo/bass.wav'])
  await page.waitForFunction(()=>document.querySelectorAll('.channel').length===2)
  await seekable()
  await mute(0)
  await seekable()
  const bass=readFileSync('public/demo/bass.wav')
  const result=await download()
  assert.ok(result.equals(bass),'Muted mix must equal bass, with no original audio')
  const range=await page.evaluate(()=>document.getElementById('bounce').href)
  const r=await fetch(range,{headers:{Range:'bytes=175553-254318'}})
  assert.equal(r.status,206)
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(bass.subarray(175553,254319)))
  await page.fill('#mixName','只听贝斯')
  await click('saveMix')
  await mute(1)
  assert.ok((await download()).subarray(44).every(v=>v===0))
  await mute(0)
  await mute(1)
  await channel(1).getByText('独奏').click()
  assert.ok((await download()).equals(bass))
  await channel(1).locator('input').nth(1).press('End')
  const hardRight=await download()
  assert.ok(hardRight.subarray(44).every((v,i)=>i%4>=2||v===0))
  await click('applyMix')
  assert.ok((await download()).equals(bass))
  await click('audition')
  await page.waitForFunction(()=>!document.querySelector('#player').paused)
  await click('dismissMix')
  await page.selectOption('#rate','.7')
  await click('back')
  await page.waitForSelector('.item')
  const pack=Buffer.from(await (await fetch(base+'/export')).arrayBuffer())
  await page.goto('about:blank')
  process.env.TAB_DISABLE_MODELS='1'
  await boot('b')
  const res=await fetch(base+'/import',{method:'POST',headers:{'X-Tab':'1'},body:pack})
  assert.equal(res.status,200)
  await page.goto(base)
  await click('resume')
  await seekable()
  assert.equal(await page.inputValue('#rate'),'.7')
  await click('mixer')
  assert.ok((await download()).equals(bass))
  if(gpu){
    await page.selectOption('#groups',{index:0})
    assert.equal(await page.locator('.channel').count(),6)
    await seekable()
    assert.equal((await download()).length,1587644)
  }
  assert.deepEqual(errors,[])
  console.log('P4 multitrack, mute, solo, balance, export, range and portable playback passed',gpu)
}catch(e){
  console.log(await page.textContent('#mixNotice'))
  await page.screenshot({path:'bench/output/mix-error.png'})
  throw e
}finally{
  await browser.close()
  if(server)await new Promise(r=>server.close(r))
  rmSync(tmp,{recursive:true,force:true})
}
