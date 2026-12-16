'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomUUID,createHash}=require('node:crypto')
const {execFile}=require('node:child_process')
const execute=require('node:util').promisify(execFile)
const hash=s=>createHash('sha256').update(s).digest('hex')
const instruction='Write executable browser tests. Return only JSON, an array of 1-8 cases. Each case has name and steps. Example format [{"name":"Reset","steps":[["click","#reset"],["text","#count","0"]]}]. Each case starts fresh. Use only these tuples: ["click",CSS], ["input",CSS,string], ["count",CSS,integer], ["text",CSS,exactTrimmedText], ["attr",CSS,attributeName,expectedValue]. Use concrete selectors the implementer must provide. Cover initial state, normal behavior, edge cases and the success condition. At most 40 steps per case. Include assertions after actions.'
function parse(source){
 const suite=JSON.parse(source.trim().replace(/^`{3}(?:json)?\s*/i,'').replace(/\s*`{3}$/,''))
 const check=(ok,msg)=>{if(!ok)throw Error(msg)}
 check(Array.isArray(suite)&&suite.length&&suite.length<=8,'Expected 1 to 8 test cases.')
 const str=x=>typeof x==='string'&&x.length<=180
 for(const c of suite){
  check(c&&str(c.name)&&c.name.trim()&&Array.isArray(c.steps)&&c.steps.length&&c.steps.length<=40,'Each case needs a name and 1 to 40 steps.')
  let pending=true,remembered
  for(const row of c.steps){
   check(Array.isArray(row),'Use arrays for test steps.')
   const [op,sel,v,w]=row
   check(str(sel)&&sel.trim()&&!/[{}]/.test(sel),'Supply a CSS selector.')
   if(op==='remember')remembered=JSON.stringify([sel,v])
   if(op==='unchanged')check(remembered===JSON.stringify([sel,v]),'Missing baseline')
   check(['remember','unchanged'].includes(op)&&row.length===3&&['count','text'].includes(v)||op==='click'&&row.length===2||['input','text'].includes(op)&&row.length===3&&str(v)||op==='count'&&row.length===3&&Number.isInteger(v)&&v>=0||op==='attr'&&row.length===4&&str(v)&&str(w),'Invalid step. Use click, input, text, count, or attr.')
   pending=op==='remember'||op==='click'||op==='input'
  }
  check(!pending,'End every test with an assertion.')
 }
 return suite
}
function browser(){
 const options=[process.env.AGORA_BROWSER,...['ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA'].flatMap(k=>process.env[k]?[path.join(process.env[k],'Google/Chrome/Application/chrome.exe'),path.join(process.env[k],'Microsoft/Edge/Application/msedge.exe')]:[]),'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium','/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/snap/bin/chromium']
 return options.find(f=>f&&path.isAbsolute(f)&&fs.existsSync(f))
}
// Each case runs in its own opaque-origin frame. The page never receives shell access.
function harness(index,key,steps){
 const send=parent.postMessage.bind(parent),listen=addEventListener.bind(window)
 document.currentScript.remove()
 listen('load',async()=>{
  let at=0,baseline
  try{
   for(const [op,selector,v,w] of steps){
    at++
    const nodes=document.querySelectorAll(selector),el=nodes[0]
    if(op!=='count'&&!el)throw Error('Missing '+selector)
    if(op==='remember'||op==='unchanged'){const current=v==='count'?nodes.length:el.textContent.trim();if(op==='remember')baseline=current;else if(baseline!==current)throw Error(selector+' changed from '+baseline+' to '+current);continue}
    if(op==='click'){el.click();continue}
    if(op==='input'){el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));continue}
    const got=op==='count'?nodes.length:op==='text'?el.textContent.trim():el.getAttribute(v)
    const expected=op==='attr'?w:v
    if(got!==expected)throw Error(selector+' expected '+JSON.stringify(expected)+' got '+JSON.stringify(got).slice(0,130))
   }
   send({index,key,passed:true},'*')
  }catch(e){send({index,key,passed:false,error:'Step '+at+' · '+String(e.message).slice(0,270)},'*')}
 },{once:true})
}
async function run(source,html,signal){
 const suite=parse(source),exe=browser()
 if(!exe)throw Error('Set AGORA_BROWSER to the absolute path of Chrome, Chromium or Edge.')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agora-check-'))
 try{
  const keys=suite.map(()=>randomUUID())
  const csp='<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; script-src &apos;unsafe-inline&apos;; style-src &apos;unsafe-inline&apos;; img-src data:; base-uri &apos;none&apos;; form-action &apos;none&apos;; frame-src data:">'
  const frames=suite.map((c,i)=>{
   const source='<!doctype html>'+csp+'<script>('+harness.toString()+')('+i+',"'+keys[i]+'",'+JSON.stringify(c.steps).replaceAll('<','\\u003c')+')</script>'+html
   return '<iframe sandbox="allow-scripts" width="1024" height="720" srcdoc="'+source.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')+'"></iframe>'
  })
  const doc='<!doctype html>'+csp+'<pre id="results"></pre><script>const keys='+JSON.stringify(keys)+',results=[];onmessage=({source,data:d})=>{if(!d||!Number.isInteger(d.index)||source!==frames[d.index]||keys[d.index]!==d.key||results[d.index])return;results[d.index]={passed:d.passed===true,error:d.error};document.getElementById("results").textContent=encodeURIComponent(JSON.stringify(results))}</script>'+frames.join('')
  const file=path.join(dir,'runner.html')
  fs.writeFileSync(file,doc)
  const {stdout}=await execute(exe,['--headless=new','--no-first-run','--disable-gpu','--disable-background-networking','--disable-background-timer-throttling','--disable-extensions','--proxy-server=127.0.0.1:1','--proxy-bypass-list=<-loopback>','--user-data-dir='+path.join(dir,'profile'),'--virtual-time-budget=5000','--dump-dom',require('node:url').pathToFileURL(file).href],{windowsHide:true,signal,timeout:45000,maxBuffer:8000000})
  const result=JSON.parse(decodeURIComponent(stdout.match(/<pre id="results">([^<]*)<\/pre>/)?.[1]||'[]'))
  return suite.map(({name},i)=>({name,...(result[i]||{passed:false,error:'No result from sandbox'})}))
 }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
}
module.exports={parse,run,instruction,hash,browser}
