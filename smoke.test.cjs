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
