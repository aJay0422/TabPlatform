import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync} from 'node:fs'
import {join,dirname} from 'node:path'
const run=promisify(execFile)
const upstream='https://github.com/aJay0422/TabPlatform.git'
async function git(cwd,...args){
  const env={...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'}
  // Git for Windows does not always use the desktop's loopback proxy.
  if(process.platform==='win32'&&args.includes(upstream)&&!env.HTTPS_PROXY&&!env.https_proxy){
    const query="$u=[uri]'https://github.com'; $p=[Net.WebRequest]::GetSystemWebProxy().GetProxy($u); if($p.IsLoopback){$p.AbsoluteUri}"
    const proxy=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',query],
      {windowsHide:true,timeout:6000}).catch(()=>null)
    if(proxy?.stdout.trim())env.HTTPS_PROXY=proxy.stdout.trim()
  }
  const {stdout}=await run('git',args,{cwd,windowsHide:true,timeout:120000,env})
  return stdout.trim()
}

export function releases(text,channel){
  const matches=[]
  for(const line of text.split('\n')){
    const [sha,ref]=line.trim().split(/\s+/)
    if(!/^[a-f0-9]{40}$/.test(sha))continue
    if(channel==='main'&&ref==='refs/heads/main')return {sha,ref:'main'}
    const m=ref?.match(/^refs\/tags\/(v\d+\.\d+\.\d+)(\^\{\})?$/)
    if(m)matches.push({sha,ref:m[1],peeled:!!m[2]})
  }
  if(channel==='main')return
  return matches.sort((a,b)=>b.ref.localeCompare(a.ref,'en',{numeric:true})||Number(b.peeled)-Number(a.peeled))[0]
}
export function versions(root,cwd,remote=upstream){
  let candidate
  const enabled=existsSync(join(root,'.git'))
  const head=()=>git(cwd,'rev-parse','HEAD')
  async function clean(){
    if(!enabled)throw Error('离线副本请先从 GitHub 克隆程序，再打开原资料库')
    for(const path of new Set([root,cwd])){
      if(await git(path,'status','--porcelain','--untracked-files=normal'))throw Error('项目中有未提交的文件，请先保存并提交改动')
    }
  }
  return {
    enabled,head,
    async check(channel){
      candidate=null
      await clean()
      const refs=await git(root,'ls-remote',remote,'refs/heads/main','refs/tags/v*')
      const target=releases(refs,channel)
      if(!target)throw Error('暂未发布稳定版标签，可选择 main 开发版')
      if(target.sha===await head())return {...target,current:true}
      candidate=target
      return target
    },
    async install(sha){
      await clean()
      if(!candidate||candidate.sha!==sha)throw Error('版本已变化，请重新检查更新')
      const target=candidate
      const folder=join(root,'dist','versions')
      mkdirSync(folder,{recursive:true})
      const dest=mkdtempSync(join(folder,sha.slice(0,8)+'-'))
      await git(root,'clone','--depth','1','--branch',target.ref,remote,dest)
      if(await git(dest,'rev-parse','HEAD')!==sha)throw Error('远端版本已变化，请重新检查')
      const pkg=JSON.parse(readFileSync(join(dest,'package.json'),'utf8'))
      if(pkg.name!=='tabplatform'||pkg.launchProtocol!==1||!existsSync(join(dest,'server.mjs')))throw Error('此版本需要手动升级启动器')
      const args=['ci','--ignore-scripts','--no-audit','--no-fund']
      const win=process.platform==='win32'
      const cli=join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')
      await run(win?process.execPath:'npm',win?[cli,...args]:args,{cwd:dest,timeout:240000,windowsHide:true})
      if(pkg.dependencies?.['@coderline/alphatab']){
        for(const asset of ['@coderline/alphatab/dist/soundfont/sonivox.sf2','pdfjs-dist/build/pdf.min.mjs']){
          if(!existsSync(join(dest,'node_modules',asset)))throw Error('新版依赖不完整，已保留现有程序')
        }
      }
      for(const name of ['server.mjs','web/library.js','public/workspace.js']){
        await run(process.execPath,['--check',name],{cwd:dest,windowsHide:true})
      }
      if(realpathSync(dest)===realpathSync(cwd))throw Error('版本目录冲突')
      return dest
    },
    clean
  }
}
