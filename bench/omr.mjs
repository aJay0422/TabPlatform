import {choose} from './menus.mjs'
import {library} from '../server.mjs'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'tab-omr-'))
mkdirSync('bench/output',{recursive:true})
const server=library(dir)
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({channel:'chrome'})
const p=await browser.newPage({viewport:{width:1480,height:985},deviceScaleFactor:.75})
const errors=[]
p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
p.setDefaultTimeout(6000)
const click=id=>choose(p,'#'+id)
const read=async()=> (await (await fetch(base+'/songs')).json())[0].books
const ready=async()=>{
  await p.waitForSelector('#scanDialog',{state:'hidden'})
  await p.waitForFunction(()=>document.querySelector('#proofImage').width>50)
  await p.waitForSelector('#pages svg')
}
const shot=name=>p.screenshot({path:'bench/output/'+name+'.png'})
try{
  await p.goto(base)
  const metrics=await p.evaluate(async()=>{
    const worker=new Worker('/tab-worker.js')
    const report=[]
    for(const family of ['Arial','Times New Roman','Courier New']){
      const c=document.createElement('canvas')
      c.width=920;c.height=600
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,920,600)
      ctx.font='26px '+family;ctx.textAlign='center';ctx.textBaseline='middle'
      const expected=[]
      for(let row=0;row<2;row++){
        ctx.fillStyle='#222'
        const top=60+260*row
        for(let i=0;i<6;i++)ctx.fillRect(25,top+32*i,870,2)
        for(const x of [25,455,895])ctx.fillRect(x,top,2,162)
        const frets=row?[0,1,2,3,10,12,15,22]:[4,5,6,7,8,9,11,14]
        for(const [index,v] of frets.entries()){
          const string=index%6+1,x=80+index*107
          const chord={[string]:v}
          if(index===2){chord[1]=0;chord[2]=1;chord[4]=2}
          expected.push(chord)
          for(const [s,value] of Object.entries(chord)){
            const y=top+(s-1)*32
            ctx.fillStyle='white';ctx.fillRect(x-20,y-13,40,26)
            ctx.fillStyle='black';ctx.fillText(value,x,y+1)
          }
        }
      }
      const b=await createImageBitmap(c)
      const start=performance.now()
      const data=await new Promise(resolve=>{worker.onmessage=e=>resolve(e.data);worker.postMessage(b,[b])})
      const actual=data.measures.flatMap(m=>m.groups.map(g=>Object.fromEntries(Object.entries(g.notes).map(([s,n])=>[s,n.v]))))
      const match=expected.flatMap((chord,i)=>Object.entries(chord).map(([s,n])=>n===actual[i]?.[s]))
      const effects=data.measures.flatMap(m=>m.groups.flatMap(g=>Object.values(g.notes).filter(n=>n.fx)))
      report.push({family,effects,ms:Math.round(performance.now()-start),bars:data.measures.length,correct:match.filter(Boolean).length,total:match.length,actual})
    }
    worker.terminate()
    return report
  })
  for(const entry of metrics){
    assert.deepEqual(entry.effects,[])
    assert.equal(entry.correct,entry.total)
    assert.equal(entry.actual.length,16)
    assert.equal(entry.actual.flatMap(Object.values).length,22)
    assert.equal(entry.bars,4)
    console.log(entry.family,entry.correct,'correct in',entry.ms,'ms')
  }
  // Blank bars, an ascending slide over a barline and a two-string slide out.
  const slides=await p.evaluate(async()=>{
    const c=document.createElement('canvas')
    c.width=820;c.height=220
    const g=c.getContext('2d')
    g.fillStyle='white';g.fillRect(0,0,820,220)
    g.fillStyle='black'
    for(let i=0;i<6;i++)g.fillRect(20,48+i*24,780,2)
    for(const x of [20,210,400,600,800])g.fillRect(x,48,2,122)
    g.font='bold 21px Arial';g.textAlign='center';g.lineWidth=2
    for(const [x,y,v] of [[175,97,3],[245,97,4],[660,49,7],[660,73,8],[745,97,3]]){
      g.clearRect(x-8,y-10,16,20)
      g.fillText(v,x,y+7)
    }
    for(const [x,y,end,dy] of [[184,105,236,-16],[669,41,689,16],[669,65,689,16]]){
      g.beginPath();g.moveTo(x,y);g.lineTo(end,y+dy);g.stroke()
    }
    const worker=new Worker('/tab-worker.js'),bitmap=await createImageBitmap(c)
    const result=await new Promise(resolve=>{worker.onmessage=e=>resolve(e.data);worker.postMessage(bitmap,[bitmap])})
    worker.terminate()
    return result.measures.map(m=>m.groups.map(g=>Object.values(g.notes).map(n=>[n.v,n.fx])))
  })
  assert.deepEqual(slides,[[[[3,'sl']]],[[[4,'']]],[],[[[7,'sod'],[8,'sod']],[[3,'']]]])
  const paired=await p.evaluate(async()=>{
    const c=document.createElement('canvas')
    c.width=720;c.height=400
    const g=c.getContext('2d')
    g.fillStyle='white';g.fillRect(0,0,720,400)
    g.fillStyle='black'
    for(let i=0;i<5;i++)g.fillRect(20,80+i*16,680,2)
    for(let i=0;i<6;i++)g.fillRect(20,220+i*24,680,2)
    for(const x of [20,360,700]){
      g.fillRect(x,80,2,66)
      g.fillRect(x,220,2,122)
    }
    g.font='bold 20px Arial';g.textAlign='center'
    for(const x of [90,145,205,265,320,415,510,605]){
      g.clearRect(x-10,210,20,21)
      g.fillText('5',x,228)
      g.fillRect(x-8,89,2,58)
      g.beginPath();g.ellipse(x,89,9,6,0,0,7);g.fill()
    }
    g.fillRect(82,140,57,7)
    const worker=new Worker('/tab-worker.js'),bitmap=await createImageBitmap(c)
    const result=await new Promise(resolve=>{worker.onmessage=e=>resolve(e.data);worker.postMessage(bitmap,[bitmap])})
    worker.terminate()
    return result.measures.map(m=>m.timing?.map(e=>e.len))
  })
  assert.deepEqual(paired[0],[2,2,4,4,4])
  assert.equal(paired[1],undefined)
  await click('add')
  await p.fill('[name=title]','练习曲')
  await p.setInputFiles('#sheets',['public/demo/clear-0.jpg','public/demo/tilt-1.jpg','public/demo/low-1.jpg'])
  await click('submit')
  await p.waitForSelector('.page canvas')
  await click('scan')
  await p.selectOption('#scanInstrument','acoustic')
  await p.fill('#scanCapo','2')
  await click('scanStart')
  await ready()
  await shot('proof')
  const books=await read()
  assert.equal(books.length,2)
  const score=books[1].revisions[0][0].notation
  assert.equal(score.tracks[0].capo,2)
  assert.equal(score.tracks[0].type,'acoustic')
  assert.equal(score.review.length,2)
  const expected=await (await fetch(base+'/demo/notes.json')).json()
  assert.deepEqual(score.tracks[0].bars.flatMap(b=>b[0].map(e=>[+Object.keys(e.notes)[0],Object.values(e.notes)[0].v])),expected)
  assert.ok(books[1].omr.issues[0].includes('第 3 页'))
  await click('proofCheck')
  await click('proofNext')
  assert.equal(await p.inputValue('#measure'),'1')
  await p.click('#matrix [data-row="3"][data-slot="0"]')
  await p.keyboard.press('9')
  await click('proofCheck')
  await p.selectOption('#books',{index:0})
  await p.waitForSelector('.page canvas')
  await click('scan')
  await p.selectOption('#scanRange','pick')
  await p.locator('#scanPick input').nth(0).uncheck()
  await p.locator('#scanPick input').nth(1).uncheck()
  await click('scanStart')
  await p.waitForFunction(()=>document.querySelector('#scanStatus').textContent.includes('第 3 页：'))
  assert.equal((await read()).length,2)
  await click('scanClose')
  await click('scan')
  await p.selectOption('#scanRange','area')
  const r=await p.locator('#scanPreview').boundingBox()
  await p.mouse.move(r.x+2,r.y+2)
  await p.mouse.down()
  await p.mouse.move(r.x+r.width*.5,r.y+r.height-2)
  await p.mouse.up()
  await click('scanStart')
  await ready()
  await click('back')
  await p.waitForSelector('.item')
  const after=await read()
  assert.equal(after.length,3)
  assert.equal(after[2].revisions[0][0].notation.tracks[0].bars[0][0].length,4)
  assert.equal(after[1].revisions.at(-1)[0].notation.tracks[0].bars[1][0][0].notes[4].v,9)
  assert.ok(after[1].revisions.at(-1)[0].notation.review.every(item=>item.checked))
  assert.deepEqual(books[0].revisions,after[0].revisions)
  await p.reload()
  await click('resume')
  await ready()
  await p.selectOption('#books',{index:1})
  await p.waitForFunction(()=>document.querySelector('#proofStatus').textContent.includes('待核对 0 小节'))
  await click('editNotes')
  await click('addMeasure')
  assert.equal(await p.textContent('#proofPage'),'手动插入的小节')
  await click('undoNote')
  assert.ok(await p.isVisible('#proofImage'))
  assert.deepEqual(errors,[])
  console.log('P5 page isolation, crop, correction, provenance and reload passed')
}catch(e){
  console.log(await p.textContent('#scanStatus'),await p.textContent('#notice'))
  await shot('omr-error')
  throw e
}finally{
  await browser.close()
  await new Promise(r=>server.close(r))
  rmSync(dir,{recursive:true,force:true})
}
