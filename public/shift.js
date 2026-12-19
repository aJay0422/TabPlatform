// Two windowed, overlapping delay lines. Bypass at concert pitch.
class Shift extends AudioWorkletProcessor {
  constructor(options){
    super()
    this.buffers=[new Float32Array(8192),new Float32Array(8192)]
    this.write=this.phase=0
    this.delta=1-2**((options?.processorOptions?.cents||0)/1200)
    this.port.onmessage=e=>{this.delta=1-2**(e.data/1200)}
  }
  process(inputs,outputs){
    const input=inputs[0],out=outputs[0]
    if(!input.length)return true
    const width=Math.min(7000,Math.round(sampleRate*.055))
    for(let i=0;i<out[0].length;i++){
      const p=this.phase,q=(p+.5)%1,w=.5-.5*Math.cos(p*Math.PI*2)
      for(let ch=0;ch<out.length;ch++){
        const ring=this.buffers[ch],v=(input[ch]||input[0])[i]
        ring[this.write]=v
        const a=this.write-2-width*p,b=this.write-2-width*q
        const j=Math.floor(a),k=Math.floor(b)
        out[ch][i]=!this.delta?v:
          w*(ring[j&8191]*(1-a+j)+ring[(j+1)&8191]*(a-j))+
          (1-w)*(ring[k&8191]*(1-b+k)+ring[(k+1)&8191]*(b-k))
      }
      this.phase=(p+this.delta/width+1)%1
      this.write=(this.write+1)&8191
    }
    return true
  }
}
registerProcessor('tab-shift',Shift)
