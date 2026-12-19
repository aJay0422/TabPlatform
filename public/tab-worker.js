importScripts('/staff.js')
// CPU-only recognizer for printed six-line TAB. Coordinates use the deskewed raster.
function pixels(canvas,contrast=44){
  const w=canvas.width,h=canvas.height
  const rgba=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data
  const gray=new Uint8Array(w*h),hist=new Uint32Array(256)
  for(let i=0;i<gray.length;i++){
    const j=i*4
    gray[i]=(rgba[j]*3+rgba[j+1]*6+rgba[j+2])/10
    hist[gray[i]]++
  }
  let paper=255,n=0
  while(paper>0&&(n+=hist[paper])<gray.length*.33)paper--
  const cutoff=Math.max(40,paper-contrast)
  return gray.map(x=>+(x<cutoff))
}

function deskew(ink,w,h){
  // Projection peaks are sharpest when the TAB lines are horizontal.
  const xs=[],ys=[],stride=Math.max(2,Math.ceil(w/500))
  for(let y=1;y<h-1;y++)for(let x=0;x<w;x+=stride){
    if(ink[y*w+x]&&!ink[(y-1)*w+x]){xs.push(x-w/2);ys.push(y)}
  }
  if(!xs.length)return 0
  let best=0,score=0
  const hist=new Uint32Array(h+w)
  function probe(deg){
    const slope=Math.tan(deg*Math.PI/180)
    hist.fill(0)
    for(let i=0;i<xs.length;i++)hist[Math.round(ys[i]+w/2-xs[i]*slope)]++
    let total=0
    for(const n of hist)total+=n*n*n
    if(total>score){score=total;best=deg}
  }
  for(let i=-24;i<=24;i++)probe(i/4)
  const coarse=best
  for(let i=-5;i<=5;i++)probe(coarse+i*.04)
  return Math.abs(best)<.06?0:best
}

function runs(values,threshold){
  const result=[]
  for(let i=0;i<values.length;){
    if(values[i]<threshold){i++;continue}
    const start=i++
    while(i<values.length&&values[i]>=threshold)i++
    result.push([start,i-1])
  }
  return result
}

function systems(ink,w,h){
  const coverage=new Int32Array(h)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)coverage[y]+=ink[y*w+x]
  const lines=runs(coverage,Math.max(18,w*.26)).map(([a,b])=>Math.round((a+b)/2))
  const result=[]
  for(let i=0;i+5<lines.length;i++){
    const six=lines.slice(i,i+6),gap=(six[5]-six[0])/5
    if(gap<6||six.some((v,j)=>Math.abs(v-six[0]-j*gap)>Math.max(1.5,gap*.13)))continue
    result.push({six,gap})
    i+=5
  }
  return result
}

function glyph(ink,w,x0,y0,x1,y1){
  let top=y1,bottom=y0,left=x1,right=x0
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(ink[y*w+x]){
    top=Math.min(top,y);bottom=Math.max(bottom,y)
    left=Math.min(left,x);right=Math.max(right,x)
  }
  const width=right-left+1,height=bottom-top+1
  const mask=new Uint8Array(16*24)
  for(let y=0;y<24;y++)for(let x=0;x<16;x++)
    mask[y*16+x]=ink[(top+Math.floor((y+.5)*height/24))*w+left+Math.floor((x+.5)*width/16)]
  return {top,bottom,mask,width,height,ratio:width/height}
}
// Count enclosed whitespace in a normalized glyph. Reject tiny compression artifacts.
function holes(mask){
  const seen=mask.slice()
  let count=0
  for(let start=0;start<seen.length;start++){
    if(seen[start])continue
    let border=false,size=0
    const queue=[start]
    seen[start]=1
    while(queue.length){
      const p=queue.pop()
      size++
      if(p%16===0||p%16===15||p<16||p>=368)border=true
      for(const next of [p-1,p+1,p-16,p+16]){
        if(seen[next]===0){queue.push(next);seen[next]=1}
      }
    }
    if(!border&&size>4)count++
  }
  return count
}
let templates
function classify(sample){
  if(!templates){
    templates=[]
    const c=new OffscreenCanvas(60,60),ctx=c.getContext('2d',{willReadFrequently:true})
    for(const family of ['Arial','serif','monospace','sans-serif','Verdana','Georgia'])for(const weight of [400,700]){
      for(let d=0;d<=9;d++){
        ctx.fillStyle='white';ctx.fillRect(0,0,60,60)
        ctx.fillStyle='black';ctx.font=weight+' 42px '+family
        ctx.fillText(String(d),6,46)
        const sample=glyph(pixels(c),60,0,0,59,59)
        templates.push({d,...sample,holes:holes(sample.mask)})
      }
    }
  }
  const scores=Array(10).fill(Infinity)
  const enclosed=holes(sample.mask)
  for(const t of templates){
    let wrong=0
    for(let j=0;j<t.mask.length;j++)wrong+=t.mask[j]^sample.mask[j]
    const score=wrong/t.mask.length+.14*Math.abs(t.ratio-sample.ratio)+.075*Math.abs(t.holes-enclosed)
    scores[t.d]=Math.min(scores[t.d],score)
  }
  const digit=scores.indexOf(Math.min(...scores))
  scores.sort((a,b)=>a-b)
  return {digit,uncertain:scores[0]>.225||scores[1]-scores[0]<.034,loss:scores[0]}
}

