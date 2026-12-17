const roles=['Software engineer','Tester','Bug hunter','Security specialist','Designer','Manager'];
const colors=['#428cf5','#a478ff','#ed8645','#16b49a','#e36093','#c6a139'];
const tasks=['Implementation','Quality review','Debugging','Security','Design'];
const profiles=[[86,76,77,68,71],[74,90,78,68,74],[78,83,91,75,67],[70,74,76,94,62],[76,69,63,61,92],[74,78,72,72,80]];
function make(n=21){
 let roleset=[0,0,0,0,0,0,0,1,1,1,1,1,2,2,2,2,3,3,4,4,5];
 return {roles:roles.slice(),colors:colors.slice(),tasks:tasks.slice(),names:['Alpha','Beta','Gamma','Delta'],next:n+1,task:0,global:0,target:95,route:0,detect:80,fp:.5,kinds:[1,0,0,1,1,1],seed:42,rule:0,groups:[10,10,10,10],agents:Array.from({length:n},(_,i)=>{
 let role=roleset[i%21];return {id:i+1,role,g:i%4,p:profiles[role].slice(),bad:false}
 })}
}
function prep(s){
 return s.agents.map(a=>{
 let p=a.p[s.task]/100,q=Math.max(.5,Math.min(.99,p));
 return {...a,skill:p,actual:a.bad?0:p,w:Math.log(q/(1-q))}
 })
}
function buckets(s,agents){return s.groups.map((r,g)=>agents.filter(a=>a.g===g))}
function convolve(a,b){
 let v=Array(a.length+b.length-1).fill(0);
 a.forEach((x,i)=>b.forEach((y,j)=>v[i+j]+=x*y));return v
}
function independent(a){return a.reduce((v,x)=>convolve(v,[1-x.actual,x.actual]),[1])}
// One common uniform draw, different thresholds. Sorted gaps give the exact count distribution.
function together(a){
 let ps=[0,...a.map(x=>x.actual).sort((a,b)=>a-b),1];
 return ps.slice(1).map((x,i)=>x-ps[i]).reverse()
}
function blend(a,b,r){return a.map((x,i)=>x*(1-r)+b[i]*r)}
function exact(s){
 let a=prep(s),v=[1];
 buckets(s,a).forEach((b,g)=>v=convolve(v,blend(sharedWithin(s,b,independent,together,convolve),together(b),s.groups[g]/100)));
 let hist=blend(v,together(a),s.global/100);
 const win=x=>Math.min(1,x.slice((a.length+1)/2).reduce((u,y)=>u+y,0));
 return {hist,acc:win(hist),iid:win(independent(a))}
}
function random(seed){
 return ()=>{seed=(seed+0x6D2B79F5)|0;let x=Math.imul(seed^seed>>>15,1|seed);x^=x+Math.imul(x^x>>>7,61|x);return ((x^x>>>14)>>>0)/4294967296}
}
function sampler(s,seed){
 let rng=random(seed),a=prep(s),u=s.groups.map(()=>0),ballots=a.map(()=>false);
 return ()=>{
   let shared=rng()<s.global/100,common=rng();
   for(let i=0;i<u.length;i++){let joint=rng()<s.groups[i]/100,draw=rng();u[i]=shared?common:joint?draw:-1}
   let score=0,count=0;
   let methodDraws=new Map();
   if(s.methodRisk)for(let x of a){
    let key=x.g*100+x.method;
    if(!methodDraws.has(key))methodDraws.set(key,rng()<s.methodRisk/100?rng():-1)
   }
   for(let i=0;i<a.length;i++){
    let x=a[i],v=rng(),sub=methodDraws.get(x.g*100+x.method),ok=(u[x.g]>=0?u[x.g]:sub>=0?sub:v)<x.actual;
    ballots[i]=ok;count+=+ok;score+=ok?x.w:-x.w
   }
   let equal=count>a.length/2,tie=Math.abs(score)<1e-10;
   return {equal,weighted:tie?equal:score>0,tie,count,ballots,shared,groups:u.map(v=>v>=0)}
 }
}
function batch(s,n=20000){
 let sample=sampler(s,s.seed),gain=0,loss=0,ties=0,e=0;
 for(let i=0;i<n;i++){
  let v=sample();gain+=+(v.weighted&&!v.equal);loss+=+(!v.weighted&&v.equal);ties+=+v.tie;e+=+v.equal
 }
 let delta=(gain-loss)/n;
 return {gain,loss,ties,e:e/n,w:(e+gain-loss)/n,delta,n,se:Math.sqrt(Math.max(0,(gain+loss)/n-delta*delta)/n)}
}

const minimum=.95;
function migrate(t){
 t.target=95;t.route??=0;t.fp??=.5;t.detect??=80;
 t.kinds??=t.roles.map((_,i)=>[1,2].includes(i)?0:1);
 return t
}
// A lower bound on weighted wins. Round correct weight down, keep the true threshold.
function weightedFloor(t){
 let a=prep(t);
 if(a.every(x=>x.w===a[0].w))return exact(t).acc;
 let threshold=a.reduce((z,x)=>z+x.w,0)/2+1e-9;
 for(let x of a)x.units=Math.floor(x.w*32);
 function common(b){
  let total=b.reduce((z,x)=>z+x.units,0),p=0,v=new Float64Array(total+1);
  for(let x of [...b].sort((l,r)=>l.actual-r.actual)){v[total]+=x.actual-p;p=x.actual;total-=x.units}
  v[0]+=1-p;return v
 }
 function mul(a,b){
  let v=new Float64Array(a.length+b.length-1);
  for(let i=0;i<a.length;i++)if(a[i])for(let j=0;j<b.length;j++)if(b[j])v[i+j]+=a[i]*b[j];
  return v
 }
 let v=[1];
 buckets(t,a).forEach((b,i)=>{
  let makeIndependent=part=>{let u=[1];
  for(let x of part){
   if(!x.units)continue;
   let y=new Float64Array(x.units+1);y[0]=1-x.actual;y[x.units]=x.actual;
   u=mul(u,y)
  }
  return u};
  let u=sharedWithin(t,b,makeIndependent,common,mul);
  v=mul(v,blend(u,common(b),t.groups[i]/100))
 });
 return Math.min(1,blend(v,common(a),t.global/100).reduce((z,p,i)=>z+(i/32>threshold?p:0),0))
}
function qualify(t){
 let rows=t.tasks.map((_,task)=>{
  let q={...t,task},x=exact(q),raw=q.rule?weightedFloor(q):x.acc;
  // A unanimous correct vote on a valid proposal never opens a check.
  let valid=raw-(raw-Math.min(raw,x.hist.at(-1)))*q.fp/100;
  let defective=raw+Math.max(0,1-raw-x.hist[0])*q.detect/100;
  return {task,raw,valid,defective,floor:Math.min(valid,defective)}
 });
 let worst=rows.reduce((a,b)=>a.floor<=b.floor?a:b);
 return {rows,worst,pass:worst.floor>=minimum}
}
// Sealed ballots are immutable. Every no vote opens a typed request.
// A single proposal-level test is cached across duplicate reports.
function settle(t,events){
 let votes=new Map(),failed=false;
 for(let e of events){
  if(e.kind==='vote'){
   if(votes.has(e.id)&&votes.get(e.id)!==e.yes)throw Error('Conflicting ballot');
   votes.set(e.id,e.yes)
  }else if(e.kind==='check'&&e.fail)failed=true
 }
 let count=0,score=0;
 for(let x of prep(t)){
  if(!votes.has(x.id))throw Error('Missing ballot');
  let yes=votes.get(x.id);count+=+yes;score+=yes?x.w:-x.w
 }
 let initial=t.rule&&Math.abs(score)>=1e-10?score>0:count>t.agents.length/2;
 return {initial,approved:initial&&!failed}
}
function newMesh(full=false){return {groups:[],links:[],direct:[],full,next:1,version:0}}
function memberGroup(net,id){return net.groups.find(g=>g.members.includes(id))}
function pairHas(edges,a,b){return edges.some(([i,j])=>i===a&&j===b||i===b&&j===a)}
function routeFor(net,a,b){
 if(a==null||b==null)return [a,b]
 return require('./Agora-Activity.cjs').route(net,a,b)
}
function trimMesh(net,agents,removed){
 const ids=new Set(agents.map(a=>a.id))
 const map=id=>!removed?id:id===removed?null:id>removed?id-1:id
 for(const g of net.groups){
  g.members=g.members.map(map).filter(i=>ids.has(i))
  g.lead=map(g.lead)
  if(!g.members.includes(g.lead))g.lead=g.members[0]||null
 }
 net.direct=net.direct.map(p=>p.map(map)).filter(p=>p.every(i=>ids.has(i)))
 return net
}
function changeMesh(base,agents,c){
 const net=structuredClone(base)
 const check=(v,msg)=>{if(!v)throw Error(msg)}
 const agent=id=>agents.some(x=>x.id===id)
 const group=id=>net.groups.find(x=>x.id===id)
 const g=group(c.group)
 if(c.op==='roster'){
  check(Array.isArray(c.ids)&&c.ids.length<=agents.length&&c.ids.every(agent)&&new Set(c.ids).size===c.ids.length,'Select valid, distinct agents.')
  check(g||c.group===0,'Unknown group.')
  let result=g?net:changeMesh(net,agents,{op:'create',name:c.name})
  const target=g||result.groups.at(-1)
  for(const id of target.members)if(!c.ids.includes(id))result=changeMesh(result,agents,{op:'move',agent:id,group:0})
  for(const id of c.ids)if(!target.members.includes(id))result=changeMesh(result,agents,{op:'move',agent:id,group:target.id})
  result.version=base.version+1
  return result
 }
 if(c.op==='create'||c.op==='rename'){
  const name=typeof c.name==='string'?c.name.trim():''
  check(name&&name.length<=40&&!['orchestrator','unassigned'].includes(name.normalize('NFKC').toLowerCase()),'Choose a group name other than Orchestrator or Unassigned.')
  check(!net.groups.some(x=>x.name.toLowerCase()===name.toLowerCase()&&(c.op==='create'||x!==g)),'That name is already in use.')
  if(c.op==='create'){
   check(net.groups.length<101,'Maximum of 101 groups.')
   net.groups.push({id:net.next++,name,members:[],lead:null})
  }else{check(g,'Unknown group.');g.name=name}
 }else if(c.op==='remove'){
  check(g,'Unknown group.')
  net.groups=net.groups.filter(x=>x!==g);net.links=net.links.filter(p=>!p.includes(g.id))
 }else if(c.op==='move'){
  check(agent(c.agent)&&(c.group===0||g),'Choose an agent and a valid group.')
  const old=memberGroup(net,c.agent)
  if(old!==g){
   if(old){old.members=old.members.filter(x=>x!==c.agent);if(old.lead===c.agent)old.lead=old.members[0]||null}
   if(g){g.members.push(c.agent);g.lead??=c.agent}
  }
 }else if(c.op==='lead'){
  check(g&&g.members.includes(c.agent),'Choose a lead from this group.');g.lead=c.agent
 }else if(['links','direct'].includes(c.op)){
  const valid=c.op==='links'?group:agent
  check(valid(c.a)&&valid(c.b)&&c.a!==c.b&&typeof c.enabled==='boolean','Select two different endpoints.')
  const edges=net[c.op],has=pairHas(edges,c.a,c.b)
  if(c.enabled){check(!has,'Already connected.');edges.push([c.a,c.b])}
  else net[c.op]=edges.filter(p=>!p.includes(c.a)||!p.includes(c.b))
 }else if(c.op==='full'&&typeof c.enabled==='boolean')net.full=c.enabled
 else throw Error('Unknown connection change.')
 net.version++
 return net
}

function exchange(row,x){
 let t=row.s,agents=t.agents,events=[],requests=[],rng=random(row.seed^0x8743128);
 let fail=rng()<(row.truth?t.fp:t.detect)/100;
 for(let [i,a] of agents.entries()){
  let yes=x.ballots[i]===row.truth;
  events.push({kind:'vote',id:a.id,yes});
  if(yes)continue;
  let next=agents.slice(i+1).concat(agents.slice(0,i));
  let recipient=next.find(b=>b.g!==a.g)||next[0];
  requests.push({id:a.id,to:recipient?.id,...(row.mesh?{via:routeFor(row.mesh,a.id,recipient?.id)}:{}),bug:t.kinds[a.role]===0})
 }
 // The coordinator batches forwarded requests. Direct peers receive them immediately.
 let inboxes=new Map(),queue=[];
 function deliver(r){
  if(!inboxes.has(r.to))inboxes.set(r.to,new Map());
  inboxes.get(r.to).set(r.id,r)
 }
 for(let r of requests){
  if(r.via){
   // Each hop relays the original request. Only the destination checks it.
   let path=r.via
   for(let k=1;k<path.length;k++){
    let from=path[k-1],to=path[k]
    if(from&&to&&routeFor(row.mesh,from,to).length!==2)throw Error('Invalid relay')
    if(k===path.length-1)deliver(r)
   }
  }else if(t.route)queue.push(r);else deliver(r)
 }
 queue.reverse().forEach(deliver);
 for(let [recipient,mail] of inboxes){
  for(let report of mail.values()){
   events.push({kind:'check',id:recipient,replyTo:report.id,fail})
  }
 }
 let decision=settle(t,events),copies=t.route?1:agents.length;
 // Simulate a sealed round, complete delivery and different inbox order at each replica.
 for(let i=0;i<copies;i++){
  let inbox=events.slice(i).concat(events.slice(0,i)).reverse();
  inbox.push(inbox[0]);
  let d=settle(t,inbox);
  if(d.approved!==decision.approved||d.initial!==decision.initial)throw Error('Replay divergence')
 }
 return {...decision,requests,fail:requests.length?fail:null,copies,win:decision.approved===row.truth}
}

const methods=[
 ['Requirements','Translate each requirement into a check. Identify missing or ambiguous behavior.'],
 ['Counterexample','Find the smallest example that contradicts the proposal. Try boundary values and unexpected orderings.'],
 ['Independent solution','Solve from the specification before comparing against the proposal. Identify meaningful differences.'],
 ['Regression','Trace what existing behavior might change. Specify an example that should stay unchanged.'],
 ['Invariants','Write down properties that must hold. Trace the proposal step by step and look for violations.'],
 ['Evidence audit','Separate observed facts from assumptions. Report which conclusions lack independent evidence.'],
 ['Failure recovery','Test partial completion, interrupted work and retries. Check for inconsistent outcomes.']
];
const effortLevels=['Default','Low','Medium','High'];
function diversify(t){
 t.methodRisk??=0;
 t.agents.forEach((a,i)=>{a.method??=i%methods.length;a.effort??=0;a.model??='Model '+t.names[a.g]});
 return t
}
function checkSwarm(t){
 requireThat(Number.isFinite(t.methodRisk)&&t.methodRisk>=0&&t.methodRisk<=100);
 const byModel=new Map(),families=new Set();
 for(const label of t.names){
  let key=label.trim().toLowerCase();requireThat(key&&!families.has(key),'Use distinct family labels.');families.add(key)
 }
 for(let a of t.agents){
  requireThat(Number.isInteger(a.method)&&methods[a.method]&&Number.isInteger(a.effort)&&effortLevels[a.effort]&&typeof a.model==='string'&&a.model.trim().length&&a.model.length<=64,'Check each model, effort and method.');
  let key=a.model.trim().toLowerCase();
  requireThat(!byModel.has(key)||byModel.get(key)===a.g,'The same model must stay in one family, even at different effort levels.');
  byModel.set(key,a.g)
 }
}
function sharedWithin(t,b,independent,common,merge){
 if(!t.methodRisk)return independent(b);
 let result=[1];
 for(let i of new Set(b.map(x=>x.method))){
  let part=b.filter(x=>x.method===i);
  result=merge(result,blend(independent(part),common(part),t.methodRisk/100))
 }
 return result
}
function diagnostics(t,d,gate){
 const active=new Set(t.agents.map(a=>a.g)),n=t.agents.length;
 let indices=buckets(t,t.agents).map(b=>b.length).filter(Boolean);
 const metric=q=>{
  let x=exact(q),k=q.task,A=x.acc,valid=A-(A-x.hist.at(-1))*q.fp/100,defective=A+(1-A-x.hist[0])*q.detect/100;
  let result=path(q,{valid,defective,task:k},d.role,d.limit,0).at(-1);
  return {accuracy:A,success:result.good,escape:result.bad}
 };
 let stress=[0,5,10,20,50,100].map(rate=>{
  let one=structuredClone(t);one.groups.fill(rate);one.agents.forEach(x=>x.g=0);
  let mix=structuredClone(t);mix.groups.fill(rate);
  return {rate,one:metric(one),mix:metric(mix)}
 });
 let q=exact(t),mean=q.hist.reduce((z,p,k)=>z+p*k,0),variance=q.hist.reduce((z,p,k)=>z+p*(k-mean)**2,0),base=prep(t).reduce((z,a)=>z+a.actual*(1-a.actual),0);
 return {families:active.size,methods:new Set(t.agents.map(a=>a.method)).size,models:new Set(t.agents.map(a=>a.model.toLowerCase().trim())).size,largest:Math.max(...indices),equivalent:base>0?n*base/variance:null,stress}
}

