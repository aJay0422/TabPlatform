import {chromium} from 'playwright-core'
import {createServer} from 'vite'
import assert from 'node:assert/strict'
const server=await createServer({root:'public',server:{host:'127.0.0.1',port:5183}})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1320,height:910}})
  page.setDefaultTimeout(4500)
  const errors=[]
  await page.addInitScript(()=>{
    const original=AudioBufferSourceNode.prototype.start
    window.starts=[]
    AudioBufferSourceNode.prototype.start=function(when,offset){
      window.starts.push([when,offset,this.playbackRate.value,this.loopStart,this.loopEnd])
      return original.apply(this,arguments)
    }
  })
  page.on('pageerror',err=>errors.push(String(err)))
  const start=performance.now()
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForSelector('.note')
  console.log(browser.version(),Math.round(performance.now()-start),'ms')
  const note=page.locator('.note').first()
  await note.click()
  const change=async()=>{
    await page.fill('#fret','12')
    await page.press('#fret','Enter')
    assert.equal(await note.innerText(),'12')
  }
  await change()
  await page.click('#undo')
  assert.equal(await note.innerText(),'5')
  await change()
  await page.click('#save')
  await page.reload()
  assert.equal(await note.innerText(),'12')
  await note.click()
  await page.click('#play')
  await page.waitForSelector('.playing')
  const drift=await page.evaluate(async()=>{
    const deltas=[]
    for(let i=0;i<45;i++){
      await new Promise(requestAnimationFrame)
      const t=+document.querySelector('#time').textContent
      const idx=[...document.querySelectorAll('.note')].findIndex(n=>n.classList.contains('playing'))
      deltas.push(Math.abs(Math.min(.5,Math.max(0,t-1-idx*.5))-(t-1-idx*.5)))
    }
    return Math.max(...deltas)
  })
  console.log('Highlight outside beat interval (s)',drift)
  assert.ok(drift<.02)
  await page.click('#play')
  await page.click('#photo')
  const r=await page.locator('#pic').boundingBox()
  await page.mouse.move(r.x+10,r.y+10)
  await page.mouse.down()
  await page.mouse.move(r.x+240,r.y+120)
  await page.mouse.up()
  assert.ok((await page.locator('#box').boundingBox()).width>215)
  await page.fill('#b','1.5')
  await page.selectOption('#speed','0.7')
  await page.click('#lead')
  await page.mouse.click(r.x+50,r.y+40)
  await page.waitForSelector('#loop.active')
  const starts=await page.evaluate(()=>window.starts.slice(-2))
  assert.deepEqual(starts[0],starts[1])
  assert.ok(Math.abs(starts[0][2]-.7)<.00001)
  assert.deepEqual(starts[0].slice(3),[1,1.5])
  const values=await page.evaluate(async()=>{
    const times=[]
    for(let i=0;i<22;i++){
      await new Promise(r=>setTimeout(r,90))
      times.push(Number(document.getElementById('time').textContent))
    }
    return times
  })
  console.log(values)
  assert.ok(values.every(t=>t>=1&&t<=1.5))
  assert.ok(values.filter((t,i)=>t<values[i-1]).length>=2)
  await page.click('#play')
  await page.route('**/Bravura.woff2*', route=>route.fulfill({path:'node_modules/@coderline/alphatab/dist/font/Bravura.woff2'}))
  await page.addScriptTag({path:'node_modules/@coderline/alphatab/dist/alphaTab.min.js'})
  await page.evaluate(()=>{
    const div=document.createElement('div')
    div.id='alpha'
    document.body.append(div)
    const api=new window.alphaTab.AlphaTabApi(div,{core:{fontDirectory:'/font/',useWorkers:false,engine:'svg',includeNoteBounds:true}})
    api.tex('5.3{sl} 7.3 5.2{b (0 4)} 8.2')
    window.testApi=api
  })
  await page.waitForSelector('#alpha svg')
  await page.waitForFunction(()=>window.testApi.renderer.boundsLookup?.isFinished)
  const hit=await page.evaluate(()=>{
    const {renderer,score}=window.testApi
    const beat=score.tracks[0].staves[0].bars[0].voices[0].beats[0]
    const b=renderer.boundsLookup.findBeat(beat).realBounds
    return renderer.boundsLookup.getBeatAtPos(b.x+b.w/2,b.y+b.h/2)?.notes[0].fret
  })
  console.log('alphaTab SVG hit',hit)
  assert.equal(hit,5)
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  await server.close()
}
