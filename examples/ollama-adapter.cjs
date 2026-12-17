'use strict'
// Optional example for the native Ollama API. Its compatible /v1 endpoint can also be registered directly.
const base='http://127.0.0.1:11434/api'
exports.models=async()=>{
 const r=await fetch(base+'/tags',{redirect:'error',signal:AbortSignal.timeout(6000)})
 if(!r.ok)throw Error('Cannot list models')
 return (await r.json()).models.map(x=>x.name)
}
exports.chat=async({model,messages,temperature,max_tokens},signal)=>{
 const r=await fetch(base+'/chat',{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({model,messages,stream:false,options:{temperature,num_predict:max_tokens}})})
 if(!r.ok)throw Error('Chat request failed')
 const x=await r.json()
 return {content:x.message.content,finish_reason:x.done_reason}
}
