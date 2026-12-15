'use strict'
const assert=require('node:assert/strict'), test=require('node:test'),fs=require('node:fs'),http=require('node:http')
const {resolve,local}=require('./agora.cjs')
const workflow=require('./Agora-Local.cjs')
test('Model selection uses exact agent, role, team and global precedence',()=>{
 const cfg={providers:[{name:'test',url:'http://localhost:11900/v1/'}],bindings:[['*','*','global'],['6','*','team'],['6','Tester','role'],['6','A08','agent']].map(([team,target,model])=>({team,target,model,provider:'test'}))}
 assert.equal(resolve(6,{id:8,role:'Tester'},cfg).model,'agent')
 assert.equal(resolve(6,{id:9,role:'Tester'},cfg).model,'role')
 assert.equal(resolve(6,{id:9,role:'Designer'},cfg).model,'team')
 assert.equal(resolve(1,null,cfg).model,'global')
 assert.throws(()=>local('https://example.org/v1'))
 assert.throws(()=>local('http://127.0.0.1:8000/v1?model=test'))
 assert.throws(()=>resolve(1,null,{providers:[],bindings:[]}))
})
async function contract(mode){
 let drafts=0,active=0,peak=0,version=0,retries=0,scopeCalls=0
 const messages=[]
 const service=http.createServer(async(req,res)=>{
  const send=obj=>res.end(JSON.stringify(obj))
  if(mode==='structured'||mode==='timeout'){
   res.setHeader('Server','llama.cpp')
   if(req.url==='/props')return send({total_slots:4})
  }
  if(req.url==='/v1/models')return send({data:[{id:'fixture'}]})
  let text='';for await(const part of req)text+=part
  const {messages:input,response_format}=JSON.parse(text)
  const cmd=input.at(-1).content.replace(/^Project requirements from the operator:[\s\S]*?\n\n/,'')
  messages.push(cmd)
  let content='Isolated protocol fixture'
  if(mode!=='duplicate'&&cmd.startsWith('As Planner'))content+=' '+messages.length
  if(cmd.startsWith('Evaluate')||cmd.startsWith('Begin')){assert.match(cmd,/Start with YES or NO|Return one JSON object/);
   if(mode==='timeout'){
    res.writeHead(200)
    res.write('{"choices":[')
    return
   }
   if(cmd.includes('warrant a repair ticket'))assert.match(cmd,/YES means open a repair ticket.*NO means decline/)
   if(cmd.includes('Are there actionable findings'))assert.match(cmd,/YES means request a revision.*NO means decline/)
   content=mode==='invalid'?'abstaining':mode==='repair'&&cmd.includes('Does version 1')?'NO. A09 recommends replacing selection sort with quicksort.':'YES. Test vote.'
   active++;peak=Math.max(peak,active)
   await new Promise(done=>setTimeout(done,25))
   active--
   if(cmd.includes('Does this task specify')&&(mode==='blocked'||mode==='duplicate'||mode==='scope'&&scopeCalls++<21||mode==='transfer'&&scopeCalls++<63))content='NO. A09 recommends replacing selection sort with quicksort.'
   if(mode==='comments'&&cmd.includes('Does this task specify')){
    if(cmd.includes('Role: A1 '))content=cmd.startsWith('Begin')?'NO. Add a test for the empty list.':'NO'
    if(cmd.includes('Role: A2 '))content='NO. Specify the required order.'
   }
   if(mode==='structured'){
    assert.deepEqual(response_format.json_schema.schema.required,['vote','reason'])
    content=JSON.stringify({vote:'YES',reason:'The requested checks match.'})
    if(cmd.includes('Role: A1 '))content=JSON.stringify({vote:'NO',reason:'Add a boundary test.'})
    if(cmd.includes('Role: A2 ')&&!cmd.startsWith('Begin'))content='{"vote":"YES","reason":""}'
   }
   if(cmd.startsWith('Begin'))retries++
  }
  if(cmd.startsWith('Return only'))content='<html><body>Protocol '+(++version)+'</body></html>'
  const short=cmd.startsWith('As Planner')&&((mode==='short'&&drafts++===0)||mode==='truncated')
  send({choices:[{message:{content:short?'TRUNCATED_SENTINEL':content},finish_reason:short?'length':'stop'}]})
 })
 await new Promise(ok=>service.listen(0,'127.0.0.1',ok))
 const actors=Array.from({length:21},(_,i)=>({role:i===0?'Engineer':i===1?'Tester':'Designer',id:i+1,brief:'Test only'}))
 if(mode==='clean')actors[10].role='Planner'
 const session={id:1,assignments:[null,...actors].map(a=>({actor:a?.id||0,model:mode==='missing'?'unknown':'fixture',provider:'local',endpoint:'http://127.0.0.1:'+service.address().port+'/v1'}))}
 const events=[],files=[],r={tickets:[],events}
 const emit=(type,text,data)=>{const e={id:events.length+1,type,text,...data};events.push(e);return e}
 let error
 try{await workflow({prior:mode==='followup'?{src:'<html>previous content</html>',feedback:'Previous defect'}:null,actors,r,p:{brief:'fixture',criteria:'protocol',name:'Dry run'},session,emit,write:(name,src)=>files.push(name),signal:new AbortController().signal,auth:()=>''})}
 catch(e){error=e}
 finally{service.closeAllConnections();service.close()}
 return {files,events,r,error,retries,messages,peak,session}
}
for(const mode of ['clean','repair','scope','short','truncated','duplicate','blocked','transfer','missing','invalid','followup'])test('Isolated model contract · '+mode,async()=>{
 const c=await contract(mode)
 const decisions=c.events.filter(e=>e.type==='Decision')
 if(mode==='missing'||mode==='invalid'){
  assert.match(c.error.message,mode==='missing'?/Missing model/:/Invalid ballot/)
  assert.equal(c.events.filter(e=>e.type==='Ballot').length,0)
  assert.equal(c.files.length,0);assert(mode==='invalid'?c.retries>=1&&c.retries<=21:c.retries===0);assert(!decisions.length);return
 }
 assert(!c.messages.some(m=>m.includes('TRUNCATED_SENTINEL')))
 if(mode==='truncated'){
  assert.equal(c.error.code,'REVIEW_BLOCKED')
  assert.equal(c.r.tickets.length,0)
  assert.equal(decisions.length,0)
  return
 }
 if(mode==='short')assert.equal(c.events.filter(e=>e.type==='Draft retry').length,1)
 assert(c.peak>1)
 const ballots=c.messages.filter(m=>m.startsWith('Evaluate')||m.startsWith('Begin'))
 assert(!ballots.some(m=>m.includes('quicksort')))
 assert(!c.messages.some(m=>m.includes('A09 recommends')))
 for(const d of decisions){
  assert.equal(d.comments.length,d.ballots.filter(b=>!b.yes).length)
  assert(d.comments.every(m=>m.to===d.maker&&m.text.includes('quicksort')))
 }
 if(mode==='scope'||mode==='repair'){
  const edits=c.messages.filter(m=>m.includes('quicksort'))
  assert.equal(edits.length,1)
  assert.equal(edits[0].split('quicksort').length,2)
  assert(edits[0].startsWith(mode==='scope'?'As Planner':'Return only'))
 }
 assert.equal(c.session.planner,mode==='clean'?11:3)
 assert.equal(c.events.filter(e=>e.type==='Objective').length,1)
 assert(!c.events.some(e=>e.type==='Ballot'&&!e.actor))
 const deliveries=c.events.filter(e=>e.type==='Feedback delivered')
 assert.equal(deliveries.length,decisions.filter(d=>d.comments.length).length)
 for(const e of deliveries){
  const d=decisions.find(d=>d.decision===e.sourceDecision)
  assert.equal(e.to,d.maker)
  assert(e.id>d.id)
  assert.equal(e.text.split('quicksort').length,2)
 }
 if(mode==='duplicate'){
  assert.equal(c.error.code,'REVIEW_BLOCKED')
  assert.equal(decisions.length,1)
  assert.equal(c.events.filter(x=>x.type==='Unchanged draft').length,3)
  assert.equal(c.r.tickets.length,0)
  return
 }
 if(mode==='blocked'){
  assert.equal(c.error.code,'REVIEW_BLOCKED')
  assert.equal(decisions.length,4)
  assert.equal(c.r.tickets.length,0)
  return
 }
 assert.ifError(c.error)
 assert.equal(c.r.tickets[0].creator,mode==='transfer'?2:c.session.planner)
 assert(c.events.findIndex(e=>e.type==='Assigned')>c.events.findIndex(e=>e.type==='Decision'&&e.yes))
 for(const q of c.events.filter(e=>e.type==='Voting')){
  const seq=c.events.filter(e=>e.decision===q.id)
  assert(seq.slice(0,21).every(e=>e.type==='Considering'))
 }

 assert.equal(decisions.length,mode==='repair'?6:mode==='scope'?5:mode==='transfer'?7:mode==='followup'?2:4)
 if(mode==='clean'){
  const types=c.events.map(e=>e.type)
  assert(types.lastIndexOf('Preparing')<Math.min(types.indexOf('Design'),types.indexOf('Acceptance scenarios')))
  let voting=false
  for(const e of c.events){
   if(e.type==='Voting'){assert(!voting);voting=true}
   if(e.type==='Decision')voting=false
   if(voting)assert(['Voting','Considering','Ballot'].includes(e.type))
  }
 }
 assert.equal(c.files.length,mode==='repair'?2:1)
 assert.equal(c.r.tickets[0].status,'Approved')
 for(const d of decisions){assert.equal(new Set(d.ballots.map(b=>b.actor)).size,21);assert(d.question.endsWith('?'));assert.equal(d.yes,d.ballots.filter(b=>b.yes).length>10)}
 if(mode==='followup')assert(c.messages.find(x=>x.startsWith('Return only')&&x.includes('previous content')&&x.includes('Previous defect')))
 if(mode==='repair')assert(c.messages.find(x=>x.startsWith('Return only')&&x.includes('Handoff rejected')))
})




