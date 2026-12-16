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
