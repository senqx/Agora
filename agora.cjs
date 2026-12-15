'use strict'
const fs=require('node:fs'),path=require('node:path')
const config=path.join(__dirname,'agora.models.json')
function load(){return fs.existsSync(config)?JSON.parse(fs.readFileSync(config,'utf8').replace(/^\uFEFF/,'')):{providers:[],bindings:[]}}
function save(c){fs.writeFileSync(config+'.tmp',JSON.stringify(c,null,2)+'\n');fs.renameSync(config+'.tmp',config)}
function local(url){
 const u=new URL(url)
 if(u.protocol!=='http:'||!['localhost','127.0.0.1'].includes(u.hostname)||!u.port||Number(u.port)<1024||u.pathname.replace(/\/$/,'')!=='/v1'||u.username||u.password||u.hash||u.search)throw Error('Use http://127.0.0.1:PORT/v1')
 return 'http://127.0.0.1:'+u.port+'/v1'
}
function resolve(team,actor,c=load()){
 const candidates=['A'+String(actor?.id??0).padStart(2,'0'),actor?.role||'Orchestrator','*']
 for(const scope of [String(team),'*'])for(const target of candidates){
  const b=c.bindings.find(b=>b.team===scope&&b.target===target)
  if(b){
   const p=c.providers.find(p=>p.name===b.provider)
   if(!p)throw Error('Missing provider '+b.provider)
   return {provider:p.name,endpoint:local(p.url),model:b.model}
  }
 }
 throw Error('No model assigned for '+candidates[0]+'. Set a default binding first.')
}
function auth(provider){return process.env['AGORA_TOKEN_'+provider.toUpperCase()]||''}
async function models(p){
 const key=auth(p.name)
 const res=await fetch(local(p.url)+'/models',{headers:key?{Authorization:'Bearer '+key}:{},redirect:'error',signal:AbortSignal.timeout(8000)})
 if(!res.ok)throw Error('HTTP '+res.status)
 const list=(await res.json()).data
 if(!Array.isArray(list))throw Error('Missing models list')
 return list.map(x=>x.id)
}
module.exports={resolve,load,auth,local,models,save}
async function main([op,a,b,c,d]){
 const cfg=load()
 const url='http://127.0.0.1:'+(process.env.AGORA_PORT||4317)
 async function service(route,body){
  const r=await fetch(url+route,body?{method:'POST',headers:{origin:url,'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  const result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
 }
 if(op==='bridge')return require('./Agora-Bridge.cjs')(a,b);if(op==='serve'){require('./Agora-Control.cjs');return}
 if(op==='add'){
  if(!/^[a-z][a-z0-9_]{0,31}$/.test(a||''))throw Error('Choose a short lowercase provider name.')
  const p={name:a,url:local(b)};if(cfg.providers.some(q=>q.name===a&&q.url!==p.url))throw Error('Use a new provider name or unbind and remove the existing one.')
  cfg.providers=cfg.providers.filter(x=>x.name!==a).concat(p);save(cfg)
  return console.log('Registered',p.name,p.url,'· Run models to check availability.')
 }
 if(op==='models'){
  const choices=cfg.providers.length?cfg.providers:[{name:'ollama',url:'http://127.0.0.1:11434/v1'},{name:'studio',url:'http://127.0.0.1:1234/v1'}]
  await Promise.all(choices.map(async p=>{
   try{const ids=await models(p);console.log(p.name,p.url,JSON.stringify(ids));if(!ids.length)process.exitCode=1}
   catch(e){console.error(p.name,p.url,e.cause?.code||e.message);process.exitCode=1}
  }));return
 }
 if(op==='unbind'){
  const team=a||'*',target=b||'*'
  cfg.bindings=cfg.bindings.filter(x=>x.team!==team||x.target!==target);save(cfg);return
 }
 if(op==='remove'){
  if(cfg.bindings.some(x=>x.provider===a))throw Error('Remove this provider’s bindings first.')
  cfg.providers=cfg.providers.filter(x=>x.name!==a);save(cfg);return
 }
 if(op==='bind'){
  if(!cfg.providers.some(p=>p.name===a)||!b||b.length>140)throw Error('Register a provider and specify its model ID.')
  const team=c||'*',target=d||'*';if((team!=='*'&&!/^[1-9]\d*$/.test(team))||target.length>80||team==='*'&&target!=='*')throw Error('Choose a team ID for role or individual bindings.')
  cfg.bindings=cfg.bindings.filter(x=>x.team!==team||x.target!==target).concat({team,target,provider:a,model:b})
  save(cfg);return console.log('Saved',team,target,a,b)
 }
 if(op==='teams'||op==='projects')return console.table((await service('/'+op)).map(({id,name,status,team})=>({id,name,status,team})))
 if(op==='agents'){
  const state=await service('/team/'+Number(a)+'/state'),t=state.model.t
  return console.table([null,...t.agents.map(x=>({id:x.id,role:t.roles[x.role]}))].map(x=>{
   const item={id:x?.id||0,role:x?.role||'Orchestrator'}
   try{return {...item,...resolve(a,x,cfg)}}catch{return {...item,model:'Unassigned'}}
  }))
 }
 if(op==='repair'){
  if(!b?.trim())throw Error('Supply one quoted bug report.')
  return console.log(await service('/local',{op:'repair',registry:true,project:Number(a),feedback:b}))
 }
 if(op==='run'||op==='stop')return console.log(await service('/local',{op:op==='run'?'start':'stop',registry:true,project:Number(a)}))
 if(op==='status'){
  const r=await service('/journal/'+Number(a));console.log(JSON.stringify({status:r.status,latest:r.events?.at(-1)},null,2));return
 }
 console.log('node agora.cjs serve | bridge ADAPTER PORT | unbind [TEAM [TARGET]] | remove NAME | models | add NAME URL | bind NAME MODEL [TEAM [ROLE_OR_A01]] | teams | agents TEAM | projects | run PROJECT | repair PROJECT "BUG REPORT" | status PROJECT | stop PROJECT')
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.cause?.code||e.message);process.exitCode=1})