test('A bare rejection needs a reason and minority comments reach the author after closure',async()=>{
 const {events,error,retries,messages}=await contract('comments')
 assert.ifError(error)
 assert.equal(retries,1)
 const decision=events.find(e=>e.type==='Decision')
 assert(decision.yes)
 assert.equal(decision.comments.length,2)
 assert.deepEqual(decision.comments.map(m=>m.from),[1,2])
 const delivery=events.find(e=>e.type==='Feedback delivered')
 assert.equal(delivery.to,3)
 assert(delivery.id>decision.id)
 assert.match(delivery.text,/empty list/)
 assert.match(delivery.text,/required order/)
 assert(messages.every(m=>!m.includes('empty list')))
})

test('Local slots bound dispatch, with independent reasoned ballots for every voter',async()=>{
 const c=await contract('structured')
 assert.ifError(c.error)
 assert.equal(c.peak,4)
 assert(c.session.inference.some(x=>x.queueMs>=20))
 const rounds=c.events.filter(e=>e.type==='Decision')
 assert.equal(rounds.length,4)
 assert.equal(c.retries,4)
 for(const d of rounds){
  assert.equal(d.ballots.length,21)
  assert.equal(d.comments.length,1)
  assert.equal(d.comments[0].text,'Add a boundary test.')
 }
})

