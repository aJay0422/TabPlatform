import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {library} from '../server.mjs'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync,mkdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
const tmp=mkdtempSync(join(tmpdir(),'tab-print-'))
const server=library(tmp)
await new Promise(r=>server.listen(0,'127.0.0.1',r))
mkdirSync('bench/output',{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
  const p=await browser.newPage({viewport:{width:960,height:640},deviceScaleFactor:2})
  await p.goto('http://127.0.0.1:'+server.address().port)
  await p.addScriptTag({url:'/alpha.js'})
  await p.evaluate(()=>{
    const root=document.createElement('div')
    document.body.replaceChildren(root)
    root.style.background='white'
    const api=new window.alphaTab.AlphaTabApi(root,{core:{fontDirectory:'/font/',useWorkers:false,engine:'svg'}})
    api.tex('\\staff{score tabs} . 5.3{sl} 7.3 5.2 8.2 | 5.1 8.2 5.2 7.3 | 7.4 5.3 7.3 5.2 | 6.2 5.2 7.3 5.3')
  })
  await p.waitForSelector('svg')
  const png=await p.locator('body').screenshot({path:'bench/output/printed.png'})
  const info=await p.evaluate(async b64=>{
    const img=await createImageBitmap(await (await fetch('data:image/png;base64,'+b64)).blob())
    const worker=new Worker('/tab-worker.js')
    return await new Promise(resolve=>{worker.onmessage=e=>resolve(e.data);worker.postMessage(img,[img])})
  },png.toString('base64'))
  const notes=info.measures.flatMap(m=>m.groups.flatMap(g=>Object.entries(g.notes).map(([s,n])=>[+s,n.v])))
  assert.equal(info.rows,1)
  assert.deepEqual(info.measures.map(m=>m.groups.length),[4,4,4,4])
  assert.deepEqual(notes,JSON.parse(readFileSync('public/demo/notes.json','utf8')))
  console.log('P5 combined score: 4 bars, 16 TAB notes verified')
}finally{
  await browser.close()
  await new Promise(r=>server.close(r))
  rmSync(tmp,{recursive:true,force:true})
}
