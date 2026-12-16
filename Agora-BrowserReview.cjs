'use strict'
const checks=require('./Agora-Checks.cjs')
const str=maxLength=>({type:'string',minLength:1,maxLength})
const record=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const schema=(name,shape)=>({type:'json_schema',json_schema:{name,strict:true,schema:record(shape)}})
const review=schema('review',{vote:{type:'string',enum:['YES','NO']},reason:str(140),excerpt:{type:'string',maxLength:80}})
const plan=actors=>schema('plan',{plan:str(360),tasks:{type:'array',minItems:1,maxItems:Math.min(2,actors.length),items:record({owner:{type:'integer',enum:actors.map(a=>a.id)},title:str(55),work:str(210),after:{type:'array',maxItems:0,items:{type:'integer'}}})}})
const scenario=schema('scenario',{name:str(48),clicks:{type:'array',maxItems:24,items:str(40)},assertion:{type:'string',enum:['text','count']},selector:str(50),expected:str(80)})
function compile(text){
 const item=JSON.parse(text)
 if(!Array.isArray(item.clicks)||!item.clicks.every(x=>typeof x==='string'))throw Error('Expected a list of selectors')
 if(!['count','text'].includes(item.assertion)||typeof item.expected!=='string'||item.assertion==='count'&&!/^\d+$/.test(item.expected))throw Error('Invalid assertion')
 if([...item.clicks,item.selector].some(x=>/^#selector(?:-?\d+)?$/i.test(x))||item.expected==='exact text'||item.name==='case title')throw Error('Replace example placeholders')
 if([...item.clicks,item.selector].some(x=>/\.(?:md|json|html)(?::\d+)?$/i.test(x)))throw Error('A workspace file is not a CSS selector')
 const last=[item.assertion,item.selector,item.assertion==='count'?Number(item.expected):item.expected]
 return checks.parse(JSON.stringify([{name:item.name,steps:[...item.clicks.map(s=>['click',s]),last]}]))[0]
}
async function authorTests(testers,ask,notes,emit){
 const settled=await Promise.allSettled(testers.slice(0,8).map(async(a,i)=>{
  const focus=['initial board size','score after a valid action','success condition after a winning sequence','invalid interaction or selection','restart after a change','an edge case','a second normal action','theme change'][i]
  emit('Preparing','Writing an executable check for '+focus,{actor:a.id,stage:focus})
  const instruction='Write one executable browser test for '+focus+'. Each case starts fresh. Use only selectors from the contract. Return JSON with fields name, clicks, assertion, selector and expected. Use real element IDs and literal expected values. clicks is an ordered array of CSS selectors to click, empty for load. Assertion text checks exact trimmed text, count checks how many elements match. Write expected as a string. Calculate the expected result yourself. Use no code or prose.'
  let err=''
  for(let n=0;n<2;n++){
   const text=await ask(a,instruction+'\n'+notes+err,620,false,undefined,false,0,{format:scenario,independentTest:true})
   try{
    const c=compile(text)
    emit('Test drafted',JSON.stringify(c),{actor:a.id})
    return c
   }catch{err='\nThe previous test was invalid. Return one concise JSON case using the specified fields.'}
  }
  throw Error('No usable executable test from A'+a.id)
 }))
 const failed=settled.find(x=>x.status==='rejected')
 if(failed)throw failed.reason
 return JSON.stringify(checks.parse(JSON.stringify(settled.map(x=>x.value))))
}
async function recheck(actors,source,html,signal,run,emit){
 const suite=checks.parse(source),results=new Map()
 // One isolated frame per reviewer, execute in browser batches of up to eight.
 for(let start=0;start<actors.length;start+=8){
  signal.throwIfAborted()
  const group=actors.slice(start,start+8)
  const tests=group.map((a,k)=>suite[(start+k)%suite.length])
  const observed=await run(JSON.stringify(tests),html,signal)
  if(observed.length!==group.length)throw Error('Missing independent checks')
  group.forEach((a,k)=>{
   const r=observed[k]
   results.set(a.id,r)
   emit('Verification',r.name+' · '+(r.passed?'passed':r.error||'failed'),{actor:a.id})
  })
 }
 return results
}
module.exports={review,plan,scenario,compile,authorTests,recheck}