test('A stalled response body cancels the round without dispatching the remaining queue',async t=>{
 const normal=setInterval
 t.mock.method(globalThis,'setInterval',(fn,ms)=>normal(()=>{for(let i=0;i<301;i++)fn()},ms===1000?250:ms))
 let now=0
 t.mock.method(performance,'now',()=>now+=1000)
 const c=await contract('timeout')
 assert.match(c.error.message,/timed out after 300s/)
 assert.equal(c.messages.filter(m=>m.startsWith('Evaluate')).length,4)
 assert.equal(c.events.filter(e=>e.type==='Considering').length,21)
 assert(!c.events.some(e=>['Decision','Ballot'].includes(e.type)))
})

test('A suspended host does not consume a model deadline on resume',t=>{
 const code=fs.readFileSync(require.resolve('./Agora-Local.cjs'),'utf8')
 const start=code.indexOf('function activeDeadline')
 const create=Function(code.slice(start,code.indexOf('function exchange',start))+';return activeDeadline')()
 let now=0,tick
 t.mock.method(performance,'now',()=>now)
 t.mock.method(globalThis,'setInterval',fn=>{tick=fn;return {unref(){}}})
 const limit=create(5000)
 now+=1400000;tick()
 assert(!limit.signal.aborted)
 for(let i=0;i<3;i++){now+=1000;tick()}
 assert(limit.signal.aborted)
 limit.close()
})
