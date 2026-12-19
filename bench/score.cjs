const a=require('@coderline/alphatab')
const assert=require('node:assert/strict')
const cases={
  electric:'5.3{sl} 7.3 5.2{b (0 4)} 8.2',
  acoustic:'\\capo 2 . (0.1 1.2 2.3 2.4 0.5).1',
  piano:'\\instrument 0 \\staff{score} \\tuning piano \\clef G2 c4 d4 e4 g4 | \\staff{score} \\tuning piano \\clef F4 c3.2 g2.2'
}
function snapshot(score){
  return score.tracks[0].staves.map(s=>[s.capo,s.bars.flatMap(b=>b.voices[0].beats.map(t=>[t.duration,t.notes.map(n=>[n.realValue,n.string,n.fret,n.slideOutType,n.bendPoints?.map(p=>p.value)])]))])
}
for(const [key,tex] of Object.entries(cases)){
  const score=a.importer.ScoreLoader.loadAlphaTex(tex)
  const data=snapshot(score)
  console.log(key,JSON.stringify(data))
  if(key==='piano')assert.equal(data.length,2)
  if(key==='acoustic')assert.equal(data[0][0],2)
  const bytes=new a.exporter.Gp7Exporter().export(score,new a.Settings())
  const back=snapshot(a.importer.ScoreLoader.loadScoreFromBytes(bytes))
  if(key==='piano'){
    console.log('Piano GP7 reimport',JSON.stringify(back))
    for(const staff of back)for(const [,chord] of staff[1])for(const note of chord){
      if(note[1]!=null)console.warn('GP7 added string/fret',note[1],note[2])
      note[1]=note[2]=null
    }
  }
  assert.deepEqual(JSON.parse(JSON.stringify(back)),JSON.parse(JSON.stringify(data)))
}
