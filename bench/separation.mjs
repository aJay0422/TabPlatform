import {library} from '../server.mjs'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
const dir=mkdtempSync(join(tmpdir(),'tab-stems-'))
const server=library(dir)
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base='http://127.0.0.1:'+server.address().port
async function post(path,body=''){
  const r=await fetch(base+path,{method:'POST',headers:{'X-Tab':'1'},body})
  const data=await r.json()
  assert.ok(r.ok,data.error)
  return data
}
try{
  const env=await post('/stem-device')
  console.log(env)
  for(const [model,file] of [['four','mix.wav'],['six','intro.mp4']]){
    if(!env.models.includes(model))throw Error('missing '+model)
    const {hash}=await post('/asset',readFileSync('public/demo/'+file))
    const op='/stems?hash='+hash+'&op='
    if(model==='four'){
      const start=await post(op+'start&model=four&device='+env.device)
      await post(op+'cancel&id='+start.id)
      await wait(800)
      assert.equal((await post(op+'list'))[0].state,'cancelled')
    }
    let job=await post(op+'start&model='+model+'&device='+env.device)
    const started=Date.now()
    while(job.state==='running'&&Date.now()-started<120000){
      await wait(500)
      job=(await post(op+'list'))[0]
    }
    console.log(model,job.state,job.stage,job.frames,Date.now()-started)
    assert.equal(job.state,'done')
    assert.equal(job.tracks.length,model==='four'?4:6)
    assert.equal(job.tracks.some(t=>t.name==='guitar'),model==='six')
    const mix=await fetch(base+'/mix.wav?'+job.tracks.map(t=>'t='+t.file.hash+',1,1').join('&'))
    assert.equal((await mix.arrayBuffer()).byteLength,44+job.frames*4)
  }
}finally{
  await new Promise(r=>server.close(r))
  rmSync(dir,{recursive:true,force:true})
}
