'use strict'
// Waiting is distinct from idle and a vote temporarily replaces dependency states.
function transition(r,e){
 const states=r.states??={}
 const set=(id,status,reason='',waitingFor=[])=>{if(id)states[id]={status,reason,waitingFor}}
 const all=(...args)=>r.actors.forEach(a=>set(a.id,...args))
 const wait=(ids,reason)=>all('Waiting for input',reason,ids)
 switch(e.type){
  case 'Connecting':wait([0],'Project brief and model readiness');break
  case 'Objective':wait([0],'Planner assignment');break
  case 'Delegated':
   if(e.stage==='Proposal')wait([e.to],'Task draft')
   set(e.to,'Working',e.stage);break
  case 'Assigned':wait([0],'Design and test assignments');break
  case 'Dependencies':wait(e.agents,e.text);break
  case 'Preparing':case 'Planning':case 'Investigating':case 'Working':case 'Repair':
   if(['Working','Repair'].includes(e.type))wait([e.actor],'Implementation')
   set(e.actor,'Working',e.stage||e.text);break
  case 'Submitted':wait([e.to],'Source review');set(e.to,'Working','Review');break
  case 'Proposal':case 'Design':case 'Acceptance scenarios':case 'Review':case 'Diagnosis':
   for(const state of Object.values(states)){
    state.waitingFor=state.waitingFor.filter(id=>id!==e.actor)
    if(state.status==='Waiting for input'&&!state.waitingFor.length)state.reason='Next decision'
   }
   set(e.actor,'Waiting for input','Next decision',[0]);break
  case 'Waiting for input':set(e.actor,e.type,e.text,['user']);break
  case 'Input received':set(e.actor,'Working','Resuming with answer');break
  case 'Voting':all('Voting',e.question);break
  case 'Ballot':set(e.actor,'Waiting for input','Decision pending',[0]);break
  case 'Decision':wait([0],e.yes?'Accepted':'Rejected');break
  case 'Ready for inspection':case 'Stopped':case 'Blocked':case 'Interrupted':all('Idle');break
 }
}
function inputQueue(signal,emit,r){
 const pending=new Map()
 r.questions=[]
 function ask(actor,text){
  signal.throwIfAborted()
  const question={actor,text,id:r.events.length+1}
  r.questions.push(question)
  emit('Waiting for input',text,{actor,request:question.id})
  return new Promise((resolve,reject)=>{
   const abort=()=>{pending.delete(question.id);r.questions=r.questions.filter(x=>x.id!==question.id);reject(signal.reason)}
   signal.addEventListener('abort',abort,{once:true})
   pending.set(question.id,answer=>{
    signal.removeEventListener('abort',abort)
    pending.delete(question.id)
    r.questions=r.questions.filter(x=>x.id!==question.id)
    emit('Input received',answer,{actor,request:question.id})
    resolve(answer)
   })
  })
 }
 function answer(id,text){
  if(!pending.has(id)||typeof text!=='string'||!text.trim()||text.length>1800)throw Error('Select a pending question and enter 1–1800 characters.')
  pending.get(id)(text.trim())
  return {ok:true}
 }
 return {ask,answer}
}
module.exports={transition,inputQueue}
