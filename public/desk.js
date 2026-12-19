const $=id=>document.getElementById(id)
const icons={
  readMode:'M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1zM12 6v14',
  labOpen:'M3 10v4m4-9v14m5-17v20m5-15v10m4-7v4',
  full:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'
}
icons.scoreFull=icons.full
function icon(id){
  $(id).insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[id]+'"/></svg>')
}
export function setupDesk(){
  for(const id of Object.keys(icons))icon(id)
  new MutationObserver(()=>{if(!$('readMode').querySelector('svg'))icon('readMode')}).observe($('readMode'),{childList:true})
  $('diagramToggle').onclick=()=>{
    const b=$('diagramToggle')
    b.setAttribute('aria-expanded',String(b.getAttribute('aria-expanded')!=='true'))
  }
  $('newMedia').title='关联音视频'
  for(const trigger of document.querySelectorAll('[popovertarget]')){
    const panel=trigger.popoverTargetElement
    const place=()=>{
      if(!panel.matches(':popover-open'))return
      const r=trigger.getBoundingClientRect()
      const x=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,r.left))
      const y=r.bottom+panel.offsetHeight+12>innerHeight?r.top-panel.offsetHeight-6:r.bottom+6
      panel.style.left=x+'px'
      panel.style.top=Math.max(8,y)+'px'
    }
    trigger.setAttribute('aria-expanded','false')
    panel.addEventListener('toggle',()=>{
      trigger.setAttribute('aria-expanded',String(panel.matches(':popover-open')))
      place()
    })
    window.addEventListener('resize',place)
    panel.addEventListener('click',e=>{
      const item=e.target.closest('button,a')
      if(item&&!['markStart','markEnd'].includes(item.id)&&panel.matches(':popover-open'))panel.hidePopover()
    },true)
  }
  for(const [id,proxy,active] of [['tap','tapNext',()=> $('tap').classList.contains('on')],['precise','preciseStop',()=>$('precise').textContent!=='精确循环']]){
    $(proxy).onclick=()=>$(id).click()
    new MutationObserver(()=>{
      $(proxy).hidden=!active()
      $(proxy).textContent=$(id).textContent
    }).observe($(id),{attributes:true,childList:true})
  }
}
