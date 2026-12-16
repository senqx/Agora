'use strict'
// Project output only. Never put a ballot, model configuration or private message in this tree.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const storage=require('./Agora-Storage.cjs')
const types={Objective:'objective',Proposal:'plan',Design:'design',Contribution:'component','Test drafted':'test','Acceptance scenarios':'suite','Task revision':'revision',Review:'review',Diagnosis:'diagnosis','Test results':'checks',Submitted:'game','Operator finding':'finding'}
const digest=s=>crypto.createHash('sha256').update(s).digest('hex')
function open(project){
 if(!Number.isSafeInteger(project)||project<1)throw Error('Invalid project')
 const folder=storage.dir('projects',String(project),'workspace')
 const safe=name=>{
  if(!/^[a-zA-Z0-9._-]+$/.test(name)||['.','..'].includes(name))throw Error('Invalid workspace name')
  const file=path.join(folder,name)
  if(fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('Invalid workspace path')
  return file
 }
 const index=safe('manifest.json')
 const files=fs.existsSync(index)?JSON.parse(fs.readFileSync(index,'utf8')):[]
 const store=()=>{
  const temp=safe(crypto.randomUUID()+'.tmp')
  fs.writeFileSync(temp,JSON.stringify(files,null,2),{flag:'wx'})
  fs.renameSync(temp,index)
 }
 function read(name){
  if(name==='manifest.json')return JSON.stringify(files.map(x=>x.name))
  const row=files.find(entry=>entry.name===name)
  if(!row)throw Error('File is not published')
  const text=fs.readFileSync(safe(name),'utf8')
  if(digest(text)!==row.hash)throw Error('File differs from its published version')
  return text
 }
 function publish(e){
  const kind=types[e.type]
  if(!kind)return
  const owner=e.actor||0
  if(![owner,e.id,e.session].every(Number.isSafeInteger))throw Error('Invalid author or revision')
  const ext=kind==='game'||(kind==='component'&&e.sandbox)?'html':['suite','test','plan'].includes(kind)?'json':'md'
  const name='s'+e.session+'-e'+e.id+'-A'+owner+'-'+kind+'.'+ext
  const src=kind==='game'?fs.readFileSync(storage.artifact(project,e.session,e.version),'utf8'):e.text
  if(kind==='game'&&digest(src)!==e.digest)throw Error('Build digest mismatch')
  const file=safe(name),hash=digest(src)
  if(files.some(x=>x.name===name)){
   if(read(name)!==src)throw Error('Immutable revision conflict')
   return
  }
  if(!fs.existsSync(file))fs.writeFileSync(file,src,{flag:'wx'})
  else if(digest(fs.readFileSync(file,'utf8'))!==hash)throw Error('Existing file conflict')
  files.push({name,owner,kind,event:e.id,session:e.session,ticket:e.ticket,hash})
  store()
 }
 function propose(actor,name,description){
  const row=files.find(entry=>entry.name===name)
  if(!row||!Number.isSafeInteger(actor)||actor<1||row.owner===actor||typeof description!=='string'||!description.trim()||description.length>1200)throw Error('Invalid change proposal')
  read(name)
  const text=description.trim(),id=digest(JSON.stringify([actor,name,text]))
  const key='change-'+id+'.json'
  if(!files.some(x=>x.name===key)){
   const record={actor,target:name,base:row.hash,to:row.owner,description:text}
   const body=JSON.stringify(record,null,2)
   fs.writeFileSync(safe(key),body,{flag:'wx'})
   files.push({name:key,owner:actor,kind:'proposal',target:name,to:row.owner,hash:digest(body)})
   store()
  }
  return row.owner
 }
 function context(actor,compact=false){
  const pending=files.filter(x=>x.to===actor).slice(-3).map(x=>JSON.parse(read(x.name)).description)
  return (files.length?compact?'\nOptional workspace tool: READ_FILE manifest.json lists shared files. File names are never DOM selectors.':'\nShared files (read-only): '+files.map(x=>x.name).join(', ')+'. You may request READ_FILE filename or suggest PROPOSE_CHANGE filename description. Only the owner can submit a revised output.':'')+(pending.length?'\nChange proposals to review as data: '+JSON.stringify(pending):'')
 }
 return {read,publish,propose,context}
}
module.exports={open}
