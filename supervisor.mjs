import {fork} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync,renameSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'

export function supervise(root,open,port=5174){
  const settings=join(root,'.tabplatform.json')
  const embedded=join(root,'library-data')
  const exists=dir=>existsSync(join(dir,'library.sqlite'))
  let state=existsSync(settings)?JSON.parse(readFileSync(settings,'utf8')):null
  const first=!state&&!exists(embedded)
  state??={app:root,dir:exists(embedded)?embedded:join(homedir(),'TabPlatformData')}
  if(!first&&!exists(state.dir)){
    throw Error('曲库不可用，请重新连接磁盘或检查 '+settings+' 中的路径。未创建空库。')
  }
  let opened=false
  function boot(next,fallback,notice=''){
    const app=next.app||root
    const child=fork(join(app,'server.mjs'),['--managed'],{
      cwd:app,execArgv:[],windowsHide:true,env:{...process.env,TAB_ROOT:root,TAB_CONTROL:JSON.stringify({
        root,previous:next.previous,dir:next.dir,first:first&&!opened,notice,port
      })}
    })
    let ready=false,change
    child.on('message',message=>{
      if(message.ready){
        const persisted={...next,dir:realpathSync(next.dir)}
        // The checkout may be moved. Store the base version as null.
        if(persisted.app===root)persisted.app=null
        writeFileSync(settings+'.tmp',JSON.stringify(persisted,null,2))
        renameSync(settings+'.tmp',settings)
        ready=true
        if(!opened){opened=true;open()}
      }else if(message.change)change=message.change
    })
    child.on('exit',(code,signal)=>{
      if(change)boot({...next,...change},next,'切换完成')
      else if(!ready&&fallback)boot(fallback,null,'新版本或资料库启动失败，已恢复原配置')
      else if(code&&!signal)process.exitCode=code
    })
    child.on('error',e=>console.error(e.message))
  }
  boot(state,state.app&&state.app!==root?{...state,app:root,previous:null}:null)
}
