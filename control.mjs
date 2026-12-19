import {existsSync,lstatSync,mkdirSync,readdirSync,realpathSync,accessSync,constants} from 'node:fs'
import {join,resolve,isAbsolute,relative,sep} from 'node:path'
import {homedir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {versions} from './versions.mjs'
import {backup,verify} from './transfer.mjs'

export async function inspect(path,create,assets,check,root){
  path=path?.trim().replace(/^"(.+)"$/,'$1')
  if(path?.startsWith('~/'))path=join(homedir(),path.slice(2))
  check(path&&isAbsolute(path)&&!/^[/\\]{2}/.test(path),'请输入本机绝对路径，例如 ~/Music/TabPlatformData')
  path=resolve(path)
  const rel=relative(root,path)
  check(rel==='library-data'||rel.startsWith('..'+sep)||isAbsolute(rel),'请选择程序目录之外的文件夹')
  if(create){
    check(!existsSync(path)||!readdirSync(path).length,'创建新库需要空文件夹')
    mkdirSync(path,{recursive:true})
  }
  path=realpathSync(path)
  accessSync(path,constants.W_OK)
  if(!create){
    const file=join(path,'library.sqlite')
    check(existsSync(file)&&lstatSync(file).isFile(),'未找到 library.sqlite，请选择解压后的 library-data 文件夹')
    const db=new DatabaseSync(file,{readOnly:true})
    let songs
    try{
      check(db.prepare('PRAGMA quick_check').get().quick_check==='ok','数据库检查失败')
      songs=db.prepare('SELECT body FROM songs').all().map(r=>JSON.parse(r.body))
    }finally{db.close()}
    for(const hash of assets(songs))await verify(join(path,hash),hash,check)
  }
  return path
}
export function controls({root,previous,first,notice},dir,db,assets,check){
  const versionsApi=versions(root,process.cwd())
  let working=false
  return async body=>{
    const {action}=body
    if(action==='info'){
      const sha=versionsApi.enabled?await versionsApi.head().catch(()=>''):''
      return {dir,first,notice,rollback:!!previous,updates:versionsApi.enabled,sha,platform:process.platform}
    }
    check(!working,'请等待当前操作结束')
    working=true
    try{
      if(action==='check')return await versionsApi.check(body.channel)
      let change
      if(action==='open'||action==='create'){
        const path=await inspect(body.path,action==='create',assets,check,root)
        if(path===dir)return {same:true}
        change={dir:path}
      }else if(action==='install'||action==='rollback'){
        if(action==='rollback')check(previous&&existsSync(join(previous,'server.mjs')),'找不到上一版本')
        const app=action==='rollback'?previous:await versionsApi.install(body.sha)
        await versionsApi.clean()
        change={app,previous:process.cwd()}
      }else check(false,'未知操作')
      check(!db.prepare("SELECT 1 FROM separations WHERE json_extract(body,'$.state')='running'").get(),'分轨任务正在进行，请稍后重试')
      backup(db,dir)
      return {change}
    }catch(e){
      if(e.status)throw e
      const msg=e.code==='ENOENT'?'找不到路径或 Git / npm，请检查安装和路径':
        e.code==='EACCES'?'没有目录读写权限':e.cmd?'下载或安装失败，请检查 GitHub 网络、Git 和 npm 环境':e.message
      check(false,msg)
    }finally{working=false}
  }
}
