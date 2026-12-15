'use strict'
const test=require('node:test'), assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const {spawn,execFile}=require('node:child_process'),run=require('node:util').promisify(execFile)
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function listen(server){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 return server.address().port
}
test('Fresh portable instance with two fixture models, all ballots and comparison',{timeout:45000},async t=>{
 const root=fs.mkdtempSync(path.join(__dirname,'agora-test-'))
 const dir=path.join(root,'runs','trial')
 const hits=new Map()
 const fixture=http.createServer(async(req,res)=>{
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'alpha'},{id:'beta'}]}))
  let body='';for await(const part of req)body+=part
  const {messages,model}=JSON.parse(body)
  hits.set(model,(hits.get(model)||0)+1)
  const content=messages[0].content.startsWith('You are Agora')?'Ready to begin.\nACTION:START':messages.at(-1).content.includes('Return only a complete standalone')?'<!doctype html><html><body>Fixture</body></html>':'YES. Contract test only.'
  res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}))
 })
 let server
 t.after(async()=>{
  if(server&&server.exitCode===null&&server.signalCode===null)await new Promise(done=>{server.once('exit',done);server.kill()})
  fixture.close()
  fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:100})
 })
 const base='http://127.0.0.1:'+await listen(fixture)+'/v1'
 const reserved=http.createServer(),port=await listen(reserved)
 await new Promise(done=>reserved.close(done))
 const env={...process.env,AGORA_PORT:String(port),AGORA_TOKEN_FIXTURE:''}
 for(const f of fs.readdirSync(__dirname))if(f.endsWith('.cjs')||f.endsWith('.svg')||f==='Orchestrator.html'||['Agora-Benchmark','Estuary.json','Historical.json'].includes(f))fs.cpSync(path.join(__dirname,f),path.join(root,f),{recursive:true})
 const node=async(cwd,...args)=>(await run(process.execPath,args,{cwd,env,windowsHide:true})).stdout
 await node(root,'benchmark.cjs','new','trial')
 await assert.rejects(node(root,'benchmark.cjs','new','trial'),/already exists/)
 const cli=(...args)=>node(dir,'agora.cjs',...args)
 await cli('add','fixture',base)
 await cli('bind','fixture','alpha','1')
 await cli('bind','fixture','beta','1','Tester')
 await cli('bind','fixture','alpha','1','A08')
 assert.match(await node(dir,'preflight.cjs','--chat'),/Ready for 21/)
 server=spawn(process.execPath,['agora.cjs','serve'],{cwd:dir,env,windowsHide:true,stdio:['ignore','ignore','pipe']})
 let errors='';server.stderr.on('data',chunk=>errors+=chunk)
 const url='http://127.0.0.1:'+port
 for(let i=0;i<100;i++){
  if(server.exitCode!==null)throw Error(errors)
  if(await fetch(url+'/teams').then(r=>r.ok).catch(()=>false))break
  await wait(100)
 }
 assert.match(await cli('teams'),/Estuary Lab/)
 assert.match(await cli('projects'),/Estuary/)
 assert.match(await cli('agents','1'),/beta/)
 assert.equal((await fetch(url+'/team/1/?project=1')).status,200)
 const chat=(data,p=1)=>fetch(url+'/orchestrator/1/'+p,data?{method:'POST',headers:{origin:url,'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
 const ask={op:'send',text:'Start the project',attachment:{name:'brief.md',text:'Only the model should receive this text.'}}
 assert.equal((await chat(ask,2)).status,400)
 assert.equal((await chat({...ask,attachment:{name:'test.md',text:'x'.repeat(8193)}})).status,400)
 const first=await (await chat(ask)).json()
 assert.equal(first.rows.at(-1).proposal.op,'start')
 assert(!JSON.stringify(first).includes(ask.attachment.text))
 const action={op:'reject',id:first.rows.at(-1).proposal.id}
 assert.equal((await chat(action)).status,200)
 assert.equal((await chat({...action,op:'apply'})).status,400)
 assert(!fs.existsSync(path.join(dir,'Agora-project-1.json')))
 assert.equal((await (await chat(null,0)).json()).rows.length,0)
 const message=async text=>(await (await chat({op:'send',text},0)).json()).rows.at(-1)
 const health=await message('Do a quick check to each agent. Are they available?')
 assert.equal(health.checks.length,22)
 assert(health.checks.every(a=>!a.issue))
 assert(!health.proposal)
 assert(!health.text.includes('ACTION:'))
 const goal=await message('Develop a 2048 game')
 assert.equal(goal.proposal.op,'create')
 const follow=await message('Use the team to develop it')
 assert.equal(follow.proposal.brief,goal.proposal.brief)
 assert(!follow.text.includes('ACTION:'))
 assert.equal((await chat({op:'apply',id:goal.proposal.id},0)).status,400)
 assert.equal((await chat({op:'reject',id:follow.proposal.id},0)).status,200)
 const talk=await message('Explain the workflow')
 assert(!talk.proposal&&!talk.text.includes('ACTION:'))
 const second=await (await chat(ask)).json()
 const approve={op:'apply',id:second.rows.at(-1).proposal.id}
 assert.equal((await chat(approve)).status,200)
 assert.equal((await chat(approve)).status,400)
 let journal
 for(let i=0;i<100;i++){
  journal=await (await fetch(url+'/journal/1')).json()
  if(!journal.running)break
  await wait(100)
 }
 assert.equal(journal.events.at(-1).type,'Ready for inspection',JSON.stringify(journal.events.at(-1)))
 assert.equal(journal.events.filter(e=>e.type==='Ballot').length,84)
 assert(hits.get('beta')>=25)
 await node(root,'benchmark.cjs','compare','trial')
 const report=JSON.parse(fs.readFileSync(path.join(dir,'report.json')))
 assert(report.inputMatches)
 assert.equal(report.audit.completed,4)
 const build=await message('Use the team to build a simple clock website')
 assert.equal(build.proposal.op,'create')
 const apply={op:'apply',id:build.proposal.id}
 const result=await (await chat(apply,0)).json()
 assert.equal(result.rows.at(-1).proposal.projectId,2)
 assert.equal((await chat(apply,0)).status,400)
 const projects=await (await fetch(url+'/projects')).json()
 assert.equal(projects.length,2)
 assert.equal(projects[1].team,1)
 assert.match(projects[1].brief,/clock website/)
 for(let i=0;i<100;i++){
  journal=await (await fetch(url+'/journal/2')).json()
  if(!journal.running)break
  await wait(100)
 }
 assert.equal(journal.events.filter(e=>e.type==='Ballot').length,84)
 await cli('bind','fixture','absent','1','A08')
 const failed=await message('Are all agents available?')
 assert.deepEqual(failed.checks.filter(c=>c.issue).map(c=>c.id),['A08'])
 assert(!failed.proposal)
 assert(!(await message('Build a website')).proposal)
 assert.equal(report.sessions[0][8].model,'alpha')
 const checklist=path.join(dir,'checks.json')
 const data=JSON.parse(fs.readFileSync(checklist))
 assert.equal(data.sha256,report.audit.files[0].sha256)
 data.checks[0]={...data.checks[0],passed:false,seen:'Fixture has no game'}
 fs.writeFileSync(checklist,JSON.stringify(data))
 await node(root,'benchmark.cjs','compare','trial')
 data.sha256='stale'
 fs.writeFileSync(checklist,JSON.stringify(data))
 await assert.rejects(node(root,'benchmark.cjs','compare','trial'),/changed artifact/)
})
