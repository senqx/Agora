const test=require('node:test'),assert=require('node:assert/strict')
const {assess,validate}=require('./Agora-Smoke.cjs')
const cases=Array.from({length:8},(_,i)=>({text:'decision '+i,yes:i<4}))
test('reject unbalanced, duplicated and unlabeled smoke cases',()=>{
 for(const x of [cases.slice(0,4),cases.concat(cases),[{},...cases.slice(1)]])assert.throws(()=>validate(x))
})
test('odd majority, separate sensitivity floors, and missing votes',()=>{
 const agents=Array.from({length:21},()=>({answers:cases.map(c=>c.yes)}))
 assert.throws(()=>assess(cases,agents.slice(1)))
 agents[0].answers[0]=agents[0].answers[1]=false
 const first=assess(cases,agents)
 assert.equal(first.team.percent,100)
 assert.equal(first.results[0].percent,75)
 assert.equal(first.review,true)
 agents[0].answers[1]=true
 agents[0].answers[4]=true
 assert.equal(assess(cases,agents).review,false)
 agents[20].answers[3]=null
 assert.equal(assess(cases,agents).outcomes[3],null)
 assert.equal(assess(cases,agents).review,true)
})

test('a private NO needs a specific objection and keeps the same decision on retry',async t=>{
 const registry=require('./agora.cjs')
 t.mock.method(registry,'load',()=>({bindings:[{team:'*',target:'*',provider:'agora_fixture',model:'fixture'}],providers:[{name:'agora_fixture',url:'http://127.0.0.1:4567/v1'}]}))
 const {create}=require('./Agora-Smoke.cjs')
 const inspect=()=>({team:{purpose:'Review arithmetic'},agents:[1,2,3].map(id=>({id,role:'Tester',brief:'Check inputs'})),ready:true})
 const calls=new Map(), prompts=[]
 const complete=async(agent,messages,limit,format)=>{
  const context=JSON.parse(messages[1].content)
  prompts.push([agent.id,context])
  const i=Number(context.proposal.split(' ')[1])
  const result=content=>({finish_reason:'stop',message:{content}})
  if(!format)return result(i<4?'YES':'NO')
  const key=agent.id+'-'+i
  calls.set(key,(calls.get(key)||0)+1)
  if(agent.id===2&&(i===4||calls.get(key)===1))return result('{"requirement":"None","failure":"Incorrect"}')
  return result('{"requirement":"Total must be 6","failure":"Adds 2 and 4 but returns 5"}')
 }
 let report
 const service=create({inspect,complete,atomic:(_,r)=>{report=r}})
 await service.command(1,{op:'run',cases,stamp:service.view(1).stamp})
 while(service.active.has(1))await new Promise(done=>setImmediate(done))
 assert.equal(report.status,'complete')
 assert.equal(report.agoraAccuracy,87.5)
 assert.equal(report.outcomes[4],null)
 assert.equal(report.results[1].answers[4],null)
 assert.equal(report.results[1].initial[4],false)
 assert.equal(report.results[1].reasons[5].attempt,2)
 assert.equal(report.results[1].reasons[0],null)
 assert.equal(calls.get('2-4'),2)
 assert.equal(report.review,true)
 assert.equal(prompts.length,40)
 for(const [id,context] of prompts){
  assert.ok(id>0)
  assert.deepEqual(Object.keys(context),['goal','role','responsibility','proposal'])
 }
})
test('reject truncated, duplicated and placeholder explanations',()=>{
 const {parseReason}=require('./Agora-Smoke.cjs')
 for(const [failure,finish_reason] of [['none','stop'],['Bad reset','length'],['Reset clears count','stop'],['incorrect','stop']]){
  assert.equal(parseReason({finish_reason,message:{content:JSON.stringify({requirement:'Reset clears count',failure})}}),undefined)
 }
})
