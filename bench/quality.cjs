// Independent synthetic references for local evaluation only.
const a=require('@coderline/alphatab')
const fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const path=require('node:path')
const options=new a.synth.AudioExportOptions()
options.soundFonts=[new Uint8Array(fs.readFileSync('node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2'))]
function synth(program,notes){
  const tex='\\tempo 112 \\instrument '+program+' . '+(notes+' | ').repeat(3)
  const score=a.importer.ScoreLoader.loadAlphaTex(tex),f=new a.midi.MidiFile()
  new a.midi.MidiFileGenerator(score,new a.Settings(),new a.midi.AlphaSynthMidiFileHandler(f)).generate()
  const stream=a.synth.AlphaSynth.prototype.exportAudio(options,f,[],new Map())
  const result=stream.render(45000).samples
  const peak=result.reduce((m,v)=>Math.max(m,Math.abs(v)),0)
  if(!peak)throw Error('empty reference')
  return result.map(v=>.45*v/peak)
}
function dot(x,y){let sum=0;for(let i=0;i<x.length;i++)sum+=x[i]*y[i];return sum}
const bass=synth(33,'5.4 5.4 0.4 3.4 | 1.4 1.4 3.4 3.4 | 0.3 0.3 3.4 0.4 | 1.4 3.4 5.4 5.4')
for(const program of [25,29]){
  const g=synth(program,'(0.5 2.4 2.3 1.2).4 5.1.8 7.1.8 8.1.4 7.1.4 | (1.6 3.5 3.4 2.3).4 5.1 8.2 5.2 | (0.5 2.4 2.3 1.2).4 5.1.8 7.1.8 8.1.4 10.1.4 | 8.1 7.1 5.1.2')
  const dir=path.resolve('bench/output/timbre'+program)
  fs.mkdirSync(dir,{recursive:true})
  const wav=Buffer.alloc(44+2*g.length)
  fs.readFileSync('public/demo/mix.wav').copy(wav,0,0,44)
  wav.writeUInt32LE(wav.length-8,4)
  wav.writeUInt32LE(wav.length-44,40)
  if(bass.length!==g.length)throw Error('reference length mismatch')
  for(let i=0;i<g.length;i++)wav.writeInt16LE(Math.round((g[i]+bass[i])*32767),44+i*2)
  const input=path.join(dir,'mix.wav')
  fs.writeFileSync(input,wav)
  const child=spawnSync(process.platform==='win32'?'.venv/Scripts/python':'.venv/bin/python',['separate.py','six','cuda',input,dir],{stdio:'inherit'})
  if(child.status)throw Error('separation failed')
  const guitar=fs.readFileSync(path.join(dir,'guitar.wav'))
  const residual=g.map((v,i)=>v+bass[i]-guitar.readInt16LE(44+2*i)/32767)
  const gg=dot(g,g),bb=dot(bass,bass),gb=dot(g,bass),rg=dot(residual,g),rb=dot(residual,bass)
  const dB=n=>20*Math.log10(Math.abs(n/(gg*bb-gb*gb)))
  console.log({program,guitarDB:dB(rg*bb-rb*gb),bassDB:dB(rb*gg-rg*gb)})
}
