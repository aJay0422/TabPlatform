// Find a five-line staff immediately above the TAB and verify shared barlines.
function staffAbove(ink,w,system,measures){
  const {six,gap}=system
  const base=Math.max(0,Math.floor(six[0]-gap*16))
  const limit=Math.floor(six[0]-gap*2)
  const cover=[]
  for(let y=base;y<limit;y++){
    let sum=0
    for(let x=0;x<w;x++)sum+=ink[y*w+x]
    cover.push(sum)
  }
  const lines=runs(cover,w*.28).map(([a,b])=>base+(a+b)/2)
  for(let i=lines.length-5;i>=0;i--){
    const staff=lines.slice(i,i+5),space=(staff[4]-staff[0])/4
    if(space<5||space>gap*1.65||staff.some((y,j)=>Math.abs(y-staff[0]-j*space)>space*.18))continue
    const top=staff[0],bottom=staff[4]
    const edges=measures.map(m=>m.rect[0]+m.rect[2])
    function aligned(x){
      for(let j=Math.round(x-space*.42);j<=x+space*.42;j++){
        if(j<0||j>=w)continue
        let total=0
        for(let y=Math.ceil(top);y<=bottom;y++)total+=ink[y*w+j]
        if(total>space*3.5)return true
      }
      return false
    }
    if(!edges.some(aligned))continue
    return {staff,space,top,bottom}
  }
}
function readStaff(ink,w,system,measures){
  const layout=staffAbove(ink,w,system,measures)
  if(!layout)return
  const {staff,space:g,top,bottom}=layout
  const y0=Math.max(0,Math.floor(top-4*g)),y1=Math.min(system.six[0]-1,Math.ceil(bottom+5*g))
  for(const [index,m] of measures.entries()){
    const [left,,width]=m.rect
    const x0=Math.ceil(left+.45*g),x1=Math.floor(left+width-.45*g)
    const stems=[],mass=[]
    for(let x=x0;x<x1;x++){
      let high=0,lo=0,hi=0,count=0
      for(let y=y0;y<=y1;y++){
        if(ink[y*w+x]){
          high++
          if(high>hi-lo){hi=y+1;lo=hi-high}
          if(y>=top-.35*g&&y<=bottom+.35*g&&!staff.some(line=>Math.abs(y-line)<.15*g))count++
        }else high=0
      }
      mass.push(count)
      if(hi-lo<g*2.5)continue
      const prev=stems.at(-1)
      if(prev&&x-prev.end<=g*.35){
        prev.end=x
        if(hi-lo>prev.hi-prev.lo)Object.assign(prev,{lo,hi,x})
      }else stems.push({x,end:x,lo,hi})
    }
    const symbols=runs(mass,Math.max(2,g*.16)).map(([a,b])=>{
      let low=bottom,high=top
      for(let x=a+x0;x<=b+x0;x++)for(let y=Math.floor(top-.35*g);y<bottom+.35*g;y++){
        if(ink[y*w+x]&&!staff.some(line=>Math.abs(y-line)<.15*g)){
          low=Math.min(low,y);high=Math.max(high,y)
        }
      }
      return [Math.round((a+b)/2+x0),b-a+1,Math.round(low-top),Math.round(high-top)]
    })
    const upper=Math.max(0,Math.floor(top-3.8*g))
    m.staffRect=[left,upper,width,m.rect[1]+m.rect[3]-upper]

    const candidates=stems.filter(s=>s.hi-s.lo>g*3.05&&s.x>x0+.6*g)
    const matched=m.groups.map((group,k)=>{
      const s=candidates.find(s=>Math.abs(s.x-group.x)<g)
      return s&&{...s,k}
    })
    if(matched.some(n=>!n)||new Set(matched.map(n=>n.x)).size!==matched.length)continue
    // Guitar is written one octave above sounding pitch. Estimate the
    // diatonic staff step from the head end only on single-note stems.
    for(const {x,lo,hi,k} of matched){
      const group=m.groups[k]
      if(Object.keys(group.notes).length===1){
        const head=x>group.x?hi-.21*g:lo+.21*g
        group.staffStep=Math.round(2*(head-top)/g)
      }
    }
    const items=[...matched]
    for(const s of candidates){
      if(s.x>x1-g*1.25)continue
      if(matched.some(t=>Math.abs(t.x-s.x)<g*1.4))continue
      if(index===0&&s.x<matched[0]?.x)continue
      items.push({...s,k:-1})
    }
    for(const [x,width,a,b] of symbols){
      if(width>g*1.04&&width<g*1.55&&Math.abs(a/g-1.52)<.12&&Math.abs(b/g-1.83)<.12&&
          items.some(t=>t.x<x-2*g)&&!items.some(t=>Math.abs(t.x-x)<2*g))items.push({x,rest:8})
      if(width<g*.68||width>g*1.26||items.some(t=>Math.abs(t.x-x)<g*1.38))continue
      if(index===0&&x<matched[0]?.x&&x<x0+g*9.5)continue
      const near=(v,target)=>Math.abs(v/g-target)<.22
      if(near(a,.55)&&near(b,3.43))items.push({x,rest:4})
      if(near(a,1.22)&&near(b,2.82))items.push({x,rest:2})
    }
    items.sort((a,b)=>a.x-b.x)
    // Sample a thick, potentially angled beam near either end of two stems.
    const pixel=(x,y)=>ink[Math.round(y)*w+Math.round(x)]||0
    function beam(a,b){
      for(const edge of ['lo','hi']){
        let hits=0
        for(let j=1;j<10;j++){
          const t=j/10,x=a.x+(b.x-a.x)*t,y=a[edge]+(b[edge]-a[edge])*t
          const sign=edge==='lo'?1:-1
          let depth=0
          for(let k=0;k<g*.56;k++)depth+=pixel(x,y+sign*k)
          if(depth>=g*.29)hits++
        }
        if(hits>=7)return true
      }
      return false
    }
    for(let j=1;j<items.length;j++){
      const a=items[j-1],b=items[j]
      if(!a.rest&&!b.rest&&beam(a,b))a.right=b.left=true
    }
    for(const item of items){
      if(item.rest||item.left||item.right)continue
      const up=item.k>=0&&item.x>m.groups[item.k].x
      let hits=0
      for(let j=1;j<=10;j++){
        const y=up?item.lo+j*g*.13:item.hi-j*g*.13
        if(staff.some(line=>Math.abs(y-line)<g*.16))continue
        for(let dx=.32;dx<1.1;dx+=.08)if(pixel(item.x+dx*g,y)){hits++;break}
      }
      item.flag=hits
    }
    // A beam of three eighths is not sufficient evidence for a triplet.
    // Require the central marking and bracket strokes clear of the staff.
    function bracket(a,b,c){
      for(const sign of [1,-1]){
        const edge=sign===1?'hi':'lo'
        const y=b[edge],cx=b.x
        if(sign===1?y<bottom-g*.3:y>top+g*.3)continue
        const slope=(c[edge]-a[edge])/(c.x-a.x)
        let center=0,l=0,r=0
        for(let x=a.x;x<=c.x;x++){
          let count=0
          for(let j=Math.ceil(g*.6);j<=g*2.4;j++){
            const row=y+(x-cx)*slope+j*sign
            if((sign===1?row>bottom+g*.25:row<top-g*.25)&&pixel(x,row))count++
          }
          if(Math.abs(x-cx)<g*.68)center+=count
          else if(count&&x<cx)l++
          else if(count)r++
        }
        if(center>g*g*.2&&Math.min(l,r)>g*.8)return true
      }
      return false
    }
    for(let j=0;j+2<items.length;j++){
      const [a,b,c]=items.slice(j,j+3)
      if(!a.left&&a.right&&b.right&&!c.right&&bracket(a,b,c))a.tri=b.tri=c.tri=true
    }
    if(!items.length||!m.groups.length&&!(items.length===2&&items[0].k===-1&&items[1].rest===8))continue
    // Rhythm slashes take a beat but do not supply any TAB pitch.
    const slashes=symbols.filter(([x,width,a,b])=>x<items[0].x-2*g&&
      width>g*1.65&&width<g*2.3&&Math.abs(a/g-1.2)<.25&&Math.abs(b/g-2.8)<.25)
    if(slashes.length>=2)items.unshift(...slashes.map(([x])=>({x,rest:4})))
    if(items.length>12)continue
    // Fit the visual candidates to a full 4/4 bar. Reject incomplete fits;
    // an extra stem without a TAB digit can be a tied continuation.
    let fits=new Map([[0,{cost:0,events:[]}]])
    for(const item of items){
      const options=item.rest?[[item.rest,0]]:item.tri?[[4/3,0]]:
        item.left||item.right?[[2,0]]:item.k<0?[[4,0],[6,1],[8,1],[12,2]]:
        item.flag>=2?[[2,0],[4,2]]:[[4,0],[6,2],[8,2],[12,3]]
      const next=new Map()
      for(const [at,state] of fits)for(const [len,penalty] of options){
        const end=at+Math.round(len*3)
        if(end>48||item.tri&&!item.left&&at%12)continue
        const cost=state.cost+penalty+(at%12&&len>=4&&!item.rest?1:0)
        const existing=next.get(end)
        if(existing&&existing.cost===cost)existing.ambiguous=true
        if(existing&&existing.cost<=cost)continue
        const event={at:at/3,len,k:item.k}
        next.set(end,{cost,ambiguous:state.ambiguous,events:[...state.events,event]})
      }
      fits=next
    }
    const fit=fits.get(48)
    if(!fit||fit.ambiguous||fit.cost>4)continue
    m.timing=fit.events
    if(items.some(i=>i.k===-1))m.continuation=true
    if(slashes.length>=2)m.slashes=true
    if(fit.cost)m.inferred=true
  }
}
