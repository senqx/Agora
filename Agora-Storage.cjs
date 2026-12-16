'use strict'
const fs=require('node:fs'),path=require('node:path')
const root=__dirname
function safe(...parts){
 let here=root
 for(const part of parts){
  if(!/^[\w.-]+$/.test(part)||part==='.'||part==='..')throw Error('Invalid storage path')
  here=path.join(here,part)
  if(fs.lstatSync(here,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('Linked storage paths are not supported.')
 }
 return here
}
function dir(...parts){
 const folder=safe(...parts)
 fs.mkdirSync(folder,{recursive:true})
 return folder
}
const number=id=>{if(!Number.isSafeInteger(+id)||+id<1)throw Error('Invalid identifier');return String(+id)}
const project=id=>safe('projects',number(id))
const journal=id=>safe('projects',number(id),'journal.json')
const artifact=(id,session,version)=>safe('projects',number(id),'artifacts',number(session),'v'+number(version)+'.html')
const catalog=()=>safe('projects','index.json')
function migrate(){
 dir('projects');dir('library')
 function move(src,dst){
  if(!fs.existsSync(src))return
  if(fs.existsSync(dst))throw Error('Conflicting legacy and current storage. Resolve duplicate data first.')
  fs.renameSync(src,dst)
 }
 const legacy=safe('Agora-projects.json')
 if(fs.existsSync(legacy)&&fs.existsSync(catalog()))throw Error('Duplicate project index')
 const entries=fs.existsSync(legacy)?legacy:catalog()
 if(!fs.existsSync(entries))return
 for(const p of JSON.parse(fs.readFileSync(entries,'utf8'))){
  if(p.deleted)continue
  const id=number(p.id),staged=safe('projects',id+'.deleting')
  if(!fs.existsSync(project(id))&&fs.existsSync(staged))move(staged,project(id))
  dir('projects',id)
  move(safe('Agora-project-'+id+'.json'),journal(id))
  move(safe('Agora-artifacts',id),safe('projects',id,'artifacts'))
 }
 move(legacy,catalog())
}
function assigned(doc,a,groups){
 const t=doc.targets
 return doc.kind==='skill'&&t&&(t.agents.includes(a.pet??a.id)||t.roles.includes(a.role)||groups.some(g=>t.groups.includes(g.id)&&g.members.includes(a.id)))
}
// Derived local Markdown and assignment manifests. Only remove files listed in our previous manifest.
function publish(view){
 const team='team-'+number(view.id),files={}
 dir('library',team,'shared')
 const index=safe('library',team,'manifest.json')
 const docs=(view.docs||[]).filter(d=>!d.archived&&d.versions.length)
 const names=docs.map(d=>Buffer.from(d.name).toString('base64url').slice(0,60)+'-'+require('node:crypto').createHash('sha256').update(d.name).digest('hex').slice(0,12)+'.md')
 docs.forEach((d,i)=>files['shared/'+names[i]]=d.versions.at(-1).text)
 for(const a of view.people){
  const agent='A'+String(a.id).padStart(2,'0')
  dir('library',team,'agents',agent)
  files['agents/'+agent+'/skills.json']=JSON.stringify(docs.flatMap((d,i)=>assigned(d,a,view.groups)?[{name:d.name,path:'../../shared/'+names[i]}]:[]),null,2)
 }
 const before=fs.existsSync(index)?JSON.parse(fs.readFileSync(index,'utf8')):{files:[]}
 // Store profile snapshots alongside skills. Preserve operator-created and edited files.
 const profiles={}
 for(const a of [{id:0,brief:view.managerBrief||'Coordinate work and keep all ballots private. Do not vote.'},...view.people]){
  if(!a.brief?.trim())continue
  const agent='A'+String(a.id).padStart(2,'0'),key='agents/'+agent+'/init.md'
  dir('library',team,'agents',agent)
  const dest=safe('library',team,'agents',agent,'init.md')
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex')
  const body=a.brief.trim()+'\n'
  if(fs.existsSync(dest)&&hash(fs.readFileSync(dest,'utf8'))!==before.profiles?.[key])continue
  files[key]=body
  profiles[key]=hash(body)
 }
 function write(file,body){
  if(fs.existsSync(file)&&fs.readFileSync(file,'utf8')===body)return
  const tmp=file+'.'+require('node:crypto').randomUUID()+'.tmp'
  fs.writeFileSync(tmp,body,{flag:'wx'});fs.renameSync(tmp,file)
 }
 for(const [key,body] of Object.entries(files))write(safe('library',team,...key.split('/')),body)
 for(const key of before.files)if(!Object.hasOwn(files,key)&&/^(shared\/[\w-]+\.md|agents\/A\d+\/skills\.json)$/.test(key)){
  const old=safe('library',team,...key.split('/'));if(fs.existsSync(old))fs.unlinkSync(old)
 }
 write(index,JSON.stringify({revision:view.revision,files:Object.keys(files),profiles,documents:docs.map((d,i)=>({name:d.name,path:'shared/'+names[i],author:d.versions.at(-1).author}))},null,2))
}
module.exports={migrate,catalog,project,journal,artifact,dir,publish,assigned}

// A snapshot contains the complete chain up to the checkpoint, including older sessions.
const zlib=require('node:zlib')
function snapshot(p,r,kind){
 const folder=dir('projects',number(p.id),'history')
 const key=kind+'-'+number(kind==='session'?r.sessions.at(-1).id:p.revision)
 const dest=safe('projects',number(p.id),'history',key+'.json.gz')
 const tmp=path.join(folder,require('node:crypto').randomUUID()+'.tmp')
 const performance=(r?.actors||[]).map(a=>{
  const byAgent=r.events.filter(e=>e.actor===a.id)
  return {id:a.id,role:a.role,estimatedAccuracy:require('./Agora-Activity.cjs').voteScore(r.events,a.id),ballots:byAgent.filter(e=>e.type==='Ballot').length,submissions:byAgent.filter(e=>e.type==='Submitted').length,reviews:byAgent.filter(e=>e.type==='Review').length,approvedTasks:r.tickets.filter(t=>t.owner===a.id&&t.done).length}
 })
 const payload=JSON.stringify({schema:1,created:new Date().toISOString(),project:p,journal:r,performance})
 fs.writeFileSync(tmp,zlib.gzipSync(payload),{flag:'wx',flush:true})
 try{fs.copyFileSync(tmp,dest,fs.constants.COPYFILE_EXCL)}finally{fs.unlinkSync(tmp)}
}
function history(id,key){
 const folder=safe('projects',number(id),'history')
 const keys=fs.existsSync(folder)?fs.readdirSync(folder).filter(name=>/^(session|finish|archive)-\d+\.json\.gz$/.test(name)).map(name=>name.slice(0,-8)):[]
 if(!key)return keys
 if(!keys.includes(key))throw Error('Unknown checkpoint')
 return JSON.parse(zlib.gunzipSync(fs.readFileSync(safe('projects',number(id),'history',key+'.json.gz'))))
}
Object.assign(module.exports,{snapshot,history})

module.exports.suite=(id,session)=>safe('projects',number(id),'artifacts',number(session),'acceptance.json')
