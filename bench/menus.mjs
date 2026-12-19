export async function reveal(page,selector){
  const menu=await page.locator(selector).first().evaluate(n=>{
    const panel=n.closest('[popover]')
    return panel&&!panel.matches(':popover-open')?panel.id:null
  })
  if(menu)await page.click('[popovertarget="'+menu+'"]')
}
export async function choose(page,selector){
  await reveal(page,selector)
  await page.click(selector)
}
