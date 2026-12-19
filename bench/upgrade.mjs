import {choose,reveal} from './menus.mjs'
import {library} from '../server.mjs'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync,utimesSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fresh,fromScore,toScore,validate} from '../public/notation.js'
import {midiPlan,synth} from '../public/soundfont.js'
import {musicXML,importMidi} from '../public/exchange.js'
import {clickAt} from '../public/alignment.js'
import * as a from '@coderline/alphatab'

const piece=fresh('piano','复调')
piece.tracks[0].bars=Array.from({length:4},()=>[60,42,65,40].map(k=>[{at:0,len:4,notes:{[k]:{v:0,fx:''}}}]))
piece.measures=[{meter:'3/4',pickup:4},{meter:'3/4',repeatStart:true,pedal:true},{meter:'6/8',tempo:80,repeatEnd:2,ending:1},{meter:'12/8',ending:2}]
const plan=midiPlan(a,piece)
assert.deepEqual(plan.bars.map(b=>b.i),[0,1,2,1,3])
assert.equal(plan.time,8.75)
assert.deepEqual(fromScore(plan.score).tracks[0].bars,piece.tracks[0].bars)
assert.equal(plan.score.tracks[0].staves[0].bars[1].sustainPedals.length,2)
const doc=fresh('electric','吉他')
doc.tracks[0].bars=Array.from({length:3},()=>[[{at:0,len:4,notes:{1:{v:3,fx:'b (0 3 0)'}}}]])
assert.equal(fromScore(toScore(a,doc)).tracks[0].bars[0][0][0].notes[1].fx,'b (0 3 0)')
assert.throws(()=>validate({...doc,measures:[{pickup:1},null,null]}))
assert.deepEqual(clickAt({first:1,times:[0,3,6]},piece,3.55),{id:'2-1',accent:false})
const clean=structuredClone(doc)
clean.tracks[0].capo=2
for(const [v] of clean.tracks[0].bars){v[0].notes[1].fx='';v[0].stroke=2}
clean.measures=[{dynamic:3,key:4},null,null]
const written=toScore(a,clean).tracks[0].staves[0].bars[0]
assert.equal(written.keySignature,4)
assert.equal(written.voices[0].beats[0].dynamics,3)
assert.equal(written.voices[0].beats[0].pickStroke,2)
const xml=musicXML(clean)
const parsed=a.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml))
const guitar=parsed.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0]
assert.equal(guitar.fret,3)
assert.equal(guitar.realValue,69)
const midi=midiPlan(a,clean).file.toBinary()
const piano=importMidi(midi.buffer)
assert.equal(piano.tracks[0].bars.length,3)
assert.ok(piano.tracks[0].bars[0][0][0].notes[69])
assert.throws(()=>importMidi(midi.slice(0,14).buffer))
const dir=mkdtempSync(join(tmpdir(),'tab-upgrade-'))
mkdirSync('bench/output',{recursive:true})
const lib=join(dir,'src')
const server=library(lib),copy=library(join(dir,'copy'))
await Promise.all([server,copy].map(s=>new Promise(r=>s.listen(0,'127.0.0.1',r))))
const base='http://127.0.0.1:'+server.address().port
const dest='http://127.0.0.1:'+copy.address().port
const browser=await chromium.launch({channel:'chrome'})
const p=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:.75})
p.setDefaultTimeout(5000)
const errors=[]
p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
p.on('dialog',d=>d.accept('0 6 0'))
const click=id=>choose(p,'#'+id)
const fill=(id,value)=>p.fill('#'+id,String(value))
const read=async(url=base)=>(await (await fetch(url+'/songs')).json())[0]
const shot=name=>p.screenshot({path:'bench/output/'+name+'.png'})
const post=(url,body='')=>fetch(url,{method:'POST',headers:{'X-Tab':'1'},body})
try{
  const get=global.fetch
  try{
    global.fetch=url=>get(base+url)
    for(const mute of [true,false]){
      const data=structuredClone(doc)
      data.tracks[0].mute=mute
      const q=await synth(a,data,1)
      assert.equal(q.offset,2)
      assert.equal(q.render(200).some(x=>Math.abs(x)>.001),!mute)
    }
  }finally{global.fetch=get}
  await p.goto(base)
  const hz=await p.evaluate(async()=>{
    const ctx=new OfflineAudioContext(2,48000,48000)
    await ctx.audioWorklet.addModule('/shift.js')
    const osc=ctx.createOscillator(),node=new AudioWorkletNode(ctx,'tab-shift',{outputChannelCount:[2],processorOptions:{cents:200}})
    osc.frequency.value=440
    osc.connect(node).connect(ctx.destination)
    osc.start()
    const out=(await ctx.startRendering()).getChannelData(0)
    let crossings=0
    for(let i=12000;i<out.length;i++)if(out[i-1]<0&&out[i]>=0)crossings++
    return crossings*4/3
  })
  assert.ok(Math.abs(hz-440*2**(2/12))<4,'移调测试频率 '+hz)
  await click('theme')
  await click('add')
  for(const [name,v] of Object.entries({title:'练习曲',folder:'吉他/蓝调',playlists:'本周，舞台',goal:'10'}))await p.fill('[name='+name+']',v)
  await p.setInputFiles('#sheets',{name:'a.tabscore',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))})
  await p.setInputFiles('#audio',['public/demo/lead.wav','public/demo/intro.mp4'])
  await click('submit')
  await p.waitForSelector('#pages svg')
  await p.waitForFunction(()=>player.duration===9)
  await click('rail')
  await click('foldWave')
  await click('readMode')
  await shot('upgrade-focus')
  await click('scoreFull')
  await p.waitForFunction(()=>document.fullscreenElement)
  await p.evaluate(()=>document.exitFullscreen())
  await click('readMode')
  await click('pitchOpen')
  await fill('transpose',2)
  await fill('fineTune',15)
  await click('pitchApply')
  await p.selectOption('#rate','.7')
  await reveal(p,'#start');await fill('end',.5);await p.press('#end','Tab')
  await click('precise')
  await p.waitForFunction(()=>precise.textContent.includes('停止'))
  await p.waitForTimeout(950)
  assert.ok(await p.evaluate(()=>player.paused&&player.playbackRate===.7&&precise.textContent.includes('停止')))
  await click('preciseStop')
  await p.selectOption('#media',{index:1})
  await click('splitVideo')
  assert.equal(await p.locator('#videoPane #player').count(),1)
  await click('splitVideo')
  await p.selectOption('#media',{index:0})
  await click('editNotes')
  await p.selectOption('#tech','custom')
  await click('barSettings')
  await fill('barEnd',2)
  await p.selectOption('#barMeter','3/4')
  await fill('barBpm',108)
  await fill('barPitch',1)
  await fill('sectionLabel','Solo')
  await fill('chordLabel','A7')
  await fill('lyricLabel','蓝调')
  await click('barForm .primary')
  await p.waitForSelector('#jumpSection')
  await click('partSetup')
  await p.selectOption('#tone','29')
  await p.focus('#pan');await p.keyboard.press('ArrowRight')
  await click('trackForm .primary')
  await p.waitForSelector('#pages svg')
  await shot('upgrade-editor')
  await click('editNotes')
  await click('downloadScore')
  const [out]=await Promise.all([p.waitForEvent('download'),click('wavFile')])
  const raw=readFileSync(await out.path())
  assert.equal(raw.toString('ascii',0,4),'RIFF')
  assert.equal(raw.readUInt32LE(40),raw.length-44)
  assert.ok(raw.length>100000&&raw.subarray(44).some(n=>n))
  await shot('upgrade-reader')
  await click('back')
  await p.selectOption('#folderFilter','吉他')
  await p.selectOption('#playlistFilter','本周')
  await click('today')
  const original=await read()
  const stored=original.books[0].revisions.at(-1)[0].notation
  assert.equal(stored.measures[1].tempo,108)
  assert.equal(stored.tracks[0].program,29)
  assert.equal(stored.tracks[0].pan,1)
  assert.equal(stored.tracks[0].bars[1][0][0].notes[1].v,4)
  assert.equal(stored.tracks[0].bars[0][0][0].notes[1].fx,'b (0 6 0)')
  assert.equal(original.media[0].pitch,215)
  assert.ok(Object.values(original.media[0].daily)[0]>.5)
  const key='b'.repeat(64),path=join(lib,key)
  writeFileSync(path,'old')
  utimesSync(path,1,1)
  await click('archive')
  await p.waitForSelector('#snapshots a')
  const pack=await fetch(await p.locator('#snapshots a').first().evaluate(el=>el.href))
  assert.ok(pack.ok)
  assert.ok((await post(dest+'/import',await pack.arrayBuffer())).ok)
  assert.equal((await read(dest)).title,original.title)
  await click('quarantine')
  await p.waitForFunction(()=>!recover.disabled)
  assert.ok(!existsSync(path))
  await click('recover')
  await p.waitForFunction(()=>recover.disabled)
  assert.ok(existsSync(path))
  await click('archiveClose')
  await p.reload()
  await p.waitForSelector('html.night.folded.compact')
  await shot('upgrade-home')
  await click('resume')
  await p.waitForSelector('#jumpSection')
  await click('newBook')
  const img=readFileSync('public/demo/clear-0.jpg')
  await p.setInputFiles('#sheets',Array.from({length:16},(_,i)=>({name:i+'.jpg',buffer:img,mimeType:'image/jpeg'})))
  await click('submit')
  await p.waitForSelector('#pages .page canvas')
  await p.locator('#thumbs button').last().click()
  await p.waitForSelector('#pages .page:last-child canvas')
  assert.ok(await p.locator('#pages .page canvas').count()<16)
  await click('back')
  const delta=await fetch(base+'/export?since='+original.updated)
  assert.ok((await post(dest+'/import',await delta.arrayBuffer())).ok)
  assert.equal((await fetch(dest+'/songs').then(r=>r.json())).length,2)
  assert.deepEqual(errors,[])
  console.log('P7–11 workspace, loop, split, score, synth and storage passed')
}catch(e){
  console.log((await p.locator('body').innerText()).slice(-420))
  await shot('upgrade-fail')
  throw e
}finally{
  await browser.close()
  await Promise.all([server,copy].map(s=>new Promise(r=>s.close(r))))
  rmSync(dir,{recursive:true,force:true})
}
