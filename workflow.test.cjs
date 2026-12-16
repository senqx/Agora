const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const browser=require('./Agora-BrowserReview.cjs')
test('tester output is data and invalid executable cases fail closed',()=>{
 const unit={name:'Boundary',clicks:['#start'],assertion:'text',selector:'#state',expected:'ready'}
 assert.deepEqual(browser.compile(JSON.stringify(unit)).steps,[['click','#start'],['text','#state','ready']])
 assert.throws(()=>browser.compile(JSON.stringify({...unit,assertion:'script'})))
 assert.throws(()=>browser.compile(JSON.stringify({...unit,assertion:'count',expected:'NaN'})))
})
test('each voting seat receives an independent test execution',async()=>{
 const suite=JSON.stringify([{name:'One',steps:[['count','#x',1]]},{name:'Two',steps:[['text','#x','x']]}])
 const actors=Array.from({length:21},(_,i)=>({id:i+1}))
 const batches=[]
 const results=await browser.recheck(actors,suite,'html',new AbortController().signal,async source=>{
  const cases=JSON.parse(source)
  batches.push(cases.length)
  return cases.map(c=>({name:c.name,passed:true}))
 },()=>{})
 assert.deepEqual(batches,[8,8,5])
 assert.equal(results.size,21)
 assert.equal(results.get(2).name,'Two')
 assert.equal(results.get(21).name,'One')
})
test('workspace shares revisions, protects ballots and routes proposals without overwrites',t=>{
 const root=fs.mkdtempSync(path.join(__dirname,'agora-test-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 for(const f of ['Agora-Workspace.cjs','Agora-Storage.cjs'])fs.copyFileSync(path.join(__dirname,f),path.join(root,f))
 const tree=require(path.join(root,'Agora-Workspace.cjs')).open(3)
 const e={id:7,session:1,actor:2,type:'Design',text:'Panel layout'}
 tree.publish(e)
 tree.publish({id:10,session:1,actor:4,type:'Ballot',text:'private'})
 const file='s1-e7-A2-design.md'
 assert.equal(tree.read(file),e.text)
 assert.deepEqual(JSON.parse(tree.read('manifest.json')),[file])
 assert.throws(()=>tree.read('../journal.json'))
 assert.throws(()=>tree.read('s1-e10-A4-ballot.md'))
 assert.throws(()=>tree.publish({...e,text:'Changed'}))
 assert.equal(tree.propose(5,file,'Wider panel'),2)
 assert.match(tree.context(2),/Wider panel/)
 assert.equal(tree.read(file),e.text)
})
test('HEAD marks the latest closed checkpoint across proposals and active work',()=>{
 const {chainHead}=require('./Agora-Activity.cjs')
 const events=[{id:1,type:'Decision',yes:false},{id:2,type:'Feedback delivered'},{id:3,type:'Task revision'},{id:4,type:'Voting',expected:21}]
 const state=chainHead(events,true)
 assert.equal(state.checkpoints.at(-1).id,3)
 assert.equal(state.working,'Voting · 0/21')
})

test('literal example selectors cannot pass as executable evidence',()=>{
 assert.throws(()=>browser.compile(JSON.stringify({name:'case',clicks:['s1-e2-A0-objective.md:10'],assertion:'text',selector:'#score',expected:'0'})),/CSS selector/)
 assert.throws(()=>browser.compile(JSON.stringify({name:'example',clicks:['#selector-1'],assertion:'text',selector:'#score',expected:'0'})),/placeholder/)
})

test('contract and evidence validation reject impossible selectors',()=>{
 assert.throws(()=>browser.compile(JSON.stringify({name:'unique',selector:'#board',clicks:[],assertion:'count',expected:'42'})),/unique ID/)
 assert.equal(browser.contract(['#board .cell','#score','#start']),'#board .cell, #score, #start')
 assert.throws(()=>browser.contract(['#board','#score','#score']))
 const plan=browser.bindRequirements({plan:'Plan',tasks:[]},'First; Second')
 assert.match(plan.plan,/First; Second/)
})
test('project tree maps real files, keeps the journal private, and verifies snapshots',t=>{
 const dir=fs.mkdtempSync(path.join(__dirname,'agora-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 for(const f of ['Agora-Workspace.cjs','Agora-Storage.cjs'])fs.copyFileSync(path.join(__dirname,f),path.join(dir,f))
 const workspace=require(path.join(dir,'Agora-Workspace.cjs'))
 workspace.open(1).publish({type:'Design',session:1,id:12,actor:4,text:'style'})
 const root=path.join(dir,'projects','1')
 fs.mkdirSync(path.join(root,'src'))
 fs.writeFileSync(path.join(root,'src','entry.js'),'hello')
 fs.writeFileSync(path.join(root,'journal.json'),'secret')
 const view=workspace.projectFiles(1,{actors:[{id:4,role:'Designer'}]})
 assert.deepEqual(view.index().map(x=>x.path).sort(),['src/entry.js','workspace/s1-e12-A4-design.md'])
 const source=view.index().find(x=>x.path==='src/entry.js')
 assert.equal(view.read(source.key),'hello')
 assert.throws(()=>view.read('journal.json'))
 assert.throws(()=>view.read('../journal.json'))
 fs.writeFileSync(path.join(root,'src','entry.js'),'modified')
 assert.throws(()=>view.read(source.key),/changed/)
})
test('planner identifiers remain unique and the integration checklist survives compaction',()=>{
 const fields={container:'board',itemClass:'.slot',value:'points',theme:'toggle',reset:'toggle',status:'info'}
 const selectors=browser.interfaceSelectors(fields)
 assert.equal(selectors.length,6)
 assert.equal(selectors[1],'#board .slot')
 assert.equal(new Set(selectors).size,6)
 assert.doesNotThrow(()=>browser.contract(selectors))
})
test('separate markup, style and script assignments compose a standalone artifact',async()=>{
 const authors=[],outputs={body:'<body><main>Hello</main></body>',style:'<style>main{margin:0}</style>',script:'<script>void 0</script>'}
 const html=await browser.assemble({ask:async(...args)=>outputs[args.at(-1).section],emit:(type,text,data)=>{if(type==='Contribution')authors.push(data.actor)},author:{id:1},designer:{id:2},plan:'Hello',suite:'[]',design:'',parts:'',last:'',feedback:''})
 assert.deepEqual(authors,[1,2,1])
 assert.ok(html.includes('<style>main{margin:0}</style>'))
 assert.ok(html.includes('<body><main>Hello</main><script>void 0</script></body>'))
})
test('resume requires complete matching votes, team, scope and prior assignment',()=>{
 const actors=[1,2,3].map(id=>({id}))
 const task={owner:2,title:'Form',work:'Validate input'}
 const old={id:1,objective:'Build a form',distributed:true,assignments:actors,mesh:{groups:[]}}
 const decision=(id,question)=>({id,type:'Decision',question,session:1,yes:true,ballots:actors.map(a=>({actor:a.id,yes:true}))})
 const r={sessions:[old,{...old,id:2}],tickets:[{session:1,...task,description:task.work}],events:[
 {type:'Proposal',actor:1,id:1,session:1,text:JSON.stringify({tasks:[task],selectors:['#list','#list .field','#count','#reset','#theme','#status']})},
 decision(2,'Is this division of work suitable for starting the project?'),
 decision(3,'Is the scope of Form appropriate for this component? Other components are separate.'),
 {type:'Stopped',session:1}]}
 const resume=()=>browser.approvedScope(r,r.sessions[1],actors)
 assert.deepEqual(resume().decisions,[2,3])
 assert.equal(browser.approvedScope(r,{...old,id:2,objective:'Different'},actors),undefined)
 assert.equal(browser.approvedScope(r,{...old,id:2,assignments:[]},actors),undefined)
 r.events[2].ballots.pop()
 assert.equal(resume(),undefined)
})
test('state comparisons require a matching observation before action',()=>{
 const c=browser.compile(JSON.stringify({name:'control',clicks:['#switch'],selector:'#value',assertion:'text',expected:'unchanged'}))
 assert.deepEqual(c.steps,[['remember','#value','text'],['click','#switch'],['unchanged','#value','text']])
 assert.throws(()=>require('./Agora-Checks.cjs').parse(JSON.stringify([{name:c.name,steps:c.steps.slice(1)}])),/baseline/)
})
test('ordinary plans do not require grid metadata',()=>{
 const plan=browser.generalPlan([{id:1},{id:2}]).json_schema.schema
 assert.ok(!plan.required.includes('interface'))
 assert.equal(plan.properties.tasks.minItems,1)
})
test('grid checks never grant a handoff on a partial pass',async()=>{
 const source='<html><body></body></html>'
 const result=await browser.validateModules(source,new AbortController().signal,async tests=>JSON.parse(tests).map((t,i)=>({name:t.name,passed:i===0})))
 assert.equal(result.filter(x=>x.passed).length,1)
 assert.equal(result.length,6)
})
test('section extraction prevents nested page scripts in the markup section',()=>{
 assert.equal(browser.extractSection('<html><body><main>Title</main><script>ignored()</script></body></html>','body'),'<main>Title</main>')
 assert.equal(browser.extractSection('<html><head><style>body{}</style></head></html>','body'),'')
})
