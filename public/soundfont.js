import {toScore} from './notation.js'
let font
export function midiPlan(a,s){
  const score=toScore(a,s)
  const file=new a.midi.MidiFile()
  const gen=new a.midi.MidiFileGenerator(score,new a.Settings(),new a.midi.AlphaSynthMidiFileHandler(file,true))
  gen.generate()
  let time=0
  const bars=gen.tickLookup.masterBars.map(m=>{
    const start=time,unit=15/m.tempoChanges[0].tempo
    time+=(m.end-m.start)/240*unit
    return {i:m.masterBar.index,start,end:time,unit,tick:m.start}
  })
  return {score,file,bars,time}
}
export async function synth(a,s,first=0){
  const plan=midiPlan(a,s)
  if(!font){
    const res=await fetch('/sonivox.sf2')
    if(!res.ok)throw Error('未加载本地音源，请重启新版服务')
    font=new Uint8Array(await res.arrayBuffer())
  }
  const options=new a.synth.AudioExportOptions()
  options.soundFonts=[font]
  options.masterVolume=.78
  const solo=s.tracks.some(t=>t.solo)
  for(const [i,t] of s.tracks.entries()){
    const p=plan.score.tracks[i].playbackInfo
    if(t.mute||solo&&!t.solo)for(const ch of [p.primaryChannel,p.secondaryChannel])options.trackVolume.set(ch,0)
  }
  const firstBar=plan.bars.find(b=>b.i===first)||plan.bars[0]
  if(firstBar.tick)options.playbackRange=Object.assign(new a.synth.PlaybackRange(),{startTick:firstBar.tick,endTick:plan.bars.at(-1).tick+(plan.bars.at(-1).end-plan.bars.at(-1).start)/plan.bars.at(-1).unit*240})
  // The synchronous offline renderer produces stereo samples without opening a second audio device.
  const event={on(){}}
  const output={sampleRate:options.sampleRate,ready:event,sampleRequest:event,samplesPlayed:event,open(){}}
  const engine=new a.synth.AlphaSynth(output,200)
  const renderer=engine.exportAudio(options,plan.file,[],new Map())
  return {...plan,offset:firstBar.start,rate:options.sampleRate,render:ms=>renderer.render(ms)?.samples}
}
export async function wav(a,s,progress){
  const synthPlan=await synth(a,s)
  const {rate,time}=synthPlan
  if(time>1200)throw Error('单次 WAV 导出限 20 分钟，请分段导出')
  const chunks=[],header=new ArrayBuffer(44),v=new DataView(header)
  let count=0
  while(true){
    const f=synthPlan.render(1000)
    if(!f?.length)break
    const pcm=new Int16Array(f.length)
    for(let j=0;j<f.length;j++)pcm[j]=Math.max(-32768,Math.min(32767,Math.round(f[j]*32767)))
    count+=pcm.byteLength;chunks.push(pcm)
    progress(Math.min(99,Math.floor(count/(rate*time*4)*100)))
    if(count>rate*(time+15)*4)throw Error('合成超出预计时长')
    await new Promise(resolve=>setTimeout(resolve,0))
  }
  const tag=(i,str)=>[...str].forEach((c,j)=>v.setUint8(i+j,c.charCodeAt(0)))
  tag(0,'RIFF');tag(8,'WAVEfmt ');tag(36,'data')
  for(const [i,n] of [[4,count+36],[16,16],[24,rate],[28,rate*4],[40,count]])v.setUint32(i,n,true)
  for(const [i,n] of [[20,1],[22,2],[32,4],[34,16]])v.setUint16(i,n,true)
  return new Blob([header,...chunks],{type:'audio/wav'})
}
