'use strict'
const test=require('node:test'), assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const {spawn,execFile}=require('node:child_process'),run=require('node:util').promisify(execFile)
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function listen(server){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 return server.address().port
}
test('Fresh portable instance with two fixture models, all ballots and comparison',{timeout:150000},async t=>{
 const root=fs.mkdtempSync(path.join(__dirname,'agora-test-'))
 const dir=path.join(root,'runs','trial')
 const hits=new Map(),turns=[]
 const start={action:'start',direction:''}
 const draft={action:'create',name:'Puzzle',brief:'Create an original numeric puzzle for the browser.',criteria:'Show a playable board and restart control.'}
 const clock={action:'create',name:'Clock',brief:'Build a clock website for a classroom.',criteria:'Display the time in large type with seconds.'}
 const answers=[start,{action:'check'},draft,draft,{action:'reply',message:'The team reviews the plan.'},start,
  {action:'clarify',message:'What would you like the class to see?'},clock,{action:'check'},clock]
 const details=['2048 game','2048 game','clock website','website']
 let needInput=false
 const calls=[]
 const fixture=http.createServer(async(req,res)=>{
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'alpha'},{id:'beta'}]}))
  let body='';for await(const part of req)body+=part
  const {messages,model}=JSON.parse(body)
  calls.push({model,prompt:messages.map(m=>m.content).join(" ")})
  hits.set(model,(hits.get(model)||0)+1)
  const content=needInput&&messages.at(-1).content.includes('As Planner')?(needInput=false,'WAIT_FOR_INPUT Which layout?'):messages[0].content.startsWith('You are Agora')?(turns.push(messages),JSON.stringify(answers.shift())):messages[0].content.startsWith('Review whether')?JSON.stringify({feature:details.shift()}):messages.at(-1).content.includes('As Planner')?JSON.stringify({plan:'Deliver widget',tasks:[{title:'Widget',owner:1,work:'Make a widget',after:[]}]}):messages.at(-1).content.includes('Write executable browser tests')&&!messages.at(-1).content.includes('Binary question:')?'[{"name":"Load","steps":[["text","body","Fixture"]]}]':messages.at(-1).content.includes('Return only a complete standalone')?'<!doctype html><html><body>Fixture</body></html>':'YES. Contract test only.'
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
 for(const f of fs.readdirSync(__dirname))if(f.endsWith('.cjs')||f.endsWith('.svg')||f==='Orchestrator.html'||f==='Smoke.html'||['Agora-Benchmark','Estuary.json','Historical.json'].includes(f))fs.cpSync(path.join(__dirname,f),path.join(root,f),{recursive:true})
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
 let errors='';server.stderr.on('data',chunk=>{errors+=chunk;process.stderr.write(chunk)})
 const url='http://127.0.0.1:'+port
 for(let i=0;i<300;i++){
  if(server.exitCode!==null)throw Error(errors)
  if(await fetch(url+'/teams').then(r=>r.ok).catch(()=>false))break
  await wait(100)
 }
 assert.match(await cli('teams'),/Estuary Lab/)
 assert.equal(JSON.parse(await cli('public')).length,4)
 assert.equal(JSON.parse(await cli('smoke','1')).unassigned,0)
 const plugins=JSON.parse(await cli('plugins','1'))
 assert(plugins.length>=3&&plugins.every(p=>!p.enabled))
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
 assert(!fs.existsSync(path.join(dir,'projects','1','journal.json')))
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
 for(let i=0;i<300;i++){
  journal=await (await fetch(url+'/journal/1')).json()
  if(!journal.running)break
  await wait(100)
 }
 assert.equal(journal.events.at(-1).type,'Ready for inspection',JSON.stringify(journal.events.at(-1)))
 assert.equal(journal.events.filter(e=>e.type==='Ballot').length,126)
 assert.match(await cli('check','1'),/"passed": true/)
 assert.match(await cli('watch','1'),/HEAD/)
 assert(hits.get('beta')>=25)
 await node(root,'benchmark.cjs','compare','trial')
 const report=JSON.parse(fs.readFileSync(path.join(dir,'report.json')))
 assert(report.inputMatches)
 assert.equal(report.audit.completed,6)
 const clarify=await message('I have an idea for the classroom.')
 assert.equal(clarify.action,'clarify')
 assert(!clarify.proposal)
 const build=await message('Maybe just a clock website, big enough to read from the back.')
 assert(turns.at(-1).some(m=>m.content===clarify.text))
 assert.equal(build.proposal.criteria,clock.criteria)
 assert.equal(build.proposal.op,'create')
 const apply={op:'apply',id:build.proposal.id}
 const result=await (await chat(apply,0)).json()
 const live=(await (await fetch(url+'/team/1/state')).json()).development
 assert.equal(live.id,2)
 assert(live.events>0)
 assert.equal(result.rows.at(-1).proposal.projectId,2)
 assert.equal((await chat(apply,0)).status,400)
 const projects=await (await fetch(url+'/projects')).json()
 assert.equal(projects.length,2)
 assert.equal(projects[1].team,1)
 assert.match(projects[1].brief,/clock website/)
 for(let i=0;i<300;i++){
  journal=await (await fetch(url+'/journal/2')).json()
  if(!journal.running)break
  await wait(100)
 }
 assert.equal(journal.events.filter(e=>e.type==='Ballot').length,126)
 const done=(await (await fetch(url+'/team/1/state')).json()).development
 assert.equal(done.id,2);assert.equal(done.running,false);assert.equal(done.stage,'Ready for inspection')
 await cli('bind','fixture','absent','1','A08')
 const failed=await message('Are all agents available?')
 assert.deepEqual(failed.checks.filter(c=>c.issue).map(c=>c.id),['A08'])
 assert(!failed.proposal)
 assert(!(await message('Build a website')).proposal)
 assert.equal(report.sessions[0][8].model,'alpha')
 assert.equal(answers.length,0)
 const change=payload=>fetch(url+'/projects',{method:'POST',headers:{origin:url,'Content-Type':'application/json'},body:JSON.stringify(payload)})
 const remove={action:'delete',id:2,revision:projects[1].revision,confirm:projects[1].name}
 assert.equal((await change({...remove,confirm:'Wrong name'})).status,400)
 assert.equal((await change({...remove,revision:0})).status,400)
 assert.equal((await change(remove)).status,200)
 assert.equal((await (await fetch(url+'/team/1/state')).json()).development.id,1)
 assert.equal((await change(remove)).status,400)
 assert.equal((await (await fetch(url+'/projects')).json()).length,1)
 assert(!fs.existsSync(path.join(dir,'projects','2','journal.json')))
 assert(!fs.existsSync(path.join(dir,'projects','2')))
 assert(fs.existsSync(path.join(dir,'projects','1','artifacts')))
 const extra=await (await change({action:'create',name:'Second',brief:'Separate example'})).json()
 assert.equal(extra.id,3)
 assert.equal((await change({action:'delete',id:3,revision:extra.revision,confirm:'Second'})).status,200)
 assert.equal((await (await fetch(url+'/teams')).json()).length,1)
 const setup={name:'Parallel lab',purpose:'Build standalone HTML projects',agents:Array.from({length:21},(_,i)=>({role:['Engineer','Tester','Designer','Planner'][Math.min(i,3)],brief:'Responsibility '+i})),groups:[{name:'Delivery',members:[1,2,3]}]}
 fs.writeFileSync(path.join(dir,'setup.json'),JSON.stringify(setup))
 const created=JSON.parse(await cli('team-new','setup.json'))
 assert.equal(created.status,'live')
 await cli('bind','fixture','alpha','2')
 fs.writeFileSync(path.join(dir,'review.md'),'# Example')
 await cli('publish','2','review.md','skill')
 await cli('assign-skill','2','review.md',JSON.stringify({agents:[1],groups:[],roles:[]}))
 const files=JSON.parse(fs.readFileSync(path.join(dir,'library','team-2','agents','A01','skills.json')))
 assert.equal(files[0].name,'review.md')
 const binding=(who,body)=>fetch(url+'/teams/2/models/'+who,body?{method:'POST',headers:{origin:url,'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
 const info=await (await binding(1)).json()
 assert.equal(info.current.model,'alpha')
 assert.deepEqual(info.context.skills,['review.md'])
 assert(!JSON.stringify(info).includes('# Example'))
 const draftNote=await (await binding(1,{action:'draft',stamp:info.stamp})).json()
 assert(draftNote.notes)
 assert(!calls.at(-1).prompt.includes('# Example'))
 const switchRequest={action:'switch',stamp:info.stamp,notes:'Remember the notebook conventions.',provider:'fixture',model:'beta'}
 assert.equal((await binding(1,{...switchRequest,model:'missing'})).status,400)
 assert.equal((await binding(1,switchRequest)).status,200)
 assert.equal((await binding(1,switchRequest)).status,400)
 const modelState=await (await fetch(url+'/team/2/state')).json()
 assert.equal(modelState.modelMap[1].model,'beta')
 assert.equal(modelState.modelMap[2].model,'alpha')
 const summary=(await (await fetch(url+'/teams')).json()).find(t=>t.id===2).overview
 assert.equal(summary.agents,21)
 assert.equal(summary.orchestrator.model,'alpha')
 assert.equal(summary.models.find(x=>x.model==='alpha').count,20)
 assert.equal(summary.models.find(x=>x.model==='beta').count,1)
 assert(!(await (await fetch(url+'/models')).text()).includes('notebook conventions'))
 const project=JSON.parse(await cli('project-new','2','Notes','Create a browser notebook','Text field and counter'))
 needInput=true
 await cli('run',String(project.id))
 const readLive=async()=>await (await fetch(url+'/journal/'+project.id)).json()
 for(let i=0;i<80&&!(await readLive()).questions?.length;i++)await wait(50)
 const waiting=await readLive()
 assert.equal(waiting.status,'Waiting for input')
 assert.equal(waiting.states[4].status,'Waiting for input')
 assert.deepEqual(waiting.states[1].waitingFor,[4])
 const busy=await (await binding(1)).json()
 assert(busy.busy)
 assert.equal((await binding(1,{...switchRequest,model:'alpha',stamp:busy.stamp})).status,400)
 const answer=()=>cli('answer',String(project.id),String(waiting.questions[0].id),'Single column')
 await answer()
 await assert.rejects(answer())
 for(let i=0;i<300&&(await readLive()).running;i++)await wait(100)
 const latest=await readLive()
 assert.equal(latest.status,'Ready for inspection')
 const delivery=path.join(dir,'projects',String(project.id),'artifacts','1')
 const readme=fs.readFileSync(path.join(delivery,'README.md'),'utf8')
 assert.match(readme,/Open v[0-9]+\.html in a modern browser/)
 const chatLog=JSON.parse(fs.readFileSync(path.join(dir,'Agora-chat-2.json'),'utf8'))
 assert.ok(chatLog[project.id].at(-1).text.includes('projects/'+project.id+'/artifacts/1/'))
 assert.match(chatLog[project.id].at(-1).text,/README\.md/)
 assert.equal(chatLog[project.id].at(-1).role,'assistant')
 const carried=calls.filter(c=>c.prompt.includes('notebook conventions'))
 assert.equal(carried.length,2)
 assert(carried.every(c=>c.model==='beta'&&!c.prompt.includes('Binary question:')&&!c.prompt.includes('# Example')))
 assert.equal(carried[0].model,'beta')
 assert(carried[0].prompt.includes('review.md'))
 assert(!carried[0].prompt.includes('# Example'))
 assert(!carried[0].prompt.includes('Binary question:'))
 assert.equal(latest.questions.length,0)
 assert(latest.events.some(e=>e.type==='Input received'))
 const saved=JSON.parse(await cli('history',String(project.id),'session-1'))
 assert.deepEqual(saved.journal.events,latest.events)
 assert.equal(saved.performance.reduce((sum,a)=>sum+a.ballots,0),126)
 await cli('finish',String(project.id))
 await cli('archive',String(project.id))
 await cli('continue',String(project.id))
 assert.equal(JSON.parse(await cli('history',String(project.id))).length,3)
 await cli('delete-project',String(project.id),'Notes')
 assert(!fs.existsSync(path.join(dir,'projects',String(project.id))))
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

test('Untrusted model text cannot authorize or execute work',()=>{
 const {parsePlan}=require('./Agora-Chat.cjs')
 const choice=v=>({message:{content:JSON.stringify(v)}})
 for(const action of ['apply','delete','start','exec','repair'])assert.throws(()=>parsePlan(choice({action}),['create','reply']))
 assert.throws(()=>parsePlan(choice({action:'create',name:'x'}),['create']))
 assert.throws(()=>parsePlan({finish_reason:'length',...choice({action:'status'})},['status']))
 assert.throws(()=>parsePlan(choice({action:'reply',message:'ACTION:START'}),['reply']))
 assert.deepEqual(parsePlan(choice({action:'status',op:'delete',project:99}),['status']),{action:'status'})
})

test('Pan limits keep the visible graph reachable at any zoom',()=>{
 const code=fs.readFileSync(path.join(__dirname,'Agora-Control.cjs'),'utf8')
 const panel=JSON.parse(code.slice(code.indexOf('const panel=')+12,code.indexOf(',lab="'+ '<!doctype')))
 const body=panel.slice(panel.indexOf('function constrainCamera'),panel.indexOf(' function apply(){',panel.indexOf('function constrainCamera')))
 const clamp=new Function(body+';return constrainCamera')()
 for(const z of [0.1,1,3])for(const sign of [-1,1]){
  const view={x:sign*1e8,y:-sign*1e8,z}
  const units=[{x:100,y:100},{x:300,y:240}]
  clamp(view,units,800,540)
  assert(units.some(u=>view.x+z*u.x>=0&&view.x+z*u.x<=800&&view.y+z*u.y>=0&&view.y+z*u.y<=540))
  if(z===1){assert(view.x+16>=-24&&view.x+384<=824);assert(view.y+42>=-24&&view.y+298<=564)}
 }
})

test('Cancelling a question clears pending state and rejects stale replies',async()=>{
 const controller=new AbortController(),r={events:[]}
 const {inputQueue}=require('./Agora-Activity.cjs')
 const queue=inputQueue(controller.signal,()=>{},r)
 const waiting=queue.ask(1,'Which view?')
 controller.abort()
 await assert.rejects(waiting)
 assert.equal(r.questions.length,0)
 assert.throws(()=>queue.answer(1,'First'))
})

test('Legacy projects migrate once without overwriting unrelated files',t=>{
 const root=fs.mkdtempSync(path.join(__dirname,'agora-test-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const modulePath=path.join(root,'Agora-Storage.cjs')
 fs.copyFileSync(path.join(__dirname,'Agora-Storage.cjs'),modulePath)
 const storage=require(modulePath)
 fs.writeFileSync(path.join(root,'Agora-projects.json'),'[{"id":1}]')
 fs.writeFileSync(path.join(root,'Agora-project-1.json'),'{"project":1}')
 fs.mkdirSync(path.join(root,'Agora-artifacts','1','1'),{recursive:true})
 fs.writeFileSync(path.join(root,'Agora-artifacts','1','1','v1.html'),'example')
 storage.migrate();storage.migrate()
 assert.equal(JSON.parse(fs.readFileSync(storage.journal(1))).project,1)
 assert.equal(fs.readFileSync(storage.artifact(1,1,1),'utf8'),'example')
 fs.writeFileSync(path.join(root,'Agora-project-1.json'),'conflict')
 assert.throws(()=>storage.migrate(),/Conflicting/)
 assert.equal(JSON.parse(fs.readFileSync(storage.journal(1))).project,1)
})