function readSystem(ink,w,h,{six,gap}){
  const top=six[0],bottom=six[5],vertical=new Int32Array(w)
  for(let y=top;y<=bottom;y++)for(let x=0;x<w;x++)vertical[x]+=ink[y*w+x]
  const stems=runs(vertical,4.25*gap)
  const bars=stems.map(([x,z])=>Math.round((x+z)/2))
  // Ignore the brace outside the system and a tall TAB clef crossing the string gaps.
  const onStaff=x=>six.every(y=>ink[y*w+x]||ink[(y-1)*w+x]||ink[(y+1)*w+x])
  const start=vertical.findIndex((_,x)=>onStaff(x))
  const stop=vertical.findLastIndex((_,x)=>onStaff(x))
  let left=Math.max(0,start)
  if(bars.length&&bars[0]-start<=gap){
    const edge=bars.filter(x=>x-bars[0]<gap).at(-1)
    left=edge
    for(let x=Math.ceil(edge+.4*gap);x<edge+2*gap;x++){
      if(vertical[x]>gap*1.9)left=Math.ceil(x+gap*.45)
    }
  }
  const offset=Math.max(0,Math.floor(top-gap))*w
  const cleaned=ink.slice(offset,Math.ceil(bottom+gap)*w)
  const notes=[],issues=[]
  // Remove long horizontal runs while retaining vertical strokes of digits.
  for(const [a,b] of stems)for(let y=top;y<=bottom;y++)ink.fill(0,y*w+a,y*w+b+1)
  for(const [i,line] of six.entries()){
    const y0=Math.max(0,Math.round(line-.49*gap)),y1=Math.min(h-1,Math.round(line+.49*gap))
    for(let y=Math.round(line-gap*.14);y<=line+gap*.14;y++){
      if(y<1||y>=h-1)continue
      for(const [a,b] of runs(ink.subarray(y*w,(y+1)*w),1)){
        if(b-a<1.1*gap)continue
        const off=Math.ceil(.18*gap)*w
        for(let j=y*w+a;j<=y*w+b;j++)ink[j]=ink[j-off]&&ink[j+off]?1:0
      }
    }
    const cols=new Uint16Array(w)
    for(let y=y0;y<=y1;y++)for(let x=0;x<w;x++)cols[x]+=ink[y*w+x]
    const digits=[]
    for(const [x,z] of runs(cols,Math.max(1,Math.min(2,Math.floor(gap*.12))))){
      if(z-x>gap*.97||x<left||(stop>=0&&z>stop)||bars.some(b=>Math.abs((x+z)/2-b)<gap*.36))continue
      const sample=glyph(ink,w,x,y0,z,y1)
      if(sample.height<gap*.42||Math.abs((sample.top+sample.bottom)/2-line)>gap*.2||sample.ratio>1.2||sample.ratio<.1)continue
      const match=classify(sample)
      if(match.loss>.39){issues.push('未辨认的符号');continue}
      digits.push({...match,x,z})
    }
    for(let j=0;j<digits.length;j++){
      const first=digits[j],second=digits[j+1]
      let value=first.digit,end=first.z,uncertain=first.uncertain
      if(second&&second.x-first.z<=Math.max(2,gap*.39)&&second.z-first.x<gap*1.28){
        const pair=10*value+second.digit
        if(value>0&&pair<=24){
          end=second.z;value=pair;uncertain=true;j++
        }else issues.push('相邻数字需核对')
      }
      notes.push({string:i+1,value,start:first.x,end,x:(first.x+end)/2,y:line,uncertain})
    }
  }
  ink.set(cleaned,offset)
  // Notes are collected in string order, then left to right.
  for(const [index,n] of notes.entries()){
    const next=notes[index+1]
    const distance=next?.string===n.string?next.x-n.x:Infinity
    // Look for both halves of a diagonal away from the horizontal string.
    // A short falling stroke can end in open space after the fret.
    function stroke(a,b,dir){
      if(a<0||b>=w||b-a<gap*.5)return false
      let before=0,after=0
      for(let x=Math.ceil(a);x<=b;x++){
        const t=(x-a)/(b-a)
        if(Math.abs(t-.5)<.15)continue
        const y=Math.round(n.y+dir*(t-.5)*.72*gap)
        for(let d=-Math.ceil(gap*.08);d<=Math.ceil(gap*.08);d++){
          if(ink[(y+d)*w+x]){
            if(t<.5)before++
            else after++
            break
          }
        }
      }
      return Math.min(before,after)>.18*(b-a)
    }
    if(distance>=gap*1.6&&distance<gap*6&&n.value<next.value&&
        stroke(n.end+.16*gap,next.start-.16*gap,-1))n.fx='sl'
    else if(distance>gap*1.9&&(stroke(n.end+.15*gap,n.end+gap,1)||stroke(n.end+.32*gap,n.end+1.17*gap,1)))n.fx='sod'
    if(n.fx)n.uncertain=true
  }
  const boundaries=[0,...bars.filter((x,i)=>x>gap&&x<w-gap&&(!i||x-bars[i-1]>gap*.72)),w]
  const measures=[]
  for(let i=1;i<boundaries.length;i++){
    const left=boundaries[i-1],right=boundaries[i]
    const found=notes.filter(n=>n.x>=left&&n.x<right).sort((a,b)=>a.x-b.x)
    if(!found.length&&(!left||right===w||right-left<gap*3))continue
    const groups=[]
    for(const n of found){
      let last=groups.at(-1)
      if(!last||n.x-last.x>gap*.38||last.notes[n.string]){
        last={x:n.x,notes:{},uncertain:false,strings:[]}
        groups.push(last)
      }
      last.notes[n.string]={v:n.value,fx:n.fx||''}
      last.uncertain||=n.uncertain
      if(n.uncertain)last.strings.push(n.string)
    }
    const warnings=new Set(issues)
    if(!groups.length)warnings.add('未读到品位，请核对即兴、延音或漏识别')
    if(!bars.length)warnings.add('未检出小节线')
    if(found.some(n=>n.fx))warnings.add('滑音方向及落点待核对')
    if(groups.some(g=>g.uncertain))warnings.add('弦品待核对')
    if(groups.length>16)warnings.add('音符过密，已拆分')
    const y=Math.max(0,Math.floor(top-gap)),end=Math.min(h,Math.ceil(bottom+gap))
    measures.push({rect:[left,y,right-left,end-y],groups,warnings:[...warnings]})
  }
  return measures
}

self.onmessage=({data:bitmap})=>{
  try{
    const w=bitmap.width,h=bitmap.height
    const c=new OffscreenCanvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true})
    ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(bitmap,0,0)
    let ink=pixels(c)
    const angle=deskew(ink,w,h)
    if(angle){
      ctx.fillRect(0,0,w,h)
      ctx.translate(w/2,h/2);ctx.rotate(-angle*Math.PI/180)
      ctx.drawImage(bitmap,-w/2,-h/2)
      ink=pixels(c)
    }
    let rows=systems(ink,w,h)
    // On small rasterized print, reject JPEG halos only if all systems survive.
    if(rows.some(r=>r.gap<24)){
      const dark=pixels(c,96)
      const strong=systems(dark,w,h)
      if(strong.length===rows.length&&strong.every((r,i)=>Math.abs(r.six[0]-rows[i].six[0])<r.gap*.2)){
        rows=strong;ink=dark
      }
    }
    const measures=rows.flatMap(sys=>{
      const ms=readSystem(ink,w,h,sys)
      readStaff(ink,w,sys,ms)
      return ms
    })
    self.postMessage({angle,measures,rows:rows.length})
  }catch(err){self.postMessage({error:err.message})}
  finally{bitmap.close()}
}