let profileId=1;
function initialize(t,historical=false){
 for(let a of t.agents){
  if(historical)a.brief??='No assignment recorded in this legacy review.';
  a.brief??=a.id===1&&a.role===0?'Review C++ performance and resource use. Check complexity, ownership and allocation costs. Ask for benchmarks before recommending optimizations.':a.id===2&&a.role===0?'Implement the assigned component. Preserve public behavior and document assumptions and trade-offs.':a.role===1?'Reproduce reported failures, design independent edge cases and report steps, expected results and observed results.':'Work as '+t.roles[a.role]+'. Review the assigned task independently and support each objection with evidence.';
  a.repair??=t.tasks.map(()=>null)
 }
 return t
}
const maxRepairs=10;
function skill(a,k){return a.bad?0:(a.repair?.[k]??a.p[k])/100}
function rotation(t,k,role){
 return t.agents.filter(a=>a.role===role).sort((a,b)=>(b.repair?.[k]??b.p[k])-(a.repair?.[k]??a.p[k])||a.id-b.id)
}
// Probability mass is carried forward only on rejection. The same calculation is
// monotone in true acceptance and antitone in false acceptance for valid delivery.
function path(t,r,role,limit,initial=0,offset=0){
 const team=rotation(t,r.task,role),out=[];
 let good=0,bad=0,left=1,expected=0;
 for(let i=0;i<=limit;i++){
  const owner=i?team[(offset+i-1)%team.length]:null;
  let p=i?(owner?skill(owner,r.task):null):initial;
  if(p!==null){
   if(i)expected+=left;
   const g=left*p*r.valid,b=left*(1-p)*(1-r.defective);
   good+=g;bad+=b;left=Math.max(0,left-g-b)
  }
  out.push({i,owner:owner?.id,p,good,bad,left,expected,precision:good+bad>0?good/(good+bad):null})
 }
 return out
}
function fullGate(t,h,base=qualify(t)){
 let rows=base.rows.map(r=>{
  let validStart=path(t,r,h.role,h.limit,1).at(-1),badStart=path(t,r,h.role,h.limit,0).at(-1);
  return {...r,review:r.floor,validStart,badStart,floor:Math.min(r.floor,validStart.good,badStart.good)}
 });
 let worst=rows.reduce((a,b)=>a.floor<=b.floor?a:b);
 return {rows,worst,pass:worst.floor>=minimum}
}
function valid(t){
 const index=(n,a)=>Number.isInteger(n)&&n>=0&&n<a.length,prob=n=>typeof n==='number'&&n>=0&&n<=100;
 return t.target===95&&[0,1].includes(t.route)&&prob(t.detect)&&prob(t.fp)&&Array.isArray(t.kinds)&&t.kinds.length===t.roles.length&&t.kinds.every(x=>[0,1].includes(x))&&[t.names,t.tasks,t.roles].every(a=>Array.isArray(a)&&a.length>0&&a.length<=101&&a.every(x=>typeof x==='string'&&x.length>0&&x.length<=40))&&t.colors.length===t.roles.length&&t.colors.every(x=>typeof x==='string'&&/^#[a-f0-9]{6}$/i.test(x))&&t.groups.length===t.names.length&&t.groups.every(prob)&&prob(t.global)&&prob(t.target)&&[0,1].includes(t.rule)&&index(t.task,t.tasks)&&Number.isInteger(t.seed)&&t.seed>=0&&t.seed<=4294967295&&Number.isSafeInteger(t.next)&&t.agents.length<=101&&t.agents.length%2===1&&new Set(t.agents.map(a=>a.id)).size===t.agents.length&&t.agents.every(a=>Number.isSafeInteger(a.id)&&a.id>0&&a.id<t.next&&index(a.role,t.roles)&&index(a.g,t.groups)&&typeof a.brief==='string'&&a.brief.length<=4000&&Array.isArray(a.repair)&&a.repair.length===t.tasks.length&&a.repair.every(v=>v===null||prob(v))&&typeof a.bad==='boolean'&&a.p.length===t.tasks.length&&a.p.every(prob))
}

function requireThat(ok,why='Invalid input'){if(!ok)throw Error(why)}
// A refusal carries a message written for the operator. A filesystem error, a
// malformed body or a defect must not send paths or internals to the browser.
function failure(e){
 if(e?.syscall||typeof e?.errno==='number')return e.code==='ENOENT'?[404,'Not found']:[500,'Storage error. Check the Agora terminal.']
 if(e instanceof SyntaxError)return [400,'Malformed JSON']
 if(e instanceof TypeError||e instanceof RangeError)return [400,'Invalid request']
 if(!(e instanceof Error)||e instanceof ReferenceError)return [500,'Internal error. Check the Agora terminal.']
 return [400,e.message]
}
function reject(res,e){
 const [status,error]=failure(e)
 if(status>=500)console.error('Request failed:',e?.stack||e)
 if(res.headersSent||res.writableEnded)return res.destroy()
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
 res.end(JSON.stringify({error}))
}
// Pages use inline scripts and styles. The policy still confines requests, frames,
// forms and plugins to this origin, so injected markup cannot send data elsewhere.
const pagePolicy="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
const pageHeaders=html=>({'Content-Type':(html?'text/html':'application/json')+'; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...(html?{'Content-Security-Policy':pagePolicy}:{})})
// Routes match the path. Only the Team Hub page reads its own query string.
function pathOf(req){
 const at=req.url.indexOf('?')
 return at<0?req.url:req.url.slice(0,at)
}
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
function validatePlan(c){
 const number=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h,integer=(x,l,h)=>number(x,l,h)&&Number.isInteger(x);
 requireThat(integer(c.min,1,101)&&integer(c.max,c.min,101)&&c.min%2&&c.max%2,'Use odd sizes from 1 to 101, minimum first.');
 requireThat(integer(c.rounds,1,10)&&number(c.goal,95,100)&&number(c.defects,0,100),'Check target, defect rate and repair budget.');
 requireThat(Array.isArray(c.options)&&c.options.length>0&&c.options.length<=101,'Enter 1–101 model and effort options.');
 let labels=new Map(),pairs=new Set(),groups=new Map();
 for(let x of c.options){
  requireThat(typeof x.model==='string'&&x.model.trim()&&x.model.length<=64&&typeof x.family==='string'&&x.family.trim()&&x.family.length<=40,'Each option needs a model and family.');
  requireThat(integer(x.effort,0,3)&&integer(x.cap,1,101)&&[x.price,x.fix].every(v=>number(v,0,1e9))&&[x.accuracy,x.repair,x.share].every(v=>number(v,0,100)),'Check availability, rates and costs.');
  let k=x.model.trim().toLowerCase(),f=x.family.trim().toLowerCase(),id=k+'|'+x.effort;
  requireThat(!pairs.has(id),'Duplicate model and effort option.');
  requireThat(!labels.has(k)||labels.get(k)===f,'Keep all efforts of one model in one family.');
  requireThat(!groups.has(f)||groups.get(f)===x.share,'Use one shared-draw rate per family.');
  labels.set(k,f);pairs.add(id);groups.set(f,x.share);
 }
}
function buildTeam(base,c,counts,lead){
 const t={...base,agents:[],roles:['Repair lead','Reviewer','Tester'],colors:['#428cf5','#16b49a','#a478ff'],kinds:[1,1,0],groups:[],names:[],rule:0};
 let families=new Map(),leadId,idx=0;
 counts.forEach((count,i)=>{
  if(!count)return;
  let o=c.options[i],key=o.family.trim().toLowerCase();
  if(!families.has(key)){families.set(key,t.names.length);t.names.push(o.family.trim());t.groups.push(o.share)}
  let g=families.get(key);
  for(let j=0;j<count;j++){
   let owner=lead===i&&!j;
   if(owner)leadId=idx+1;
   t.agents.push({id:idx+1,g,role:owner?0:1+idx%2,model:o.model.trim(),effort:o.effort,method:idx%methods.length,bad:false,p:t.tasks.map(()=>o.accuracy),repair:t.tasks.map(()=>o.repair),brief:owner?'Review independently. If rejected, address the findings and resubmit a corrected proposal.':'Review independently and provide reproducible evidence for each objection.'});
   idx++
  }
 });
 t.next=idx+1;return t
}
function search(base,c,notify=()=>{}){
 validatePlan(c);
 let options=c.options,counts=options.map(()=>0),best=null,closest=null,examined=0,discarded=0,n=0,last=0,goal=c.goal/100;
 const order=counts.map((_,i)=>i).sort((i,j)=>options[i].price-options[j].price||i-j);
 const totalCap=options.reduce((s,x)=>s+x.cap,0);
 function status(){return {best,closest,examined,discarded,n:Math.min(n,c.max)}}
 function visit(){
  examined++;
  if(examined%100===0&&Date.now()-last>400){notify(status());last=Date.now()}
  let price=counts.reduce((sum,v,i)=>sum+v*options[i].price,0);
  // Every task type uses the same input rates. One calculation represents them all.
  let t=buildTeam({...base,tasks:['All'],task:0},c,counts,-1);
  let r=qualify(t).rows[0];
  if(r.floor<goal&&(best||closest&&closest.floor>=r.floor))return;
  for(let i=0;i<counts.length;i++){
   if(!counts[i])continue;
   let option=options[i],g=0,b=0,remaining=1,effort=0;
   const d=c.defects/100,first=d*r.defective+(1-d)*(1-r.valid);
   for(let k=1;k<=c.rounds;k++){
    let p=option.repair/100;
    effort+=remaining;
    let ok=remaining*p*r.valid,err=remaining*(1-p)*(1-r.defective);
    g+=ok;b+=err;remaining=Math.max(0,remaining-ok-err);
    const fromDefect=r.defective*g,fromValid=r.valid+(1-r.valid)*g;
    let floor=Math.min(r.floor,fromDefect,fromValid);
    let expected=effort*first,cost=price+expected*(price+option.fix);
    let better=!best||cost<best.cost||cost===best.cost&&(n<best.n||n===best.n&&floor>best.floor);
    if((!best&&(!closest||floor>closest.floor))||(floor>=goal&&better)){
     let result={counts:counts.slice(),lead:i,n,k,cost,price,expected,worstCost:price+k*(price+option.fix),floor,fromDefect,fromValid,valid:r.valid,defective:r.defective,escape:d*(1-r.defective)+first*b,unresolved:first*remaining};
     if(floor>=goal){best=result;closest=null}
     else closest=result
    }
    // Further retries cannot decrease expected cost. Prefer the first feasible cap.
    if(floor>=goal)break
   }
  }
 }
 function walk(level,left,spent){
  let i=order[level],x=options[i],lower=spent+left*x.price;
  if(best&&lower>best.cost+Number.EPSILON*256*Math.max(lower,1)){discarded++;return}
  if(level===order.length-1){
   if(left<=x.cap){counts[i]=left;visit();counts[i]=0}
   return
  }
  for(let use=Math.min(left,x.cap);use>=0;use--){
   counts[i]=use;
   if(use===left)visit();else walk(level+1,left-use,spent+use*x.price);
   counts[i]=0
  }
 }
 for(n=c.min;n<=Math.min(c.max,totalCap);n+=2){
  walk(0,n,0);
  if(best&&best.cost===0)break
 }
 return status()
}
if(!isMainThread){
 try{let result=search(workerData.base,workerData.config,r=>parentPort.postMessage({...r,status:'running'}));parentPort.postMessage({...result,status:'done'})}
 catch(e){parentPort.postMessage({status:'error',error:e.message})}
}


if(isMainThread){
const fs=require('fs'),http=require('http'),pathLib=require('path');
const template=name=>fs.readFileSync(pathLib.join(__dirname,name),'utf8')
const brand=template('Brand.html')
const page=name=>template(name).replace('<!--AGORA_BRAND-->',()=>brand)
const panel=page('Workspace.html'),home=page('TeamHub.html')
const lab=page('TeamLab.html'),sizing=page('Sizing.html')
// Bind before touching persisted state. A duplicate launch must never "recover"
// another running session, even if a different port was requested.
const instance=require('node:crypto').randomUUID()
function reserveWorkspace(port){
 const filename=pathLib.join(__dirname,'.agora-runtime.lock')
 const owner=JSON.stringify({pid:process.pid,port,instance})
 for(let attempt=0;attempt<2;attempt++){
  try{
   fs.writeFileSync(filename,owner,{flag:'wx',mode:0o600})
   process.once('exit',()=>{
    try{if(fs.readFileSync(filename,'utf8')===owner)fs.unlinkSync(filename)}
    catch(err){if(err.code!=='ENOENT')console.error('Cannot clear service lock:',err.message)}
   })
   // A signal ends the process without an exit event. Exit explicitly so the lock is released.
   for(const [signal,code] of [['SIGINT',130],['SIGTERM',143],['SIGHUP',129]])process.once(signal,()=>process.exit(code))
   return
  }catch(err){if(err.code!=='EEXIST')throw err}
  const current=JSON.parse(fs.readFileSync(filename,'utf8'))
  if(!Number.isSafeInteger(current.pid)||current.pid<=0)throw Error('Invalid .agora-runtime.lock. Check for an active service before removing the lock.')
  try{process.kill(current.pid,0)}
  catch(err){
   if(err.code!=='ESRCH')throw err
   if(!attempt){fs.unlinkSync(filename);continue}
  }
  throw Error('This workspace is already running at http://127.0.0.1:'+current.port+'/')
 }
}
const port=require('./agora.cjs').dashboardPort(),host='127.0.0.1:'+port
const service=http.createServer()
service.on('error',err=>{
 console.error(err.code==='EADDRINUSE'?'Port '+port+' is in use. Check http://'+host+'/ or choose another AGORA_PORT.':err.message)
 process.exitCode=1
})
service.listen(port,'127.0.0.1',()=>{
 try{
  reserveWorkspace(port)
  initializeHub()
  console.log('Agora Team Hub at http://'+host+'/')
 }catch(error){
  console.error('Agora startup failed:',error.message)
  service.close()
  process.exit(1)
 }
})
function initializeHub(){
const domains=[
 ['Software','software','What should the team deliver first? You can also describe a specific feature.',['A working prototype','A tested release','A performance improvement']],
 ['Research','research','Which research deliverable would help you most right now?',['A literature review','A reproducible analysis','A decision memo']],
 ['Writing','writing','What should we write first, and who will read it?',['A draft for review','A publication-ready article','A practical guide']],
 ['Operations','operations','Which recurring process should the team take over first?',['Triage incoming requests','Prepare weekly updates','Check a handoff']],
 ['General','general','What first result would tell you that the team is useful?',['A small pilot','An implementation plan','A finished deliverable']]
];
function domain(text){
 let scores=[/\b(?:software|game|app|website|code|engine|backend|frontend|python|api|application|debug|programming)\b|c\+\+/gi,/\b(?:research|study|data|analysis|findings|evidence|papers|dataset|experiment)\b/gi,/\b(?:write|writing|content|book|blog|marketing|articles?|newsletter|edit|publication)\b/gi,/\b(?:operations|support|requests|schedule|tickets|triage|inbox|reporting|meetings)\b/gi].map(r=>(text.match(r)||[]).length);
 return Math.max(...scores)?scores.indexOf(Math.max(...scores)):4
}
function planFor(t){
 let a=t.answers||{},text=[a.goal||t.purpose,a.first,a.focus].join(' '),i=domains.findIndex(x=>x[0]===a.kind);
 if(i<0)i=domain(text);
 const d=domains[i],proposal=suggestion(d[1]);
 if(i===3){
  let names=['Coordinator','Operator','Quality reviewer','Analyst'],work=['own the handoff and correct workflow gaps','process each request against the agreed steps','check exceptions and missed work','track bottlenecks and trends'];
  names[0]='Process specialist';
  proposal.forEach((r,j)=>Object.assign(r,{name:names[j],work:work[j]}))
 }
 let risk=a.focus||'',emphasis='balanced',why='The largest group produces the work. Separate reviewers check it independently.';
 if(/security|privacy|sensitive|confidential/i.test(risk)){
  emphasis='audit';proposal[2].name='Privacy reviewer';proposal[2].work='check access boundaries and handling of sensitive information';why='I’ve assigned extra reviewers to check privacy and access before delivery.'
 }else if(/quality|accuracy|test|bug|correct|error|evidence|reliable|reliability|mistake|fact|source/i.test(risk)){
  emphasis='quality';why='I’ve shifted two seats from production to independent checks because you emphasized quality.'
 }else if(/fast|speed|deadline|quick|delivery|performance/i.test(risk)){
  emphasis='speed';why='I’ve reserved more seats for producing work while keeping a separate review group.'
 }else if(/design|experience|readability|audience|clarity|usability/i.test(risk)){
  emphasis='audience';why='I’ve given more seats to the group responsible for how people use the result.'
 }
 let lean=/budget|low cost|cheap|smallest|lean|minim|cost|small team/i.test(risk);
 let large=!lean&&/large|complex|enterprise|huge|multiple|scale|parallel|production|release/i.test(text);
 let n=large?21:minSize;
 let counts={balanced:[6,4,3,2],audit:[4,3,6,2],quality:[4,5,4,2],speed:[8,3,2,2],audience:[5,3,2,5]}[emphasis];
 let total=0;proposal.forEach((r,j)=>{r.count=j===3?n-total:Math.round(n*counts[j]/15);total+=r.count});
 if(large)why+=' I suggest 21 voters for the broader scope.';else why+=' I suggest '+n+' voters, the smallest odd roster that passes our current simulation.';
 return {proposal,why,d}
}
function conversation(t){
 let a=t.answers||(t.channel?{goal:t.purpose,model:t.model,contact:t.channel==='chat'?'In-app chat':'Task inbox'}:{}),p=planFor(t);
 const scope={Software:'I’ll start with engineering and independent testing.',Research:'I’ll separate research from checking the evidence.',Writing:'I’ll give drafting and editing to different agents.',Operations:'I’ll separate routine work from exception handling.',General:'I’ll start with a general-purpose team.'};
 let milestone=a.first?.length>90?a.first.slice(0,87)+'…':a.first;
 let prompts=[
  ['goal','What would you like your team to accomplish?',[],1200],
  ['kind','Which kind of work best describes the team?',domains.map(x=>x[0]),40],
  ['first',scope[p.d[0]]+' '+p.d[2],p.d[3],600],
  ['focus','For “'+(milestone||'the first result')+'”, what should I prioritize when dividing up the work?', ['Accuracy and testing','Fast delivery','Low cost','Privacy','Balanced'],500],
  ['model',p.why.split('. ')[0]+'. Which model should the agents use to start? You can decide later.', ['Local model','ChatGPT','Decide later'],60],
  ['contact','How would you like to reach me after launch? Use chat for updates and commands, or the inbox to submit tasks with priorities.', ['In-app chat','Task inbox'],40]
 ].filter(([key])=>key!=='kind'||domain(a.goal||'')===4||a.kind);
 let rows=prompts.map(([key,question,choices,limit])=>({key,question,choices,limit,value:a[key]||''}));
 return {rows,why:p.why,kind:p.d[0]}
}
function answer(t,c){if(c.key==='contact'&&!c.value)c={...c,value:'In-app chat'};
 t.answers??=t.channel?{goal:t.purpose,model:t.model,contact:t.channel==='chat'?'In-app chat':'Task inbox'}:{};
 let rows=conversation(t).rows,q=rows.find(x=>x.key===c.key);
 if(c.key==='kind'&&!q&&t.channel)q={value:'auto',key:'kind',choices:domains.map(x=>x[0]),limit:40};
 requireThat(q&&(q.value||q===rows.find(x=>!x.value))&&goodText(c.value,q.limit),'Please answer the current question.');
 const value=c.value.trim();
 if(['contact','kind'].includes(q.key))requireThat(q.choices.includes(value),'Select a listed answer.');
 if(q.value!==value&&t.members.length&&q.key!=='contact')t.members.forEach(x=>x.ready=false);
 if(q.key==='goal'&&q.value!==value)delete t.answers.kind;
 t.answers[q.key]=value;
 if(q.key==='goal')t.purpose=value;
 if(q.key==='model')t.model=value==='Decide later'?'Local model':value;
 t.channel=conversation(t).rows.some(x=>!x.value)?'':t.answers.contact==='In-app chat'?'chat':'inbox';
}




const assignments=require('./Agora-Assignments.cjs'),activity=require('./Agora-Activity.cjs'),storage=require('./Agora-Storage.cjs');storage.migrate()
const root=__dirname,indexFile=pathLib.join(root,'Agora-teams.json'),legacy=pathLib.join(root,'Agora-state.json');
const engines=new Map(),teams=fs.existsSync(indexFile)?JSON.parse(fs.readFileSync(indexFile,'utf8')):[];
const control=id=>({id:'orchestrator',role:'Orchestrator',team:id});
const {atomic,renameLocal}=storage
const settingsFile=pathLib.join(root,'Agora-preferences.json')
let teamLimit=fs.existsSync(settingsFile)?JSON.parse(fs.readFileSync(settingsFile,'utf8')).teamLimit:5
function preferences(c){
 if(c){
  requireThat(Number.isSafeInteger(c.teamLimit)&&c.teamLimit>=1,'Enter a positive whole number.')
  atomic(settingsFile,{teamLimit:c.teamLimit})
  teamLimit=c.teamLimit
 }
 return {teamLimit}
}
function teamState(id,status,stats){
 const dev=developmentFor(id)
 if(status==='draft')return 'Setup'
 if(dev?.running&&dev.paused)return 'Paused'
 if(dev?.running&&dev.voting)return 'Voting'
 if(dev?.running)return dev.waiting?'Waiting':'Working'
 if(smoke.active.has(id))return 'Working'
 if(stats.paused)return 'Paused'
 if(stats.active)return 'Working'
 if(dev?.stage==='Blocked')return 'Blocked'
 if(projects.some(p=>!p.deleted&&p.team===id&&p.status==='Clarifying'))return 'Waiting'
 return engines.has(id)?'Idle':'Off'
}
function storeTeams(){atomic(indexFile,teams)}
if(!fs.existsSync(indexFile)&&fs.existsSync(legacy)){
 teams.push({id:1,name:'My first team',purpose:'Existing Agora simulation',channel:'chat',status:'live',legacy:true,version:1,orchestrator:control(1)});storeTeams()
}
const teamFile=t=>t.legacy?legacy:pathLib.join(root,'Agora-team-'+t.id+'.json');
const goodText=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n;
const roleKey=x=>x.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g,'');
function freeRole(x){return goodText(x,36)&&roleKey(x)!=='orchestrator'}
const palette=['#4485ed','#a16fe8','#df7837','#15a583','#dd5985','#bb952f'];
function suggestion(goal){
 let roles=['Specialist','Reviewer','Tester','Analyst'],work=['produce a solution','check the proposed work against the brief','test edge cases','analyze constraints and risks'];
 if(/\b(software|game|code|app|build|engine|developer|c\+\+|python|website|api)\b/i.test(goal)){
 roles=['Engineer','Tester','Code reviewer','Designer'];work=['implement a maintainable solution','reproduce defects and verify fixes','review correctness and regressions','evaluate usability and consistency']
 }else if(/research|study|data|analysis|findings/i.test(goal)){
 roles=['Researcher','Analyst','Fact checker','Editor'];work=['develop and revise findings','check data and assumptions','verify claims and sources','structure the results clearly']
 }else if(/writing|write|content|book|blog|marketing/i.test(goal)){
 roles=['Writer','Editor','Fact checker','Reader'];work=['draft and revise content','check clarity and structure','verify factual claims','evaluate audience fit']
 }
 let counts=/large|complex|enterprise|huge|multiple|scale/i.test(goal)?[8,6,4,3]:[6,4,3,2];
 return roles.map((name,i)=>({name,color:palette[i],count:counts[i],work:work[i]}))
}
function buildRoster(t){
 const n=t.members.length,s=make(n);
 s.methodRisk=0;s.names=['Base family'];s.groups=[10];s.roles=t.roles.map(x=>x.name);s.colors=t.roles.map(x=>x.color);s.kinds=s.roles.map(x=>/test|check|quality|bug/i.test(x)?0:1);
 s.tasks=['Delivery'];s.task=0;
 s.agents=t.members.map((a,i)=>({id:i+1,pet:a.pet??i+1,role:a.role,g:0,p:[75],repair:[75],bad:false,brief:a.brief,method:i%methods.length,effort:a.effort,model:t.model}));
 return {s,role:t.repairRole,limit:4,repair:75,floor:true,paused:false,jobs:[],messages:[],seq:0,revision:0}
}
function minimumSize(){
 for(let n=1;n<=101;n+=2){
  let d=buildRoster({members:Array.from({length:n},()=>({role:0,brief:'Review',effort:0})),model:'Base',roles:[{name:'Reviewer',color:palette[0]}],repairRole:0});
  if(fullGate(d.s,d).pass)return n
 }
}
const minSize=minimumSize();
function assessDraft(t){
 const n=t.members.length,ready=t.members.filter(a=>a.ready).length;
 let reason=!t.channel?'Set up your orchestrator.':!t.roles.length?'Choose a structure or create a role.':n<minSize?'Add '+(minSize-n)+' more voting agents to reach the minimum.':!(n%2)?'Add or remove one voter to avoid ties.':!t.members.some(a=>a.role===t.repairRole)?'Assign an agent to the repair role.':ready!==n?'Initialize '+(n-ready)+' remaining agents.':'';
 let score=null;
 if(!reason){let d=buildRoster(t);let g=fullGate(d.s,d);score=g.worst.floor;if(!g.pass)reason='Below 95% modeled reliability.'}
 return {minSize,n,ready,reason,score}
}
function bootstrap(t){
 let file=teamFile(t);if(!fs.existsSync(file)&&fs.existsSync(file+".deleting"))renameLocal(file+".deleting",file);
 requireThat(fs.existsSync(file),'Missing team state');
 engines.set(t.id,createEngine(file,t,()=>developmentFor(t.id)))
}
for(let t of teams)if(t.status==='live')bootstrap(t);
function describe(t){
 let e=engines.get(t.id);const {library,...info}=t;
 if(e)return {...info,stats:e.summary()};
 return {...info,interview:conversation(t),proposal:t.channel?planFor(t).proposal:[],gate:assessDraft(t)}
}
function topology(t){
 const engine=engines.get(t.id),mesh=engine?.channels()||t.mesh||newMesh()
 const colors=engine?engine.roleColors():t.roles.map(x=>x.color)
 const roles=engine?engine.roleNames():t.roles.map(x=>x.name)
 const nodes=teamPeople(t).map(({id,role})=>{
  const color=colors[roles.indexOf(role)]
  return {id,role,color:/^#[0-9a-f]{6}$/i.test(color)?color:'#778699'}
 })
 return {nodes,groups:mesh.groups.map(({id,lead,members})=>({id,lead,members})),links:mesh.links,direct:mesh.direct,full:mesh.full}
}
function list(){
 return teams.filter(t=>t.status!=="deleted").map(t=>{const {id,name,status,purpose,channel}=t;let stats=engines.get(id)?.summary()||assessDraft(t);return {id,name,status,purpose,channel,stats,topology:topology(t),overview:assignments.overview(id,teamPeople(t)),state:teamState(id,status,stats),running:!!developmentFor(id)?.running}})
}
function teamPeople(t){
 return engines.get(t.id)?.people()||t.members.map((a,i)=>({id:i+1,pet:a.pet,role:t.roles[a.role].name,brief:a.brief}))
}
function shared(t){
 return (t.library?.docs||[]).filter(x=>!x.archived&&x.versions.length).map(x=>({name:x.name,kind:x.kind,version:x.versions.length,targets:x.targets,creator:{agent:x.versions[0].agent,pet:x.versions[0].pet}}))
}
function shelf(t){
 const engine=engines.get(t.id),mesh=engine?.channels()||t.mesh||newMesh()
 const people=teamPeople(t),roles=engine?engine.roleNames():t.roles.map(r=>r.name)
 return {id:t.id,name:t.name,status:t.status,managerBrief:t.managerBrief,people,roles,groups:mesh.groups,meshVersion:mesh.version,policy:engine?engine.policyRevision():t.version,...(t.library||{revision:0,docs:[]})}
}
for(const t of teams)if(t.status!=='deleted')storage.publish(shelf(t))
function libraryCommand(t,c){
 let lib=structuredClone(t.library||{revision:0,docs:[]})
 requireThat(c.revision===lib.revision,'Library changed. Reopen the library to see the latest version.')
 const name=typeof c.name==='string'?c.name.trim():''
 requireThat(/^[^<>:"/\\|?*\x00-\x1F]{1,110}\.md$/i.test(name),'Choose a Markdown filename without path separators.')
 let doc=lib.docs.find(x=>x.name.toLowerCase()===name.toLowerCase())
 if(!doc){
  requireThat(['skill','note'].includes(c.kind)&&['save','propose'].includes(c.op),'Unknown document.')
  doc={name,kind:c.kind,versions:[]};lib.docs.push(doc)
 }
 const time=new Date().toISOString()
 if(c.op==='assign'){
  requireThat(doc.kind==='skill'&&doc.versions.length&&!doc.archived,'Only published skills can be assigned.')
  const view=shelf(t)
  requireThat(c.meshVersion===view.meshVersion&&c.policy===view.policy,'Team changed. Reopen the library before assigning skills.')
  const valid={agents:view.people.map(a=>a.pet??a.id),groups:view.groups.map(g=>g.id),roles:view.roles}
  const targets={}
  for(const [key,allowed] of Object.entries(valid)){
   const ids=c.targets?.[key]
   requireThat(Array.isArray(ids)&&ids.length<=allowed.length&&ids.every(id=>allowed.includes(id)),'Choose valid targets from this team.')
   targets[key]=[...new Set(ids)]
  }
  doc.targets=targets
 }else if(c.op==='approve'||c.op==='reject'){
  requireThat(doc.pending,'No pending proposal.')
  if(c.op==='approve')doc.versions.push({...doc.pending,approved:time})
  delete doc.pending
  if(!doc.versions.length)lib.docs.splice(lib.docs.indexOf(doc),1)
 }else{
  requireThat(!doc.pending,'Review the open proposal first.')
  if(c.op==='archive'||c.op==='unarchive'){
   doc.archived=c.op==='archive'
  }else if(c.op==='propose'){
   const a=teamPeople(t).find(x=>x.id===c.agent)
   requireThat(a,'Select a team member.')
   const author=idLabel(a.id)+' · '+a.role
   const text=c.text||['# '+name.slice(0,-3),'','## When to use','Use during '+a.role+' work for '+t.name+'.','','## Steps','1. '+(a.brief||'Confirm the assignment and expected outcome.'),'2. Record a concrete example and the result you expect.','3. Compare the actual result with the example. Report any difference.','','## Handoff','Share the result and unresolved questions with the orchestrator.'].join('\n')
   requireThat(goodText(text,65536),'Enter up to 65,536 characters.')
   doc.pending={text,author,time,pet:a.pet||a.id,agent:a.id}
  }else if(c.op==='save'){
   requireThat(goodText(c.text,65536),'Enter up to 65,536 characters.')
   doc.versions.push({text:c.text,author:'You',time})
  }else if(c.op==='restore'){
   let old=doc.versions[c.version-1]
   requireThat(Number.isInteger(c.version)&&!!old,'Unknown version.')
   doc.versions.push({text:old.text,author:'You · restored v'+c.version,time})
  }else throw Error('Unknown library action.')
 }
 lib.revision++
 const prev=t.library
 t.library=lib
 try{storage.publish(shelf(t));storeTeams()}catch(e){t.library=prev;storage.publish(shelf(t));throw e}
 return shelf(t)
}
const idLabel=i=>'A'+String(i).padStart(2,'0')
function manageTeam(t,c){
 requireThat(c.version===t.version,'Team changed. Reopen settings.')
 if(c.action==='preferences'){
  requireThat(goodText(c.name,60)&&!teams.some(x=>x!==t&&x.name?.toLowerCase()===c.name.trim().toLowerCase()),'Choose a unique team name.')
  const change={name:c.name.trim(),version:t.version+1}
  if(t.status==='live'){requireThat(['inbox','chat'].includes(c.channel),'Choose a channel.');change.channel=c.channel}
  const old={...t}
  Object.assign(t,change)
  try{storeTeams()}catch(e){Object.assign(t,old);throw e}
  return describe(t)
 }
 requireThat(!(bench?.status==='running'&&bench.team===t.id),'Finish the demo before deleting its team.');requireThat(!projects.some(p=>p.team===t.id&&liveRuns.has(p.id)),'Stop development before deleting the team.');requireThat(c.confirm===t.name,'Type the exact team name.')
 const engine=engines.get(t.id)
 const file=teamFile(t),staged=file+'.deleting'
 requireThat(!assistant.isBusy(t.id),'Finish the conversation before deleting the team.')
 const registry=require('./agora.cjs'),models=registry.load()
 const folder=pathLib.join(root,'library','team-'+t.id)
 const libraryBackup=fs.existsSync(folder)?'.removed-'+require('node:crypto').randomUUID():null
 if(libraryBackup&&(fs.lstatSync(pathLib.dirname(folder)).isSymbolicLink()||fs.lstatSync(folder).isSymbolicLink()))throw Error('Unsafe library path')
 const slot=teams.findIndex(row=>row.id===t.id)
 const backup=libraryBackup&&pathLib.join(root,'library',libraryBackup)
 if(engine)renameLocal(file,staged)
 try{
  if(backup)renameLocal(folder,backup)
  registry.save({...models,bindings:models.bindings.filter(b=>String(b.team)!==String(t.id))})
  channelsService.remove(t.id)
  smoke.remove(t.id)
  teams[slot]={id:t.id,status:'deleted'}
  storeTeams()
 }catch(e){
  teams[slot]=t
  if(engine)renameLocal(staged,file)
  if(backup&&fs.existsSync(backup))renameLocal(backup,folder)
  registry.save(models)
  throw e
 }
 for(const p of projects.filter(p=>p.team===t.id)){p.team=null;p.status='Unassigned';p.revision++;p.history.push({time:new Date().toISOString(),text:'Team deleted. Assign a new team to continue.'})}atomic(projectFile,projects);if(engine){engine.close();engines.delete(t.id);fs.unlinkSync(staged);if(fs.existsSync(assistant.file(t.id)))fs.unlinkSync(assistant.file(t.id))}
 return {deleted:t.id,libraryBackup}
}

function groupInfo(t,c){
 const engine=engines.get(t.id),people=teamPeople(t).map(({id,pet,role})=>({id,pet,role}))
 let mesh=engine?engine.channels(c):t.mesh||newMesh()
 if(!engine&&c){
  requireThat(c.revision===t.version&&c.version===mesh.version,'Setup changed. Reload before moving agents.')
  const old=t.mesh
  mesh=t.mesh=changeMesh(mesh,people,c)
  t.version++
  try{storeTeams()}catch(e){t.mesh=old;t.version--;throw e}
 }
 if(c&&!engine)storage.publish(shelf(t))
 return {id:t.id,name:t.name,status:t.status,people,mesh,mapLog:engine?.mapLog(),revision:engine?engine.policyRevision():t.version}
}

function teamCommand(c){
 if(c.action==='create'){
  requireThat(goodText(c.name,60),'Enter a team name.');
  requireThat(!teams.some(x=>x.name?.toLowerCase()===c.name.trim().toLowerCase()),'A team already has this name.');
  const used=new Set(teams.filter(t=>t.status!=='deleted').map(t=>t.id));requireThat(used.size<teamLimit,'Team limit reached. Change the limit in Hub settings.');let id=0;while(used.has(id))id++;let t={id,name:c.name.trim(),status:'draft',purpose:'',model:'Local model',channel:'',roles:[],members:[],repairRole:0,orchestrator:control(id),version:1};
  const slot=teams.findIndex(v=>v.id===id);if(slot<0)teams.push(t);else teams[slot]=t;storeTeams();return describe(t)
 }
 let prev=teams.find(t=>t.id===c.id);requireThat(prev&&prev.status!=='deleted','Unknown team.');
 requireThat(!smoke.active.has(c.id),'Wait for the smoke test or stop it first.')
 if(['preferences','delete'].includes(c.action))return manageTeam(prev,c)
 if(c.action==='channels'){requireThat(!projects.some(p=>p.team===prev.id&&liveRuns.has(p.id)),'Finish the running project before changing routes.');return groupInfo(prev,c)}
 if(c.action==='library')return libraryCommand(prev,c)
 if(c.action==='contact'){
  requireThat(prev.status==='live'&&goodText(c.text,500),'Enter a message.');
  return engines.get(prev.id).contact(c.text.trim(),c.priority)
 }
 requireThat(prev.status==='draft'&&c.version===prev.version,'Setup changed. Reload the page to continue.');
 let t=structuredClone(prev);t.version++;
 t.members.forEach((a,i)=>a.pet??=i+1)
 t.lastPet=Math.max(t.lastPet||0,...t.members.map(a=>a.pet))
 if(c.action==='answer'){
  answer(t,c)
 }else if(c.action==='brief'){
  requireThat(goodText(c.purpose,1200)&&goodText(c.model,60)&&['chat','inbox'].includes(c.channel),'Describe the goal, choose a channel and enter a model label.');
  if(t.purpose!==c.purpose.trim()||t.model!==c.model.trim())t.members.forEach(a=>a.ready=false);
  if(c.managerBrief!==undefined){requireThat(goodText(c.managerBrief,2500),'Invalid orchestrator profile.');t.managerBrief=c.managerBrief.trim()}
  t.purpose=c.purpose.trim();t.model=c.model.trim();t.channel=c.channel
 }else{
  requireThat(t.channel,'Initialize the orchestrator first.');
  if(c.action==='suggest'){
   if(t.mesh)trimMesh(t.mesh,[]);t.roles=planFor(t).proposal;t.members=[];t.repairRole=0;t.manual=false;
   let context=t.answers?'\nGoal: '+t.purpose+'\nFirst result: '+t.answers.first+'\nPriority: '+t.answers.focus:'';
   t.roles.forEach((r,role)=>{for(let i=0;i<r.count;i++)t.members.push({pet:++t.lastPet,role,effort:0,ready:false,brief:'Your responsibility is to '+r.work+'. '+methods[t.members.length%methods.length][1]+context})})
  }else if(c.action==='manual'){if(t.mesh)trimMesh(t.mesh,[]);t.roles=[];t.members=[];t.repairRole=0;t.manual=true}
  else if(c.action==='role'){
   requireThat(freeRole(c.name)&&/^#[a-f0-9]{6}$/i.test(c.color),'Choose a role other than Orchestrator and a color.');
   requireThat(!t.roles.some((r,i)=>i!==c.index&&r.name.toLowerCase()===c.name.toLowerCase().trim()),'Role names must be distinct.');
   let role={name:c.name.trim(),color:c.color};
   if(c.index===-1){requireThat(t.roles.length<101,'Role limit reached.');t.roles.push(role)}
   else{requireThat(Number.isInteger(c.index)&&t.roles[c.index]);if(t.roles[c.index].name!==role.name)t.members.filter(x=>x.role===c.index).forEach(a=>a.ready=false);for(const doc of t.library?.docs||[])if(doc.targets)doc.targets.roles=doc.targets.roles.map(r=>r===t.roles[c.index].name?role.name:r);t.roles[c.index]=role}
  }else if(c.action==='add'){
   requireThat(Number.isInteger(c.role)&&t.roles[c.role]&&Number.isInteger(c.count)&&c.count>=1&&t.members.length+c.count<=101,'Choose a role and stay within 101 voters.');
   for(let i=0;i<c.count;i++)t.members.push({pet:++t.lastPet,role:c.role,effort:0,ready:false,brief:''})
  }else if(c.action==='repair'){
   requireThat(Number.isInteger(c.role)&&t.roles[c.role]);t.repairRole=c.role
  }else if(c.action==='agent'||c.action==='remove'){
   requireThat(Number.isInteger(c.index)&&t.members[c.index],'Select a voting agent.');
   if(c.action==='remove'){
    t.members.splice(c.index,1)
    if(t.mesh)trimMesh(t.mesh,teamPeople(t),c.index+1)
   }
   else{
    requireThat(Number.isInteger(c.role)&&t.roles[c.role]&&goodText(c.brief,2500)&&[0,1,2,3].includes(c.effort),'Enter individual responsibilities.');
    t.members[c.index]={pet:t.members[c.index].pet,role:c.role,brief:c.brief.trim(),effort:c.effort,ready:true}
   }
  }else if(c.action==='launch'){
   const evaluation=smoke.view(t.id)
   if(evaluation.report&&(evaluation.stale||evaluation.report.status!=='complete'||evaluation.report.review))
    requireThat(c.acknowledge===evaluation.reviewKey,'Review the smoke results before choosing whether to launch.')
   let check=assessDraft(t);requireThat(!check.reason,check.reason);
   let d=buildRoster(t);requireThat(valid(d.s));checkSwarm(d.s);
   d.mesh=t.mesh||newMesh();delete t.mesh;t.status='live';atomic(teamFile(t),d);bootstrap(t)
  }else throw Error('Unknown setup action')
 }
 teams[teams.findIndex(row=>row.id===t.id)]=t;storeTeams();if(t.status==='live'||t.library)storage.publish(shelf(t));return describe(t)
}
const benchDir=pathLib.join(root,'Agora-Benchmark'),benchFile=pathLib.join(root,'Agora-benchmark.json')
let bench=fs.existsSync(benchFile)?JSON.parse(fs.readFileSync(benchFile,'utf8')):null
if(bench?.status==='running'){
 bench.status='interrupted';atomic(benchFile,bench)
 engines.get(bench.team)?.measured('failed',{error:'Benchmark interrupted. Start a new run.'})
}
function runBenchmark(inject,paced){
 requireThat(bench?.status!=='running','A run is already in progress.')
 const run=require(pathLib.join(benchDir,'run.cjs'))
 const key=new Date().toISOString().replace(/\D/g,'').slice(2,14)
 const report=bench={key,paced,waiting:0,status:'running',started:new Date().toISOString(),inject,events:[],messages:[],rounds:[],chat:[]}
 const update=()=>atomic(benchFile,report)
 const release=html=>fs.writeFileSync(pathLib.join(root,'Tideglass-'+report.team+'.html'),html,{flag:'wx'})
 const command=c=>c.action==='benchmarkRead'?describe(teams.find(t=>t.id===c.id)):teamCommand(c)
 const hold=async seconds=>{
  if(!report.paced)return
  let start=Date.now(),last=start,left=seconds*1000
  report.hold=left
  while(left>0&&report.paced&&!report.next){
   await new Promise(resolve=>setTimeout(resolve,150))
   const elapsed=Date.now()-last;last=Date.now()
   if(!report.paused)left-=elapsed
   report.hold=Math.max(0,left)
   report.waiting+=elapsed
  }
  report.next=false;report.hold=0
 }
 run({command,route:routeFor,getEngine:id=>engines.get(id),report,update,release,inject,hold})
 .then(()=>report.status='passed',e=>{report.status='failed';report.error=e.message;console.error(e)})
 .finally(()=>{report.finished=new Date().toISOString();report.elapsed=Date.parse(report.finished)-Date.parse(report.started);atomic(pathLib.join(root,'Agora-run-'+report.team+'.json'),report);update();importRun(report)})
 .catch(e=>{report.status='failed';report.error='Could not save the benchmark report.';console.error('Benchmark report not saved:',e.message)})
 return report
}
async function localBody(req,limit=4096){
 requireThat(req.headers['content-type']==='application/json','Expected JSON')
 let body='';req.setEncoding('utf8');for await(const chunk of req){body+=chunk;requireThat(body.length<=limit,'Message too large')}
 return JSON.parse(body)
}
async function forwardChannel(req){
 const token=process.env.AGORA_BRIDGE_TOKEN,crypto=require('node:crypto')
 const digest=text=>crypto.createHash('sha256').update(String(text)).digest()
 requireThat(!req.headers.origin&&token?.length>=32&&crypto.timingSafeEqual(digest(req.headers.authorization),digest('Bearer '+token)),'Bridge disabled or unauthorized')
 const c=await localBody(req)
 const channels=JSON.parse(process.env.AGORA_BRIDGE_BINDINGS||'[]')
 const endpoint=channels.find(x=>x.provider===c.provider&&x.address===c.address&&x.team===c.team)
 requireThat(['email','teams','slack','telegram'].includes(c.provider)&&endpoint&&typeof c.address==='string'&&c.address.length,'Unbound channel')
 const id=c.team,team=teams.find(x=>x.id===id)
 requireThat(team?.status==='live'&&team.channel==='chat','A live chat team is required')
 const result=teamCommand({action:'contact',id,text:c.text,priority:c.priority??2})
 return {team:id,provider:c.provider,address:c.address,reply:result.notes.at(-1)?.text}
}

const projectFile=storage.catalog()
let projects=fs.existsSync(projectFile)?JSON.parse(fs.readFileSync(projectFile,'utf8')):[]
for(const p of projects)if(p.status==='Unassigned')p.team=null
function importRun(r){
 if(r?.team==null||r.status!=='passed'||projects.some(p=>p.run===r.team))return
 projects.push({id:projects.length+1,name:'Tideglass · '+r.team,brief:r.goal,criteria:'Reach 2048 and pass all release checks',team:r.team,run:r.team,status:'Finished',revision:1,history:[{time:r.finished,text:'Orchestrator accepted the game brief. Release verified.'}]})
 atomic(projectFile,projects)
}
for(const file of fs.readdirSync(root).filter(f=>/^Agora-run-\d+\.json$/.test(f)))importRun(JSON.parse(fs.readFileSync(pathLib.join(root,file),'utf8')))
function deleteProject(p,c,next){
 requireThat(Number.isSafeInteger(p.id)&&p.id>0&&c.confirm===p.name,'Confirm the project name before deleting.')
 requireThat(!liveRuns.has(p.id)&&![...engines.values()].some(e=>e.projectWork(p.id)),'Stop development and finish outstanding tasks before deleting this project.')
 requireThat(!assistant.isBusy(p.team),'Wait for the current conversation to finish.')
 const files=[storage.project(p.id)]
 const chatFile=p.team==null?null:assistant.file(p.team)
 const prior=p.team!=null&&fs.existsSync(chatFile)?JSON.parse(fs.readFileSync(chatFile,'utf8')):null
 const moved=[]
 let changed=false
 try{
  for(const src of files){
   if(!fs.existsSync(src))continue
   requireThat(!fs.lstatSync(src).isSymbolicLink(),'Cannot delete a linked project file.')
   const tmp=src+'.deleting'
   requireThat(!fs.existsSync(tmp),'A previous cleanup needs inspection.')
   renameLocal(src,tmp);moved.push([src,tmp])
  }
  if(prior){
   const chats=structuredClone(prior)
   delete chats[p.id]
   for(const row of chats[0]||[]){
    if(row.link===p.id)delete row.link
    if(row.proposal?.projectId===p.id){delete row.proposal.projectId;row.proposal.result='Project deleted'}
   }
   atomic(chatFile,chats);changed=true
  }
  // Reserve the ID and any legacy import key permanently, without retaining the project contents.
  next[next.indexOf(p)]={id:p.id,deleted:true,...(p.run?{run:p.run}:{})}
  atomic(projectFile,next);projects=next
 }catch(error){
  for(const [src,tmp] of moved.reverse())renameLocal(tmp,src)
  if(changed)atomic(chatFile,prior)
  throw error
 }
 for(const [,tmp] of moved){
  try{fs.rmSync(tmp,{recursive:true,maxRetries:3})}
  catch{return {deleted:true,warning:'Project removed. Some staged files could not be erased. Close open files and inspect the .deleting paths in the data folder.'}}
 }
 return {deleted:true}
}


function projectCommand(c){
 const next=structuredClone(projects)
 const fresh=c.action==='create'
 let p=fresh?{id:next.length+1,name:c.name,brief:c.brief,criteria:c.criteria||'',status:'Unassigned',team:null,revision:0,history:[]}:next.find(x=>x.id===c.id)
 requireThat(p&&!p.deleted&&(fresh||p.revision===c.revision),'Project changed. Refresh the page.')
 if(c.action==='delete')return deleteProject(p,c,next)
 function record(text){p.history.push({time:new Date().toISOString(),text})}
 function assign(id){
  const team=teams.find(x=>x.id===id&&x.status==='live')
  requireThat(team,'Choose a launched team.')
  p.team=id
  record('Assigned to '+team.name)
  const question=p.brief.trim().length<15?'What specific result should we deliver?':p.criteria.trim().length<8?'How will we know the work is complete?':''
  p.status=question?'Clarifying':'Active'
  p.question=question
  record('Orchestrator · '+(question||'Accepted. The team can now propose tasks.'))
 }
 if(fresh){
  requireThat(goodText(p.name,70)&&goodText(p.brief,1200)&&typeof p.criteria==='string'&&p.criteria.length<=500,'Provide a name and a brief.')
  storage.dir('projects',String(p.id));next.push(p);record('Project created')
  if(c.team!=null)assign(c.team)
 }else if(c.action==='assign'&&p.status==='Unassigned')assign(c.team)
 else if(c.action==='answer'&&p.status==='Clarifying'){
  const brief=p.brief.trim().length<15
  requireThat(goodText(c.answer,500)&&c.answer.trim().length>=(brief?15:8),'Give a more specific answer.')
  record('You · '+c.answer)
  if(brief)p.brief=c.answer;else p.criteria=c.answer
  assign(p.team)
 }else if(c.action==='continue'&&['Archived','Finished'].includes(p.status)){
  assign(p.team);record('Project continued')
 }else if((c.action==='archive'&&['Active','Finished'].includes(p.status))||(c.action==='finish'&&p.status==='Active')){
  requireThat(!liveRuns.has(p.id),'Stop or finish development first.');requireThat(!engines.get(p.team)?.projectWork(p.id),'Finish the outstanding project tasks first.')
  p.status=c.action==='archive'?'Archived':'Finished';record(p.status)
 }else throw Error('That action is unavailable for this project.')
 p.revision++
 if(['archive','finish'].includes(c.action))storage.snapshot(p,journal(p.id),c.action)
 atomic(projectFile,next);projects=next;return p
}


const journalFile=storage.journal
const liveRuns=new Map(),lastActivity=new Map()
function remember(r){
 const e=r.events.at(-1)
 if(e)lastActivity.set(r.project,{paused:!!r.paused,voting:r.events.findLast(x=>x.type==='Voting'||x.type==='Decision')?.type==='Voting',waiting:!!r.questions?.length&&!Object.values(r.states||{}).some(x=>x.status==='Working'),stage:e.type,time:e.time,events:r.events.length})
}
function developmentFor(team){
 const recent=projects.filter(p=>p.team===team&&!p.deleted&&lastActivity.has(p.id))
 const p=recent.find(p=>liveRuns.has(p.id))||recent.sort((a,b)=>Date.parse(lastActivity.get(b.id).time)-Date.parse(lastActivity.get(a.id).time))[0]
 return p?{id:p.id,name:p.name,status:p.status,team,running:liveRuns.has(p.id),...lastActivity.get(p.id)}:null
}
function journal(id){
 const f=journalFile(id)
 return fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):null
}
function projectRuntime(c){
 const p=projects.find(x=>x.id===c.project)
 requireThat(p&&p.status==='Active','Choose an active project.')
 const team=engines.get(p.team)
 requireThat(team,'Assign a launched team first.');requireThat(team.admitted(),'Team does not pass the modeled admission test.')
 storage.dir('projects',String(p.id))
 const file=journalFile(p.id)
 if(c.op==='pause'||c.op==='resume'){
  const run=liveRuns.get(p.id)
  requireThat(run&&!run.signal.aborted,'No running job')
  return run.setPaused(c.op==='pause',c.session)
 }
 if(c.op==='input'){requireThat(liveRuns.has(p.id),'No live session');return liveRuns.get(p.id).answers.answer(c.request,c.text)}
 if(c.op==='stop'){
  requireThat(liveRuns.has(p.id),'No running job')
  liveRuns.get(p.id).abort();return {ok:true}
 }
 requireThat(!liveRuns.has(p.id),'Already running');requireThat(!projects.some(x=>x.team===p.team&&liveRuns.has(x.id)),'This team already has a running session.')
 if(c.direction!=null)requireThat(c.op==='start'&&goodText(c.direction,1100),'Invalid session request.')
 requireThat(!smoke.active.has(p.team),'Wait for the smoke test to finish.')
 const actors=team.people(),controller=new AbortController()
 let base
 try{base=new URL(c.url||'http://127.0.0.1:11434/v1')}catch{throw Error('Enter http://127.0.0.1:PORT/v1')}
 requireThat(base.protocol==='http:'&&base.hostname==='127.0.0.1'&&base.port&&Number(base.port)>=1024&&base.pathname.replace(/\/$/,'')==='/v1'&&!base.username&&!base.password&&!base.search&&!base.hash,'Enter http://127.0.0.1:PORT/v1')
 const old=readJournal(p.id);if(!old.events)old.events=undefined
 const r=old.events?old:{project:p.id,team:p.team,actors,mesh:team.channels(),events:[],tickets:[],sessions:[]}
 requireThat(r.team===p.team&&JSON.stringify(actors)===JSON.stringify(r.actors),'Roster changed. Start a new project for this roster.')
 requireThat(actors.length%2===1&&actors.length>=3,'An odd roster of at least three is required.')
 requireThat(c.registry||goodText(c.model,140),'Specify the local model ID.')
 r.mesh=team.channels()
 const view=shelf(teams.find(t=>t.id===p.team))
 const handoffs=assignments.forRun(view,actors,old,require('./agora.cjs').load())
 const session={id:r.sessions.length+1,start:new Date().toISOString(),model:c.model,endpoint:base.origin+'/v1'}
 const registry=require('./agora.cjs'),config=registry.load()
 const implementation=config.bindings.find(x=>x.team===String(p.team)&&x.target==='Implementation')
 if(c.registry&&implementation){const provider=config.providers.find(x=>x.name===implementation.provider);requireThat(provider,'Implementation endpoint unavailable');session.implementation={provider:provider.name,endpoint:registry.local(provider.url),model:implementation.model}}
 session.votingProtocol=require('./Agora-Voting.cjs').protocol
 session.auditGrid=c.auditGrid===true
 session.resume=c.resume===true
 if(session.resume)requireThat(r.sessions.length&&!r.sessions.at(-1).staged,'Start a new staged session. Legacy integration resume cannot restore a staged run.')
 session.distributed=c.distributed===true||c.distributed===undefined&&c.registry===true&&config.providers.some(x=>x.managed&&x.name===registry.resolve(p.team,null,config).provider)
 session.staged=session.distributed&&!session.auditGrid&&!session.resume&&c.op!=='repair'
 if(c.interfaces!==undefined){
  requireThat(session.staged&&session.implementation,'A component contract requires distributed mode and an implementation model.')
  const engineers=actors.filter(a=>/engineer|develop|programmer/i.test(a.role))
  session.interfaces=require('./Agora-Plan.cjs').interfaces(c.interfaces,engineers.slice(1))
 }
 session.assignments=[null,...actors].map(a=>({actor:a?.id||0,...(c.registry?registry.resolve(p.team,a,config):{model:c.model,endpoint:session.endpoint,provider:'local'})}))
 if(c.direction)session.direction=c.direction
 session.model=session.assignments[0].model;session.endpoint=session.assignments[0].endpoint
 let prior=null
 if(c.op==='repair'){
  requireThat(goodText(c.feedback,1800),'Describe the observed error in 1800 characters or less.')
  const submission=require('./Agora-Local.cjs').repairSource(r.events)
  requireThat(submission,'No previous submission.')
  const src=fs.readFileSync(storage.artifact(p.id,submission.session,submission.version),'utf8')
  requireThat(require('node:crypto').createHash('sha256').update(src).digest('hex')===submission.digest,'Previous version hash mismatch')
  prior={src,feedback:c.feedback.trim(),session:submission.session,version:submission.version,digest:submission.digest}
  const sourceSession=r.sessions.find(s=>s.id===submission.session)
  requireThat(!sourceSession?.staged||r.events.some(e=>e.session===submission.session&&e.type==='Tests approved'&&e.final),'This staged build has not reached final verification. Restart the staged run to complete it.')
  const approved=r.events.findLast(e=>e.session===submission.session&&e.type==='Tests approved')
  if(approved){
   prior.suite=fs.readFileSync(storage.suite(p.id,submission.session),'utf8')
   requireThat(require('./Agora-Checks.cjs').hash(prior.suite)===approved.suiteHash,'Test suite mismatch')
   prior.testAuthor=approved.actor
  }
  session.parent={session:prior.session,version:prior.version,digest:prior.digest}
 }
 session.mesh=structuredClone(r.mesh)
 r.sessions.push(session);r.running=true;r.paused=false;r.status='Connecting'
 storage.ledger(p,r)
 const save=()=>{storage.ledger(p,r,false);atomic(file,r);remember(r)}
 const emit=(type,text,data={})=>{
  const e={id:r.events.length+1,session:session.id,time:new Date().toISOString(),type,text,...data};if(data.actor!=null)e.model=session.implementation&&['Contribution','Patch','Submitted','Acceptance scenarios','Working','Repair','Layout'].includes(type)?session.implementation.model:session.assignments.find(x=>x.actor===data.actor)?.model
  if(type==='Considering')e.via=activity.route(session.mesh,0,e.actor)
  else if(['Ballot','Initial ballot','Assessment'].includes(type))e.via=activity.route(session.mesh,e.actor,0)
  else if(e.actor!=null&&e.to!=null)e.via=activity.route(session.mesh,e.actor,e.to)
  if(type==='Voting'||type==='Decision')team.setVoting(type==='Voting')
  activity.transition(r,e);r.events.push(e);r.status=r.questions?.length&&type==='Dependencies'&&!e.agents?.length?'Waiting for input':type;save()
  if(['Ready for inspection','Blocked','Stopped','Waiting for input'].includes(type)){
   const summary=e.kind==='direction'?'The team is waiting for your direction. Reply in built-in chat.':type==='Waiting for input'?'I need your input. Open the question in built-in chat.':type==='Ready for inspection'?'The team approved the result. Open built-in chat to review it.':'Work stopped. Open built-in chat to review the issue.'
   try{channelsService.notify(p.team,p.name+' · '+summary)}catch{console.error('Could not queue an optional channel notification.')}
  }
  return e
 }
 const meter=activity.utilization([0,...actors.map(a=>a.id)])
 const gate=activity.pauseGate(controller.signal)
 controller.setPaused=(paused,id)=>{
  requireThat(id===session.id,'The active session changed. Refresh the project.')
  if(paused!==gate.paused){
   if(paused)gate.pause()
   else gate.resume()
   meter.pause(paused)
   r.paused=paused
   save()
  }
  return {ok:true,paused}
 }
 controller.answers=activity.inputQueue(controller.signal,emit,r)
 const localChat=assistant.file(p.team)
 async function postToProject(...messages){
  while(assistant.isBusy(p.team)&&!controller.signal.aborted)await new Promise(resolve=>setTimeout(resolve,150))
  await gate.wait()
  const db=fs.existsSync(localChat)?JSON.parse(fs.readFileSync(localChat,'utf8')):{}
  const rows=db[p.id]??=[]
  rows.push(...messages)
  rows.splice(0,Math.max(0,rows.length-100))
  atomic(localChat,db)
 }
 async function askUser(actor,text,details){
  const answer=await controller.answers.ask(actor,text,details)
  if(details?.kind==='direction'){
   await postToProject({role:'assistant',text},{role:'user',text:answer},
    {role:'assistant',text:'I’ll send your direction to the team and resume '+details.stage+'. The team will review the work against it.'})
  }
  return answer
 }
 const transcript=fs.existsSync(localChat)?JSON.parse(fs.readFileSync(localChat,'utf8'))[0]||[]:[]
 const originIndex=transcript.findIndex(row=>row.proposal?.projectId===p.id&&row.proposal?.op==='create'&&row.proposal?.brief===p.brief)
 const originalRequest=originIndex>0&&transcript[originIndex-1].role==='user'?transcript[originIndex-1].text:''
 const output=name=>pathLib.join(storage.dir('projects',String(p.id),'artifacts',String(session.id)),name)
 const write=(name,body)=>{fs.mkdirSync(pathLib.dirname(output(name)),{recursive:true});fs.writeFileSync(output(name),body,{flag:'wx'})}
 const workspace=require('./Agora-Workspace.cjs').open(p.id)
 const develop=require('./Agora-Local.cjs')
 emit('Connecting','Checking '+session.model+' on '+session.endpoint)
 liveRuns.set(p.id,controller)
 develop({meter,gate,originalRequest,managerBrief:view.managerBrief,availableSkills:assignments.teamSkills(view),workspace,p:c.direction?{...structuredClone(p),brief:p.brief+'\nAdditional request for this session: '+c.direction}:structuredClone(p),r,actors,session,emit,write,prior,handoffs,askUser,signal:controller.signal,auth:registry.auth})
 .then(async()=>{
  const approved=r.events.findLast(e=>e.session===session.id&&e.type==='Approved')
  if(!approved)throw Error('Missing approved build')
  const file='v'+approved.version+'.html'
  const folder='projects/'+p.id+'/artifacts/'+session.id+'/'
  const launch='Open '+file+' in a modern browser. No installation or server is required.'
  write('README.md',['# '+p.name,'## Launch',launch,'## Goal',p.brief,'## Acceptance criteria',p.criteria,'## Verification','From the Agora directory run `node agora.cjs check '+p.id+' '+session.id+' '+approved.version+'`.','SHA-256 '+approved.digest].join('\n\n')+'\n')
  const text='Ready for inspection in '+folder+' relative to Agora. '+launch+' See README.md in the same folder.'
  await postToProject({role:'assistant',text})
  emit('Ready for inspection',text)
 })
 .catch(e=>{for(const t of r.tickets)if(t.session===session.id&&!t.done)t.status='Blocked'
 emit(!controller.signal.aborted&&e.code==='REVIEW_BLOCKED'?'Blocked':'Stopped',controller.signal.aborted?'Stopped by operator.':e.message.slice(0,500))})
 .finally(()=>{
  team.setVoting(false)
  r.questions=[]
  r.running=false
  r.paused=false
  session.utilization=meter.summary()
  session.end=new Date().toISOString()
  try{
   save()
   storage.snapshot(p,r,'session')
  }catch(error){
   console.error('Checkpoint failed',error.message)
   r.archiveError='Checkpoint failed. Check storage.'
   save()
  }finally{liveRuns.delete(p.id)}
 }).catch(error=>console.error('Could not persist session',error.message))
 return {ok:true}
}
function readJournal(id){
 const r=journal(id)
 if(r?.running&&!liveRuns.has(id)){
  const p=projects.find(x=>x.id===id&&!x.deleted)
  requireThat(p,'Project unavailable')
  storage.interrupt(p,r)
  atomic(journalFile(id),r)
 }
 return r||{}
}


for(const p of projects)if(!p.deleted&&p.team!=null&&fs.existsSync(journalFile(p.id)))remember(readJournal(p.id))
const modelRegistry=require('./agora.cjs')
async function catalog(){
 const cfg=modelRegistry.load()
 const providers=await Promise.all(cfg.providers.map(async p=>{
  try{return {...p,ids:await modelRegistry.models(p)}}
  catch(e){return {...p,ids:[],error:e.cause?.code||e.message}}
 }))
 return {providers,bindings:cfg.bindings.map(({handoff,...b})=>b),teams:teams.filter(t=>t.status==='live').map(t=>({id:t.id,name:t.name,people:[{id:0,role:'Orchestrator'},...engines.get(t.id).people().map(a=>({id:a.id,role:a.role}))]}))}
}
function changeCatalog(c){
 const cfg=modelRegistry.load()
 if(c.action==='add'){
  requireThat(typeof c.name==='string'&&/^[a-z][a-z0-9_]{0,31}$/.test(c.name)&&!cfg.providers.some(p=>p.name===c.name)&&!modelRegistry.auth(c.name),'Use a new lowercase name. Providers with tokens must be configured from the terminal.')
  cfg.providers.push({name:c.name,url:modelRegistry.local(c.url)})
 }else if(c.action==='remove'){
  requireThat(!cfg.bindings.some(b=>b.provider===c.name),'Clear the assignments for this provider first.')
  cfg.providers=cfg.providers.filter(p=>p.name!==c.name)
 }else throw Error('Change models from the team workspace.')
 modelRegistry.save(cfg);return {ok:true}
}

const assistant=require("./Agora-Chat.cjs")
const smokeUI=fs.readFileSync(pathLib.join(root,'Smoke.html'),'utf8')
const publicModels=require('./Agora-Public.cjs')
const smoke=require('./Agora-Smoke.cjs').create({atomic,complete:assistant.complete,inspect(id){
 const team=teams.find(t=>t.id===id&&t.status!=='deleted')
 requireThat(team,'Unknown team')
 const engine=engines.get(id)
 return {team,live:!!engine,agents:teamPeople(team),mesh:engine?.channels()||team.mesh||newMesh(),library:shared(team),busy:!!developmentFor(id)?.running,ready:!!engine||!assessDraft(team).reason}
}})
publicModels.resume().catch(()=>console.error('Public models did not resume. Check Models.'))
const conversationPanel=fs.readFileSync(pathLib.join(root,"Orchestrator.html"),"utf8").replace("ICON32","<svg class=\"gem\" aria-hidden=\"true\" viewBox=\"0 0 64 64\" width=\"36\" height=\"36\"><g class=\"beatHead\"><circle cx=\"32\" cy=\"17\" r=\"14\" fill=\"#F4A728\"/><g transform=\"translate(32 15) scale(0.875)\"><circle cx=\"-8\" cy=\"0\" r=\"2.5\" fill=\"#542F17\"/><circle cx=\"8\" cy=\"0\" r=\"2.5\" fill=\"#542F17\"/><path fill=\"none\" d=\"M-5 5Q0 10 5 5\" stroke=\"#542F17\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></g><path class=\"beatArms\" fill=\"none\" d=\"M5 31Q19 43 32 38Q46 37 59 16\" stroke=\"#F4A728\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path fill=\"#F4A728\" d=\"M19 37Q32 30 45 37L40 53Q38 61 32 61Q26 61 24 53Z\"/><path class=\"beatStick\" fill=\"none\" d=\"M54 20L60 3\" stroke=\"#F4A728\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>").replace("ICON28","<svg class=\"gem\" aria-hidden=\"true\" viewBox=\"0 0 64 64\" width=\"28\" height=\"28\"><g class=\"beatHead\"><circle cx=\"32\" cy=\"17\" r=\"14\" fill=\"#F4A728\"/><g transform=\"translate(32 15) scale(0.875)\"><circle cx=\"-8\" cy=\"0\" r=\"2.5\" fill=\"#542F17\"/><circle cx=\"8\" cy=\"0\" r=\"2.5\" fill=\"#542F17\"/><path fill=\"none\" d=\"M-5 5Q0 10 5 5\" stroke=\"#542F17\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g></g><path class=\"beatArms\" fill=\"none\" d=\"M5 31Q19 43 32 38Q46 37 59 16\" stroke=\"#F4A728\" stroke-width=\"8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path fill=\"#F4A728\" d=\"M19 37Q32 30 45 37L40 53Q38 61 32 61Q26 61 24 53Z\"/><path class=\"beatStick\" fill=\"none\" d=\"M54 20L60 3\" stroke=\"#F4A728\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>")
function teamOrchestratorChat(id,project,body){return assistant.chat({id,project,body,handoff:engines.has(id)?assignments.memory(shelf(teams.find(t=>t.id===id)),null):null,team:teams.find(t=>t.id===id),engine:engines.get(id),currentEngine:()=>engines.get(id),getProject:key=>projects.find(p=>p.id===key),journal,start:projectRuntime,create:projectCommand,busy:()=>projects.find(p=>p.team===id&&liveRuns.has(p.id)),atomic})}
const channelsService=require('./Agora-Plugins.cjs').create({
 active:id=>teams.some(t=>t.id===id&&t.status==='live')&&engines.has(id),atomic,
 async reply(id,text){
  const latest=await teamOrchestratorChat(id,0,null)
  const pending=latest.rows.at(-1)?.proposal
  if(pending&&!pending.result)return 'Please review the pending request in built-in chat.'
  const data=await teamOrchestratorChat(id,0,{op:'send',text})
  const answer=data.rows.at(-1)
  return answer.text+(answer.proposal?' Review and apply the proposal in built-in chat.':'')
 }
})
setInterval(()=>channelsService.tick().catch(()=>{}),15000).unref()
async function hubRoute(req,res){
 const send=(data,status=200,html=false)=>{res.writeHead(status,pageHeaders(html));res.end(html?data:JSON.stringify(data))};
 try{
  requireThat(req.headers.host===host,'Use the printed loopback address');
  req.url=pathOf(req)
  const expected=req.headers['x-agora-instance']
  requireThat(expected===undefined||expected===instance,'Wrong Agora workspace. Check the installation folder and AGORA_PORT.')
  const change=req.url.match(/^\/teams\/(\d+)\/models\/(\d+)$/)
  if(change){
   const team=+change[1],id=+change[2],t=teams.find(x=>x.id===team&&x.status==='live')
   requireThat(t&&engines.has(team),'Unknown live team.')
   requireThat(req.method==='GET'||req.method==='POST'&&req.headers.origin==='http://'+host,'Local panel only')
   const body=req.method==='POST'?await localBody(req,10000):null
   const busy=()=>t!==teams.find(x=>x.id===team)||assistant.isBusy(team)||projects.some(p=>p.team===team&&liveRuns.has(p.id))
   const inspect=()=>({view:{...shelf(t),purpose:t.purpose},records:projects.filter(p=>p.team===team&&!p.deleted).map(p=>journal(p.id)).filter(Boolean)})
   return send(await assignments.update({team,id,body,inspect,busy,complete:assistant.complete}))
  }
  const smokeRoute=req.url.match(/^\/teams\/(\d+)\/smoke$/)
  if(smokeRoute||req.url==='/public-models'){
   const get=req.method==='GET'
   requireThat(get||req.method==='POST'&&req.headers.origin==='http://'+host,'Local panel only')
   const c=get?null:await localBody(req,65536)
   if(smokeRoute)return send(await smoke.command(Number(smokeRoute[1]),c))
   if(!get){
    if(c.op==='start')publicModels.start(c.id)
    else if(c.op==='stop'){
     requireThat(!liveRuns.size&&!smoke.active.size,'Wait until active work finishes.')
     publicModels.stop(c.id)
    }else throw Error('Select start or stop.')
   }
   return send(publicModels.list())
  }
  const channelRoute=req.url.match(/^\/teams\/(\d+)\/plugins$/)
  if(channelRoute){
   const team=Number(channelRoute[1])
   requireThat(engines.has(team),'Choose a launched team.')
   if(req.method==='GET')return send(channelsService.list(team))
   requireThat(req.method==='POST'&&req.headers.origin==='http://'+host,'Local panel only')
   return send(channelsService.set(team,await localBody(req,2048)))
  }
  const chatRoute=req.url.match(/^\/orchestrator\/(\d+)\/(\d+)$/)
  if(chatRoute){
   const id=Number(chatRoute[1]),project=Number(chatRoute[2])
   requireThat(req.method==='GET'||req.method==='POST'&&req.headers.origin==='http://'+host,'Local panel only')
   const body=req.method==='POST'?await localBody(req,65536):null
   return send(await teamOrchestratorChat(id,project,body))
  }
  if(req.url==='/models'){
    if(req.method==='GET')return send(await catalog())
    requireThat(req.method==='POST'&&req.headers.origin==='http://'+host,'Local panel only')
    return send(changeCatalog(await localBody(req)))
   }
   if(req.url==='/local'&&req.method==='POST'){
    requireThat(req.headers.origin==='http://'+host,'Local panel only')
    const c=await localBody(req,65536);requireThat((['stop','input'].includes(c.op)||c.registry===true)&&['start','repair','pause','resume','stop','input'].includes(c.op),'Invalid command')
    return send(projectRuntime(c))
   }
   const blocks=req.url.match(/^\/chain\/(\d+)$/)
   if(blocks){
    const project=projects.find(x=>x.id===+blocks[1]&&!x.deleted)
    requireThat(project,'Unknown project')
    return send(storage.ledger(project,journal(project.id)))
   }
   const saved=req.url.match(/^\/history\/(\d+)(?:\/([a-z]+-\d+))?$/)
   if(saved&&req.method==='GET'){
    requireThat(projects.some(p=>p.id===+saved[1]&&!p.deleted),'Unknown project')
    return send(storage.history(+saved[1],saved[2]))
   }
   const files=req.url.match(/^\/files\/(\d+)\/(\d+)(?:\/([\w.-]+))?$/)
   if(files&&req.method==='GET'){
    const id=+files[2]
    requireThat(projects.some(p=>!p.deleted&&p.id===id&&p.team===+files[1]),'Project unavailable')
    const tree=require('./Agora-Workspace.cjs').projectFiles(id,readJournal(id))
    return send(files[3]?{content:tree.read(files[3])}:tree.index())
   }
   const history=req.url.match(/^\/journal\/(\d+)$/)
   if(history&&req.method==='GET')return send(readJournal(+history[1]))
   const art=req.url.match(/^\/artifact\/(\d+)\/(\d+)\/(\d+)$/)
   if(art&&req.method==='GET'){
    const source=fs.readFileSync(storage.artifact(art[1],art[2],art[3]))
    const entry=journal(Number(art[1]))?.events.find(e=>e.type==='Submitted'&&e.session===Number(art[2])&&e.version===Number(art[3]))
    requireThat(entry&&entry.digest===require('node:crypto').createHash('sha256').update(source).digest('hex'),'Artifact mismatch')
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="project-'+art[1]+'-v'+art[3]+'.html"','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"})
    return res.end(source)
   }
   if(req.url==='/projects'){
    if(req.method==='GET')return send(projects.filter(p=>!p.deleted))
    requireThat(req.method==='POST'&&req.headers.origin==='http://'+host,'Local panel only')
    return send(projectCommand(await localBody(req)))
   }
   if(req.method==='GET'&&req.url==='/benchmark')return send(fs.readFileSync(pathLib.join(benchDir,'index.html'),'utf8'),200,true)
  if(req.method==='GET'&&req.url==='/benchmark/status')return send(bench||{status:'ready'})
  if(req.method==='GET'&&/^\/benchmark\/(game|report)\/\d+$/.test(req.url)){
   const id=Number(req.url.split('/').at(-1)),report=JSON.parse(fs.readFileSync(pathLib.join(root,'Agora-run-'+id+'.json'),'utf8'))
   if(req.url.includes('/report/'))return send(report)
   requireThat(report.status==='passed','No verified build')
   const html=fs.readFileSync(pathLib.join(root,'Tideglass-'+id+'.html'),'utf8')
   requireThat(require('node:crypto').createHash('sha256').update(html).digest('hex')===report.hash,'Release hash mismatch')
   // A released game is project output. Run it in an opaque origin, away from the local API.
   res.writeHead(200,{...pageHeaders(true),'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"})
   return res.end(html)
  }
  if(req.method==='POST'&&req.url==='/benchmark/run'){
   requireThat(req.headers.origin==='http://'+host,'Local panel only')
   const c=await localBody(req)
   if(c.control){
    requireThat(bench?.status==='running'&&bench.key===c.key,'This run has ended.')
    if(c.control==='pause')bench.paused=true
    else if(c.control==='resume')bench.paused=false
    else if(c.control==='next')bench.next=true
    else if(c.control==='fast'){bench.paced=false;bench.paused=false}
    else throw Error('Unknown presentation control')
    return send(bench)
   }
   return send(runBenchmark(c.inject!==false,c.paced!==false))
  }
  if(req.method==='POST'&&req.url==='/bridge/message')return send(await forwardChannel(req))
  let m=req.url.match(/^\/team\/(\d+)(\/.*)$/);
  if(m){let e=engines.get(+m[1]);requireThat(e,'Team is not launched.');req.url=m[2];return await e.handle(req,res)}
  if(req.method==='GET'){
   if(/^\/Agora-(?:Iris-17|Loading)-(?:light|dark)\.svg$/.test(req.url)){
    const asset=fs.readFileSync(pathLib.join(root,req.url.slice(1)));
    res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-cache'});return res.end(asset)
   }
   if(req.url==='/Agora.html')return send(sizing,200,true);
   if(req.url==='/Agora-Team.html')return send(lab,200,true);
   if(req.url==='/')return send(home.replace('</html>',()=>smokeUI+'</html>'),200,true);
   if(req.url==='/preferences')return send(preferences());
   if(req.url==='/runtime')return send({instance})
   if(req.url==='/teams')return send(list());
   if(req.url==='/lab')return send(lab,200,true);
   m=req.url.match(/^\/teams\/(\d+)$/);
   if(m){let t=teams.find(x=>x.id===+m[1]);requireThat(t&&t.status!=='deleted','Unknown team');return send(describe(t))}
   m=req.url.match(/^\/teams\/(\d+)\/groups$/)
   if(m){let t=teams.find(x=>x.id===+m[1]&&x.status!=='deleted');requireThat(t,'Unknown team');return send(groupInfo(t))}
   m=req.url.match(/^\/teams\/(\d+)\/library$/)
   if(m){let t=teams.find(x=>x.id===+m[1]&&x.status!=='deleted');requireThat(t,'Unknown team');const view=shelf(t);return send({...view,profiles:storage.profiles(view)})}
  }
  if(req.method==='POST'&&['/setup','/preferences'].includes(req.url)){
   requireThat(req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json','Local panel only.');
   let body='';req.setEncoding('utf8');for await(let piece of req){body+=piece;requireThat(body.length<=420000)}
   return send(req.url==='/preferences'?preferences(JSON.parse(body)):teamCommand(JSON.parse(body)))
  }
  send({error:'Unknown route'},404)
 }catch(e){reject(res,e)}
}
service.on('request',(req,res)=>{hubRoute(req,res).catch(e=>reject(res,e))})



function createEngine(file,meta,latestRun){
const initial=()=>({s:initialize(make()),floor:true,role:0,limit:4,repair:75,paused:false,jobs:[],messages:[],seq:0,revision:0});
let db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):initial();
diversify(db.s);
db.mesh??=newMesh()
function recordMap(before,c){
 const group=id=>before.groups.find(x=>x.id===id)?.name||'Independent'
 const current=db.mesh.groups.find(x=>x.id===c.group)
 const created=c.op==='create'||(c.op==='roster'&&!c.group)
 let entry
 if(created)entry=['Group created',db.mesh.groups.at(-1).name]
 else if(c.op==='roster')entry=[current.name,current.members.length+' members']
 else if(c.op==='move')entry=[idName(c.agent)+' moved',group(c.group)]
 else if(c.op==='lead')entry=['Lead changed',group(c.group)+' · '+idName(c.agent)]
 else if(c.op==='remove')entry=['Group removed',group(c.group)]
 else if(c.op==='rename')entry=['Group renamed',current.name]
 else if(c.op==='full')entry=['Full graph',c.enabled?'Enabled':'Disabled']
 else {
  const label=c.op==='links'?group:idName
  entry=[c.enabled?'Connected':'Disconnected',label(c.a)+' ↔ '+label(c.b)]
 }
 db.mapLog=[...(db.mapLog||[]),{time:now(),title:entry[0],sub:entry[1]}].slice(-40)
}

const undoMeshes=[],redoMeshes=[]
let meshRevision=db.revision
function channels(c){
 if(!c)return db.mesh
 requireThat(!closed&&c.version===db.mesh.version&&c.revision===db.revision,'Groups or roster changed. Reload to continue.')
 const prior=db.mesh,oldLog=db.mapLog
 if(meshRevision!==db.revision){undoMeshes.length=redoMeshes.length=0;meshRevision=db.revision}
 const undo=c.op==='undo',redo=c.op==='redo'
 const source=undo?undoMeshes:redoMeshes,target=undo?redoMeshes:undoMeshes
 if(undo||redo){
  requireThat(source.length>0,'No workspace edit to restore.')
  const snapshot=source.at(-1)
  db.mesh={...snapshot,version:prior.version+1,next:Math.max(prior.next,snapshot.next)}
 }else db.mesh=changeMesh(prior,db.s.agents,c)
 try{
  if(undo||redo)db.mapLog=[...(db.mapLog||[]),{time:now(),title:undo?'Undo':'Redo',sub:'Workspace edit'}].slice(-40)
  else recordMap(prior,c)
  storage.publish({...shelf(meta),groups:db.mesh.groups})
  save()
 }catch(e){db.mesh=prior;db.mapLog=oldLog;throw e}
 if(undo||redo)source.pop()
 else redoMeshes.length=0
 target.push(prior)
 if(target.length>50)target.shift()
 return db.mesh
}
function save(){
 if(previewing)return;
 atomic(file,db)
 notifyPanel()
}

function check(d){
 diversify(d.s);checkSwarm(d.s);
 requireThat(d.s.roles.every(freeRole),"Orchestrator is a reserved role.");requireThat(valid(d.s)&&Number.isInteger(d.limit)&&d.limit>=1&&d.limit<=10&&Number.isInteger(d.role)&&d.s.roles[d.role]&&typeof d.floor==='boolean'&&Number.isFinite(d.repair)&&d.repair>=0&&d.repair<=100);
}
function scenario(d){
 let s=structuredClone(d.s);
 if(d.floor){
  s.rule=0;
  for(let a of s.agents){a.p.fill(75);a.repair.fill(d.repair)}
 }
 return s
}
function assess(d){
 check(d);
 let t=scenario(d),gate=fullGate(t,d),r=gate.rows[t.task];
 const independent=structuredClone(t);independent.global=0;independent.methodRisk=0;independent.groups.fill(0);
 const n=t.agents.length,f=t.agents.filter(a=>a.bad).length,k=(n+1)/2;
 const worst=Math.max(0,1-(f+(n-f)*.25)/k);
 return {t,gate,diversity:diagnostics(t,d,gate),comparison:{independent:exact(independent).acc,grouped:exact(t).acc,worst},curve:path(t,r,d.role,10,0)}
}
let model=assess(db);
const now=()=>new Date().toISOString(),idName=i=>'A'+String(i).padStart(2,'0');
function post(channel,from,text,job=0,to=null){
 db.messages.unshift({time:now(),channel,from,text,job,to,revision:db.revision});db.messages.length=Math.min(300,db.messages.length)
}
function peerTeam(t,excluded,proposal){
 const agents=t.agents.filter(a=>a.id!==excluded)
 if(!(agents.length%2))agents.splice((proposal-1)%agents.length,1)
 requireThat(agents.length>=3,'At least three independent voters are required.')
 return {...t,agents,rule:0}
}
function policyVote(panel,truth,seed){
 const rounds=[]
 for(let i=0;i<3;i++){
  const yes=sampler(panel,(seed+Math.imul(0x9e3779b9,i))>>>0)().ballots.map(b=>b===truth)
  rounds.push({yes,passed:yes.filter(Boolean).length>yes.length/2})
  if(i===1&&rounds[0].passed===rounds[1].passed)break
 }
 return {ids:panel.agents.map(a=>a.id),rounds,passed:rounds.filter(x=>x.passed).length>=2}
}
function taskFloor(t,creator,worker,proposal,repeat=false){
 const idea=exact(peerTeam(t,creator,proposal)).acc
 const policy=idea*idea*(3-2*idea)
 const peer=peerTeam(t,worker.id,proposal)
 const x=exact(peer),oneValid=x.acc-(x.acc-x.hist.at(-1))*t.fp/100,oneDefective=x.acc+(1-x.acc-x.hist[0])*t.detect/100
 const boost=x=>repeat?x*x*(3-2*x):x
 const valid=boost(oneValid),defective=boost(oneDefective)
 const p=skill(worker,t.task),good=p*valid,bad=(1-p)*(1-defective),retry=Math.max(0,1-good-bad)
 let success=0
 for(let n=0;n<Math.min(3,db.limit+1);n++)success+=good*retry**n
 return Math.min(policy,valid,defective,policy*success)
}
function taskLog(title,sub){
 db.mapLog=[...(db.mapLog||[]),{time:now(),title,sub}].slice(-40)
}
function noteTask(j,by,text){
 j.comments??=[]
 j.comments.push({time:now(),by,text})
}
function proposeTask(c){
 requireThat(model.gate.pass,'95% admission failed')
 requireThat(c.revision===db.revision,'Policy changed. Reload the board.')
 requireThat(goodText(c.title,120)&&[0,1,2,3].includes(c.priority),'Enter a title and priority.')
 const t=model.t,creator=c.creator??0,kind=c.kind??'Task',description=c.description??''
 requireThat(['Task','Feature','Bug','Improvement'].includes(kind)&&typeof description==='string'&&description.length<=4000,'Choose a type and use up to 4,000 characters.')
 requireThat(creator===0||t.agents.some(a=>a.id===creator),'Choose a creator on this team.')
 const worker=c.assignee==null?(rotation(t,t.task,db.role).find(a=>a.id!==creator)||t.agents.find(a=>a.id!==creator)):t.agents.find(a=>a.id===c.assignee)
 requireThat(worker,'Choose an assignee on this team.')
 requireThat(db.jobs.filter(unfinished).length<100,'Queue full')
 const proposal=(db.proposalSeq||0)+1
 let floor=taskFloor(t,creator,worker,proposal)
 const repeat=floor<minimum
 if(repeat)floor=taskFloor(t,creator,worker,proposal,true)
 requireThat(floor>=minimum,'This assignment models '+(100*floor).toFixed(2)+'% reliability, below 95%. Choose a stronger assignee or revise the team policy.')
 const seed=(t.seed+Math.imul(proposal,0x6d2b79f5))>>>0
 const merit=random(seed^0x27d4eb2d)()<.75
 const vote=policyVote(peerTeam(t,creator,proposal),merit,seed)
 const project=c.projectId&&projects.find(p=>p.id===c.projectId&&p.status==='Active'&&p.team===meta.id)
 requireThat(!c.projectId||project,'Select an active project assigned to this team.')
 const idea={projectId:project?.id||0,proposal,title:c.title.trim(),kind,description:description.trim(),priority:c.priority,creator,assignee:worker.id,created:now(),vote,floor,people:people().map(({id,pet,role})=>({id,pet,role}))}
 db.proposalSeq=proposal
 if(!vote.passed){
  db.declined??=[];db.declined.unshift(idea)
  taskLog('Idea declined','P-'+proposal+' · '+idea.title)
  return
 }
 const id=++db.seq
 const j={...idea,id,repeat,voters:peerTeam(t,worker.id,proposal).agents.map(a=>a.id),mesh:structuredClone(db.mesh),library:shared(meta),seed:(seed^0x41c64e6d)>>>0,task:t.task,taskName:t.tasks[t.task],revision:db.revision,status:'Queued',reviews:[],ids:t.agents.map(a=>a.id),comments:[],version:0,withdrawals:[]}
 db.jobs.unshift(j)
 frame(j,t)
 post('Operator',creator?idName(creator):'You','Proposal approved · '+j.title,id)
}
function taskStep(j,t){
 const worker=t.agents.find(a=>a.id===j.assignee)
 if(j.status==='Queued'){
  j.status='Working';j.author=j.assignee;frame(j,t);return
 }
 if(j.status==='Working'||j.status==='Repair'){
  j.version++
  j.valid=random((j.seed^Math.imul(0x539cf65b,j.version))>>>0)()<skill(worker,j.task)
  j.status='Review';frame(j,t)
  post('Team',idName(worker.id),'Marked v'+j.version+' ready for review.',j.id)
  return
 }
 const panel=peerTeam(t,worker.id,j.proposal),seed=(j.seed+Math.imul(j.version,0x316ab22d))>>>0
 const rounds=[],requests=new Map()
 for(let i=0;i<(j.repeat?3:1);i++){
  const roundSeed=(seed+Math.imul(i,0x45d9f3b))>>>0
  const vote=sampler(panel,roundSeed)(),v=exchange({s:panel,mesh:j.mesh,truth:j.valid,seed:roundSeed},vote)
  const votes=new Map(panel.agents.map((a,k)=>[a.id,vote.ballots[k]===j.valid]))
  rounds.push({yes:j.ids.map(id=>votes.get(id)??null),passed:v.approved,failedCheck:v.fail})
  for(const m of v.requests)requests.set(m.id,m)
  if(i===1&&rounds[0].passed===rounds[1].passed)break
 }
 if(j.status==='Review'&&requests.size){
  j.status='Verify';frame(j,t,[...requests.values()])
  for(const m of requests.values())post('Team',idName(m.id),'Review v'+j.version+' with '+idName(m.to),j.id,m.to)
  return
 }
 const approved=rounds.filter(r=>r.passed).length>rounds.length/2
 const deciding=rounds.at(-1)
 const outcome={version:j.version,time:now(),seed,author:worker.id,valid:j.valid,yes:deciding.yes,passed:approved,failedCheck:deciding.failedCheck,requests:requests.size,rounds:j.repeat?rounds:undefined}
 j.reviews.push(outcome)
 if(approved){
  j.status=j.valid?'Delivered':'Defect escaped'
  j.done=now()
 }else{
  const reviewer=panel.agents.find(a=>deciding.yes[j.ids.indexOf(a.id)]===false)
  const suggestion=methods[reviewer.method]?.[1]||'Add evidence for the requested change.'
  noteTask(j,reviewer.id,'v'+j.version+' · '+(deciding.failedCheck?'Check failed. ':'Changes requested. ')+suggestion)
  if(j.reviews.length===3)j.status='Decision'
  else if(j.version>=db.limit+1){j.status='Escalated';j.done=now()}
  else j.status='Repair'
 }
 frame(j,t,[],outcome)
 post('Team','Panel','v'+j.version+' · '+deciding.yes.filter(Boolean).length+'/'+panel.agents.length+' approve · '+j.status,j.id)
}
function decideTask(c){
 const j=db.jobs.find(x=>x.id===c.id)
 requireThat(j?.status==='Decision','This decision is no longer open.')
 const t=model.t
 if(c.action==='withdrawVote'){
  const vote=policyVote(peerTeam(t,j.assignee,j.proposal),!j.valid,(j.seed^0x82a2b175)>>>0)
  j.withdrawals.push({...vote,time:now(),version:j.version})
  j.status=vote.passed?'Withdrawn':'Retained'
  frame(j,t)
  if(vote.passed){j.done=now();return}
 }
 j.status=j.version>=db.limit+1?'Escalated':'QueuedFix'
 if(j.status==='Escalated')j.done=now()
 frame(j,t)
}

const unfinished=j=>['Queued','QueuedFix','Decision','Working','Review','Repair','Verify'].includes(j.status);
function active(){return db.jobs.find(j=>['Working','Repair','Review','Verify'].includes(j.status))}
let previewing=false,streams=new Set();
function notifyPanel(){for(let stream of streams)stream.write('data: refresh\n\n')}
function frame(j,t,requests=[],ballot=null){
 j.roster??=t.agents.map(a=>({id:a.id,assumed:a.bad?0:a.p[j.task],pet:a.pet,role:t.roles[a.role],color:t.colors[a.role],model:a.model,family:t.names[a.g],method:methods[a.method][0],effort:effortLevels[a.effort],brief:a.brief}));
 j.frames??=[];
 j.frames.push({time:now(),status:j.status,voters:j.status==='Review'?j.voters:undefined,version:j.version,author:j.author,owner:j.assignee?(['Working','Repair'].includes(j.status)?j.assignee:null):j.status==='Repair'?rotation(t,j.task,db.role)[j.version%rotation(t,j.task,db.role).length]?.id:null,route:t.route,requests,ballot})
}
function preview(){
 if(!model.gate.pass)return null;
 const saved=db;
 try{
  previewing=true;
  let j={id:1,title:'Review a defective proposal',task:db.s.task,taskName:db.s.tasks[db.s.task],seed:42,priority:1,status:'Queued',original:false,reviews:[]};
  db={...saved,paused:false,jobs:[j],messages:[]};
  for(let i=0;unfinished(j)&&i<40;i++)tick();
  return j
 }finally{db=saved;previewing=false}
}
let votingPaused=false
function tick(){
 if(votingPaused||db.paused||!model.gate.pass||db.jobs.some(j=>j.measured&&!j.done))return;
 let j=active()||db.jobs.filter(x=>unfinished(x)&&x.status!=='Decision').sort((a,b)=>a.priority-b.priority||a.id-b.id)[0];
 if(!j)return;
 j.mesh??=structuredClone(db.mesh);let t={...model.t,task:j.task};
 if(j.proposal){
  if(j.status==='QueuedFix'){j.status='Repair';frame(j,t)}
  else taskStep(j,t)
  save();return
 }
 if(j.status==='Queued'){
  j.status='Review';j.version=0;j.valid=j.original;
  frame(j,t);
  post('Team','Engine','Private review opened for '+j.title,j.id)
 }else if(j.status==='Repair'){
  let team=rotation(t,j.task,db.role),a=team[j.version%team.length];
  j.version++;j.author=a.id;j.status='Review';
  j.valid=random((j.seed^Math.imul(0x539cf65b,j.version))>>>0)()<skill(a,j.task);
  frame(j,t);
  post('Team',idName(a.id),'Submitted v'+j.version+' for independent review.',j.id)
 }else{
  let seed=(j.seed+Math.imul(j.version,0x316ab22d))>>>0;
  let vote=sampler(t,seed)(),v=exchange({s:t,mesh:j.mesh,truth:j.valid,seed},vote);
  if(j.status==='Review'&&v.requests.length){
  j.status='Verify';frame(j,t,v.requests);
  for(let m of v.requests){
   let to=m.to?idName(m.to):'Test runner';
   for(let k=1;k<m.via.length;k++){
    const from=m.via[k-1],dest=m.via[k]
    post(m.via.length===2?'Direct':'Relay',from?idName(from):'Orchestrator','→ '+(dest?idName(dest):'Orchestrator')+' · '+(m.bug?'Reproduce defect':'Review requested change')+' · v'+j.version,j.id,dest)
   }
  }
  save();return
  }
  let yes=vote.ballots.map(b=>b===j.valid);
  let outcome={version:j.version,time:now(),seed,author:j.author,valid:j.valid,yes,passed:v.approved,failedCheck:v.fail,requests:v.requests.length};
  j.reviews.push(outcome);
  j.status=v.approved?(j.valid?'Delivered':'Defect escaped'):j.version>=db.limit?'Escalated':'Repair';
  frame(j,t,[],outcome);
  post('Team','Panel','v'+j.version+' · '+yes.filter(Boolean).length+'/'+yes.length+' approve · '+j.status,j.id);
  if(!unfinished(j)){
   j.done=now();post('Operator','Engine',j.title+' · '+j.status+' after '+j.version+' repairs.',j.id)
  }
 }
 save()
}
let runner=null;
if(db.optimizer?.status==='running')db.optimizer.status='interrupted';
function optimizerCommand(c){
 let o=db.optimizer;
 if(c.action==='optimize'){
  requireThat(!runner,'A search is running.');
  requireThat(db.revision===c.revision,'Policy changed. Reload the panel before searching.');
  validatePlan(c.config);
  const current={status:'running',config:c.config,revision:db.revision,examined:0,started:now()};
  const job=new Worker(__filename,{workerData:{base:db.s,config:c.config}});
  db.optimizer=current;runner=job;
  function receive(data){
   if(runner!==job)return;
   Object.assign(current,data);
   if(data.status!=='running'){current.finished=now();runner=null;save()}
  }
  job.on('message',receive);job.on('error',e=>receive({status:'error',error:e.message}));
  job.on('exit',()=>receive({status:'error',error:'Search worker exited early.'}))
 }else if(c.action==='stopSearch'){
  requireThat(runner&&o.started===c.started,'Search is not active.');
  let job=runner;runner=null;job.terminate();o.status='stopped'
 }else if(c.action==='undoPlan'){
  requireThat(db.previousPolicy&&db.revision===c.revision&&!runner&&!db.jobs.some(unfinished),'Cannot restore now.');
  const next={...db,...db.previousPolicy,previousPolicy:null,revision:db.revision+1};
  model=assess(next);db=next;post('Operator','Engine','Restored previous team.');
 }else{
  requireThat(!db.jobs.some(unfinished),'Finish or cancel outstanding work first.');
  requireThat(o?.status==='done'&&o.best&&o.started===c.started&&o.revision===db.revision,'Run a new search for this policy.');
  requireThat(o.best.n>=minSize,'This team requires at least '+minSize+' voters. Change the optimizer minimum.');let b=o.best,t=buildTeam(db.s,o.config,b.counts,b.lead);
  let next={...db,s:t,role:0,limit:b.k,floor:false,revision:db.revision+1};
  let verified=assess(next);
  requireThat(verified.gate.worst.floor+1e-14>=o.config.goal/100&&verified.gate.pass,'The full admission check failed.');
  next.mesh=newMesh();next.previousPolicy={mesh:db.mesh,s:db.s,role:db.role,limit:db.limit,floor:db.floor,repair:db.repair};
  o.applied=next.revision;db=next;model=verified;
  post('Operator','Engine','Applied minimum-cost swarm · '+b.n+' voters, '+b.k+' repairs.');
 }
 save()
}

function measured(action,c){
 if(action==='start'){
  requireThat(model.gate.pass&&!db.jobs.length,'Benchmark needs a fresh admitted team')
  const j={id:++db.seq,measured:true,title:'Build and verify Tideglass',description:c.goal,kind:'Feature',priority:1,creator:0,assignee:1,author:1,created:now(),revision:db.revision,task:db.s.task,taskName:'Release benchmark',ids:people().map(a=>a.id),people:people(),mesh:structuredClone(db.mesh),library:shared(meta),vote:{ids:people().map(a=>a.id),rounds:[{yes:c.votes,passed:true}],passed:true},status:'Queued',version:0,reviews:[],comments:[]}
  db.jobs.unshift(j);frame(j,model.t);j.status='Working';frame(j,model.t)
  
  post('Operator','Orchestrator','The requirements passed. A01 owns the engine and A04 assembles the interface.',j.id)
 }else{
  const j=db.jobs.find(x=>x.measured&&!x.done)
  if(!j)return
  if(action==='decision'){
   j.decisions??=[];j.decisions.push(c)
  }else if(action==='review'){
   j.version=c.version;j.status='Review';j.voters=j.ids.slice();frame(j,model.t)
   j.status='Verify';frame(j,model.t,c.requests)
   for(const m of c.requests)post('Team',idName(4),'Sent v'+j.version+' to '+idName(m.to)+' for verification.',j.id,m.to)
  }else if(action==='result'){
   const yes=c.votes||j.ids.map(id=>c.results.find(x=>x.id===id)?.yes??null)
   const r={yes,version:c.version,author:1,passed:c.passed,valid:c.passed,failedCheck:!c.passed,requests:c.failed.length,time:now(),hash:c.hash,measured:true}
   j.reviews.push(r)
   for(const f of c.failed){noteTask(j,f.id,f.check+' · '+f.reason);post('Team',idName(f.id),f.check+' failed · '+f.reason,j.id,1)}
   j.status=c.passed?'Delivered':'Repair'
   if(c.passed)j.done=now()
   post('Operator','Orchestrator','Build v'+j.version+' · '+yes.filter(Boolean).length+'/'+yes.length+' approvals. '+(c.passed?'Release checks passed.':'Required checks failed. Release blocked.'),j.id)
   frame(j,model.t,[],r)
  }else if(action==='failed'){
   j.status='Escalated';j.done=now();frame(j,model.t)
   post('Operator','Orchestrator',c.error,j.id)
  }
 }
 save()
}

function command(c){
 requireThat(!closed,'Team deleted.')
 if(['optimize','stopSearch','applyPlan','undoPlan'].includes(c.action))return optimizerCommand(c);
 if(c.action==='pause'||c.action==='resume'){db.paused=c.action==='pause';post('Operator','You',db.paused?'Queue paused':'Queue resumed')}
 else if(c.action==='settings'){
  requireThat(!db.jobs.some(unfinished),'Finish or cancel outstanding work first.');
  requireThat(c.revision===db.revision,'Configuration changed. Reload the panel.');
  requireThat(c.s.agents.length>=minSize&&c.s.agents.every(a=>goodText(a.brief,4000)),'Meet the team minimum and initialize all agents.');let next={...db,s:initialize(migrate(c.s)),floor:c.floor,role:c.role,limit:c.limit,repair:c.repair};
  let updated=assess(next);
  next.mesh=trimMesh(structuredClone(db.mesh),next.s.agents);next.revision++;db=next;model=updated;post('Operator','Engine','Saved policy '+db.revision+' · '+(model.gate.pass?'admitted':'locked'))
 }else if(c.action==='submit'||c.action==='proposeTask'){
  proposeTask(c)
 }else if(c.action==='withdrawVote'||c.action==='continueTask'){
  decideTask(c)
 }else if(c.action==='commentTask'){
  const j=db.jobs.find(x=>x.id===c.id)
  requireThat(j&&goodText(c.text,2000),'Enter a comment up to 2,000 characters.')
  noteTask(j,0,c.text.trim())
 }else if(c.action==='cancel'){
  let j=db.jobs.find(x=>x.id===c.id&&unfinished(x));requireThat(j&&!j.proposal&&!j.measured,'Use the withdrawal vote after three rejections.');j.status='Cancelled';j.done=now();frame(j,model.t);post('Operator','You','Cancelled',j.id)
 }else if(c.action==='note'){
  requireThat(typeof c.text==='string'&&c.text.trim()&&c.text.length<=500);
  let a=db.s.agents.find(x=>x.id===c.to);
  requireThat(a||c.to===0);post(a?'Direct':'Team','You',(a?'→ '+idName(a.id)+' · ':'')+c.text.trim(),0,c.to)
 }else throw Error('Unknown command');
 save()
}
function state(){const development=latestRun();return {modelMap:assignments.mapping(meta.id,people()),skills:shared(meta).filter(x=>x.kind==='skill'),libraryRevision:meta.library?.revision||0,teamName:meta.name,channel:meta.channel,...db,model,development,liveProject:!!development?.running,heartbeat:now()}}
const handle=async(req,res)=>{
 function send(data,code=200,type='application/json'){res.writeHead(code,pageHeaders(type==='text/html'));res.end(type==='application/json'?JSON.stringify(data):data)}
 try{
  requireThat(req.headers.host===host,'Use the printed loopback address');
  if(req.method==='GET'&&req.url==='/')return send(panel.replace('/*ACTIVITY_HELPERS*/',()=>activity.voteScore.toString()+'\n'+activity.chainHead.toString()).replace('</html>',()=>conversationPanel+'</html>'),200,'text/html');
  if(req.method==='GET'&&req.url==='/Agora.html')return send(sizing,200,'text/html');
  if(req.method==='GET'&&(req.url==='/lab'||req.url==='/Agora-Team.html'))return send(lab,200,'text/html');
  if(req.method==='GET'&&req.url==='/guidance')return send(shared(meta).map(r=>({...r,text:meta.library.docs.find(x=>x.name===r.name).versions.at(-1).text})))
  if(req.method==='GET'&&req.url==='/state')return send(state());
  if(req.method==='GET'&&req.url==='/preview')return send(preview());
  if(req.method==='GET'&&req.url==='/events'){
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
   streams.add(res);res.write('data: ready\n\n');res.on('close',()=>streams.delete(res));return
  }
  if(req.method==='POST'&&req.url==='/command'){
   requireThat(req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json','Local panel only');
   let body='';req.setEncoding('utf8');for await(let chunk of req){body+=chunk;requireThat(body.length<=1500000,'Settings too large')}
   command(JSON.parse(body));return send(state())
  }
  send({error:'Unknown route'},404)
 }catch(e){reject(res,e)}
}

function summary(){
 let j=active();
 return {n:db.s.agents.length,paused:db.paused,active:j?.title,colors:db.s.colors,notes:db.messages.filter(m=>m.channel==='Operator').slice(0,8).reverse()}
}
function contact(msg,p){
 let lower=msg.toLowerCase(),answer;
 if(meta.channel==='inbox'||lower.startsWith('task ')){
  let title=meta.channel==='inbox'?msg:msg.slice(5).trim();
  command({action:'submit',title,priority:p,valid:false,revision:db.revision});
  answer=db.jobs[0]?.proposal===db.proposalSeq?'Approved ticket #'+db.seq+' · '+title:'Proposal declined · '+title
 }else if(lower==='pause'||lower==='resume'){
  command({action:lower});answer=db.paused?'Queue paused.':'Queue running.'
 }else{
  post('Operator','You',msg);
  answer=msg===meta.purpose&&meta.name.startsWith('Tideglass · ')?'I’ll submit the game contract for a creation vote and require every release check to pass.':lower==='status'?db.s.agents.length+' voters · '+(db.paused?'Paused':active()?.title||'Idle')+' · '+db.jobs.filter(j=>j.status==='Queued').length+' queued.':'Commands available here are status, pause, resume and task followed by a title.'
 }
 post('Operator','Orchestrator',answer);save();return summary()
}
let closed=false;const timer=setInterval(()=>{try{tick()}catch(e){db.paused=true;console.error('Paused',e.message)}},1200)
function close(){
 closed=true;clearInterval(timer)
 if(runner){const job=runner;runner=null;job.terminate()}
 for(const stream of streams)stream.end()
 streams.clear()
}
function people(){return db.s.agents.map(a=>({id:a.id,pet:a.pet,role:db.s.roles[a.role],brief:a.brief}))}
return {setVoting:value=>{votingPaused=value},handle,summary,contact,close,people,channels,measured,admitted:()=>model.gate.pass,projectWork:id=>db.jobs.some(j=>j.projectId===id&&!j.done),roleColors:()=>db.s.colors,roleNames:()=>db.s.roles,mapLog:()=>db.mapLog,policyRevision:()=>db.revision}
}
}
}
