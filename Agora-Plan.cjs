'use strict'
function instruction(actors,author,designer,qa,repair){
 return 'As Planner, make a plan to complete the project. Return only JSON {"plan":"deliverable and concrete acceptance checks","tasks":[{"owner":1,"title":"Short title","work":"Exact component or analysis to deliver","after":[]}]} . Use actual numeric agent ids from this roster: '+actors.map(a=>a.id+' '+a.role+' '+a.brief.slice(0,90)).join('; ')+
 '. Split independent work among suitable agents. Include at least one real component. Use at most '+actors.length+' tasks. Each after list contains prerequisite task numbers starting at 1, earlier tasks only. Use [] for independent work. Preserve examples from the brief. The team also reviews '+(repair?'the correction':'interface design by A'+designer.id+' and executable browser tests by A'+qa.id)+' and final integration by A'+author.id+' automatically. Avoid duplicating those jobs.'
}
function parse(source,actors){
 const data=JSON.parse(source.trim().replace(/^`{3}(?:json)?\s*/i,'').replace(/\s*`{3}$/,''))
 const valid=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n
 if(!valid(data?.plan,2200)||!Array.isArray(data.tasks)||!data.tasks.length||data.tasks.length>actors.length)throw Error('Supply a plan and one to '+actors.length+' component tasks.')
 for(const [i,t] of data.tasks.entries()){
  if(!t||!actors.some(a=>a.id===t.owner)||!valid(t.title,120)||!valid(t.work,800))throw Error('Task '+(i+1)+' needs a valid numeric owner id, title and work.')
  if(!Array.isArray(t.after)||t.after.some(n=>!Number.isInteger(n)||n<1||n>i)||new Set(t.after).size!==t.after.length)throw Error('Task '+(i+1)+' may only depend on earlier task numbers.')
 }
 return data
}
module.exports={parse,instruction}
