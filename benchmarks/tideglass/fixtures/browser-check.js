(()=>{
const by=id=>document.getElementById(id),cells=()=>Array.from(document.querySelectorAll('#board [data-value]'),e=>Number(e.dataset.value))
function test(value,msg){if(!value)throw Error(msg)}
const key=k=>document.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}))
try{
 const f=__WIN__
 const start=cells().join()
 test(start===Tide.create(f.seed).board.join(),'starting board')
 test(document.documentElement.scrollWidth<=innerWidth+1,'layout overflow')
 key('ArrowLeft')
 test(+by('turns').textContent===1,'keyboard')
 by('undo').click()
 test(cells().join()===start,'undo')
 for(const [type,x] of [['pointerdown',200],['pointerup',60]])by('board').dispatchEvent(new PointerEvent(type,{isPrimary:true,pointerId:5,button:0,clientX:x,clientY:100}))
 test(+by('turns').textContent===1,'swipe')
 const theme=document.documentElement.dataset.theme
 by('theme').click()
 test(theme!==document.documentElement.dataset.theme,'theme')
 by('restart').click()
 test(cells().join()===start,'restart')
 for(const c of f.seq)key('Arrow'+({l:'Left',r:'Right',u:'Up',d:'Down'})[c])
 test(Math.max(...cells())===2048&&!by('result').hidden,'target')
 test(+by('turns').textContent===f.turns,'turn count')
 test(+by('score').textContent===f.score,'score '+by('score').textContent+' expected '+f.score)
 document.body.dataset.check='pass'
}catch(e){document.body.dataset.check=e.message}
})()
