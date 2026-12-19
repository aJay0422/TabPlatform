import {choose,reveal} from './menus.mjs'
import {library} from '../server.mjs'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {estimate,transients,interpolate,locate,validMap} from '../public/alignment.js'
import {fundamental,singleNotes} from '../public/instrument.js'
import {fresh} from '../public/notation.js'

for(const hz of [82.41,110,196,329.63,440,880]){
  const freq=fundamental(Float32Array.from({length:4096},(_,i)=>.2*Math.sin(2*Math.PI*hz*i/48000)),48000)
  assert.ok(Math.abs(1200*Math.log2(freq/hz))<6)
}
assert.equal(fundamental(new Float32Array(4096),48000),undefined)
const signal=Float32Array.from({length:80000},(_,i)=>i%5000<100?.5:0)
assert.equal(estimate(transients(signal,10000),0,8,100),120)
assert.deepEqual(interpolate(new Map([[0,.5],[2,5],[3,6]]),[2,1,1]),[.5,3.5,5,6])
assert.deepEqual(locate({first:2,times:[1,3,8]},5.5),[3,.5])
assert.throws(()=>interpolate(new Map([[0,1],[1,.5]]),[1]))
const dir=mkdtempSync(join(tmpdir(),'tab-lab-'))
mkdirSync('bench/output',{recursive:true})
const server=library(join(dir,'lib')),copy=library(join(dir,'imported'))
await Promise.all([server,copy].map(s=>new Promise(r=>s.listen(0,'127.0.0.1',r))))
const base='http://127.0.0.1:'+server.address().port
const dest='http://127.0.0.1:'+copy.address().port
const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:.65})
p.setDefaultTimeout(5500)
const errors=[]
p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
p.on('dialog',d=>d.accept('练习'))
const click=id=>choose(p,'#'+id)
const edit=async(id,value)=>{await p.fill('#'+id,String(value));await p.press('#'+id,'Tab')}
const read=async(url=base)=>(await (await fetch(url+'/songs')).json())[0]
const shot=name=>p.screenshot({path:'bench/output/'+name+'.png'})
const ready=()=>p.waitForFunction(()=>document.querySelector('#player').duration===9)
const doc=fresh('electric','练习')
const note=(at,v)=>({at,len:4,notes:{1:{v,fx:''}}})
doc.tracks[0].bars=Array.from({length:3},()=>[[note(0,0),note(4,2)]])
assert.equal(singleNotes(doc.tracks[0]).length,6)
try{
  await p.goto(base)
  await click('add')
  await p.fill('[name=title]','练习增强')
  await p.setInputFiles('#sheets',['public/demo/clear-0.jpg'])
  await p.setInputFiles('#audio',['public/demo/lead.wav','public/demo/bass.wav'])
  await click('submit')
  await ready()
  const image=await p.locator('.page canvas').boundingBox()
  for(const y of [20,100]){
    await p.mouse.move(image.x+15,image.y+y)
    await p.mouse.down()
    await p.mouse.move(image.x+132,image.y+y+43)
    await p.mouse.up()
    await p.waitForSelector('.page canvas')
  }
  await click('alignOpen')
  await edit('alignA',1);await edit('alignB',5)
  await click('alignSave')
  await p.waitForSelector('.mark')
  await click('back')
  const marks=(await read()).books[0].revisions.at(-1)[0].marks
  assert.deepEqual(marks.map(m=>[m.a,m.b]),[[1,3],[3,5]])
  await click('resume')
  await click('newBook')
  await p.setInputFiles('#sheets',{name:'练习.tabscore',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))})
  await click('submit')
  await p.waitForSelector('#pages svg')
  await ready()
  await click('alignOpen')
  await edit('alignA',1)
  await edit('alignBpm',120)
  await click('alignCalc')
  assert.equal(await p.inputValue('#alignB'),'7')
  await p.locator('#alignRows input').nth(1).fill('2.8')
  await p.locator('#alignRows input').nth(1).press('Tab')
  await shot('align')
  await click('alignSave')
  await p.waitForSelector('#pages svg')
  await p.evaluate(()=>{document.querySelector('#player').currentTime=3.4})
  await p.waitForSelector('#playNote[data-bar="1"]')
  await click('alignOpen')
  await edit('alignFirst',2)
  await edit('alignLast',2)
  await click('alignRangeOnly')
  assert.equal(await p.inputValue('#start'),'2.8')
  assert.equal(await p.inputValue('#end'),'4.9')
  await p.selectOption('#rate','.7')
  await p.evaluate(async()=>{const player=document.querySelector('#player');player.currentTime=4.85;await player.play()})
  await p.waitForFunction(()=>document.querySelector('#player').currentTime<3.4)
  await p.evaluate(()=>document.querySelector('#player').pause())
  await p.waitForSelector('#playNote[data-bar="1"]')
  await p.selectOption('#media',{index:1});await ready()
  await click('alignOpen')
  await edit('alignA',2);await edit('alignB',8);await click('alignSave')
  await p.waitForSelector('#pages svg')
  await click('back')
  const s=await read(),page=s.books[1].revisions.at(-1)[0]
  assert.deepEqual(validMap(page,s.media[0].id).times,[1,2.8,4.9,7])
  assert.deepEqual(validMap(page,s.media[1].id).times,[2,4,6,8])
  await click('resume')
  await p.waitForSelector('#pages svg')
  await click('editNotes');await click('addMeasure');await click('editNotes')
  await click('back')
  assert.equal(validMap((await read()).books[1].revisions.at(-1)[0],s.media[1].id),null)
  await click('resume');await ready()
  await p.waitForSelector('#pages svg')
  await click('labOpen');await click('tuneTab')
  await shot('tuner')
  await p.locator('#board button').nth(1).click()
  assert.match(await p.textContent('#labInfo'),/重试/)
  await p.locator('#board button').first().click()
  assert.match(await p.textContent('#targetNote'),/2 .*6/)
  await p.evaluate(()=>{
    window.port={name:'MIDI',state:'connected',close:async()=>{}}
    Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>({inputs:new Map([['1',window.port]])})})
  })
  await click('midiOn')
  await p.evaluate(()=>window.port.onmidimessage({data:[144,66,80]}))
  assert.match(await p.textContent('#targetNote'),/3 .*6/)
  await click('midiOn')
  await p.evaluate(()=>{
    const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia=async opt=>{
      if(window.denied)throw new DOMException('test','NotAllowedError')
      return window.stream=await get(opt)
    }
    window.denied=true
  })
  await click('micOn')
  await p.waitForFunction(()=>document.querySelector('#labInfo').textContent.includes('未授权'))
  await p.evaluate(()=>window.denied=false)
  await click('micOn')
  await p.waitForFunction(()=>document.querySelector('#micOn').textContent.includes('关闭'))
  await click('takesTab')
  assert.equal(await p.evaluate(()=>window.stream.getTracks()[0].readyState),'ended')
  await reveal(p,'#start');await edit('start',1);await reveal(p,'#start');await edit('end',1.8)
  await p.selectOption('#rate','.7')
  for(let i=1;i<=2;i++){
    await click('capture')
    await p.waitForFunction(n=>document.querySelector('#takeList').options.length===n,i)
    assert.equal(await p.evaluate(()=>window.stream.getTracks()[0].readyState),'ended')
  }
  await shot('takes')
  const takeDuration=await p.evaluate(async()=>{
    const ctx=new AudioContext()
    const audio=await ctx.decodeAudioData(await (await fetch(document.querySelector('#takeFile').href)).arrayBuffer())
    await ctx.close()
    return audio.duration
  })
  console.log('Captured duration at 70%',takeDuration)
  assert.ok(Math.abs(takeDuration-.8/.7)<.17)
  await edit('takeOffset',75)
  await click('replay')
  await p.waitForFunction(()=>document.querySelector('#labInfo').textContent.includes('合奏回放'))
  await p.waitForFunction(()=>document.querySelector('#labInfo').textContent.includes('结束'))
  await click('logTab')
  await p.fill('#sectionName','副歌')
  await click('logSave')
  await p.waitForSelector('#journal span')
  assert.ok(await p.isDisabled('#logSave'))
  await click('back')
  const m=(await read()).media[1]
  assert.equal(m.takes.length,2)
  assert.equal(m.takes[0].offset,75)
  assert.equal(m.journal[0].name,'副歌')
  assert.ok(m.seconds>2&&m.seconds<2.5)
  const pack=await (await fetch(base+'/export')).arrayBuffer()
  const res=await fetch(dest+'/import',{method:'POST',headers:{'X-Tab':'1'},body:pack})
  assert.ok(res.ok)
  assert.deepEqual((await read(dest)).media[1],m)
  await p.goto(dest)
  await click('resume');await ready();await click('labOpen')
  await click('dryPlay')
  await p.waitForFunction(()=>document.querySelector('#labInfo').textContent.includes('仅录音'))
  await click('halt')
  assert.deepEqual(errors,[])
  console.log('P6 tempo, alignment, tuner, MIDI, two takes, replay, log and pack passed')
}catch(e){
  await shot('lab-error')
  console.log(await p.textContent('#labInfo'),await p.textContent('#notice'),await p.textContent('#alignHint'))
  throw e
}finally{
  await browser.close()
  await Promise.all([server,copy].map(s=>new Promise(r=>s.close(r))))
  rmSync(dir,{recursive:true,force:true})
}
