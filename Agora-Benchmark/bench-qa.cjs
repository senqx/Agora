'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const modulePath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname,'bench-engine.js');
const report = {suite:'Tideglass engine',passed:0,failed:0,checks:[],failures:[],samples:{}};
function check(name,fn) {
  try { fn(); report.checks.push({name,passed:true}); report.passed++; }
  catch (e) {
    const message = String(e.message || e).slice(0,1500);
    report.failures.push({name,message}); report.checks.push({name,passed:false}); report.failed++;
  }
}
function finish() {
  console.log(JSON.stringify(report));
  process.exitCode = report.failed ? 1 : 0;
}
const directions = ['left','right','up','down'];
const blank = () => Array.from({length:20},(_,i)=>[7,12].includes(i)?-1:0);
const board = tiles => Object.assign(blank(),tiles);
const state = (tiles,seed=2027) => ({board:board(tiles),score:0,turns:0,seed,previous:null});
const freeze = value => {
  if(value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
const singles = b => b.filter(v=>v>0);
function validateBoard(b) {
  assert.ok(Array.isArray(b) && b.length===20,'Board must contain 20 cells');
  for(let i=0;i<20;i++) {
    if(i===7 || i===12) assert.equal(b[i],-1,'Reef '+i+' moved');
    else assert.ok(b[i]===0 || (b[i]>=2 && Number.isInteger(Math.log2(b[i]))),'Invalid value at index '+i);
  }
}
// Independent oracle. Push each tile one square at a time toward the edge.
// A destination that already consumed a tile cannot receive a second merge.
function forecast(original,dir) {
  const out = [...original], locked = new Set();
  const [dx,dy] = {left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]}[dir];
  let gain=0;
  const order = [...out.keys()];
  if(dx+dy>0) order.reverse();
  for(let i of order) {
    if(out[i]<=0) continue;
    let j=i;
    while(true) {
      const x=j%5+dx, y=Math.floor(j/5)+dy;
      if(x<0 || x>=5 || y<0 || y>=4)break;
      const k=x+y*5;
      if(out[k]===0) {out[k]=out[j];out[j]=0;j=k;continue;}
      if(out[j]===out[k]&&!locked.has(k)) {
        out[k]*=2; gain+=out[k]; out[j]=0; locked.add(k);
      }
      break;
    }
  }
  return {board:out,gain,changed:out.some((v,i)=>v!==original[i])};
}
function exercise(T) {
  check('Public interface',()=>{
    for(const key of ['create','slide','move','undo','status']) assert.equal(typeof T[key],'function',key);
  });
  check('Seeded new game and two starting tiles',()=>{
    for (const seed of [0,1,2,2027,123456789,4294967295]) {
      const s = T.create(seed);validateBoard(s.board);
      assert.deepEqual(s,T.create(seed));
      assert.equal(s.score,0);assert.equal(s.turns,0);assert.equal(s.previous,null);
      assert.equal(singles(s.board).length,2);
      assert.ok(singles(s.board).every(v=>v===2||v===4));
      assert.equal(T.status(s.board),'playing');
    }
  });
  check('Starting layouts vary across seeds',()=>{
    const layouts=new Set(Array.from({length:128},(_,i)=>T.create(i).board.join(',')));
    assert.ok(layouts.size>=32,'Only '+layouts.size+' layouts over 128 seeds');
  });
  check('Each tile merges only once',()=>{
    const r=T.slide(board([2,2,4,4,8]),'left');
    assert.deepEqual(r.board,board([4,8,8,0,0]));assert.equal(r.gain,12);
    const t=T.slide(board([2,2,2,2,2]),'right');
    assert.deepEqual(t.board,board([0,0,2,4,4]));assert.equal(t.gain,8);
  });
  check('Horizontal reef isolation',()=>{
    const b=board({5:2,8:2,11:4,13:4});
    assert.deepEqual(T.slide(b,'left').board,board({5:2,8:2,10:4,13:4}));
    assert.deepEqual(T.slide(b,'right').board,board({6:2,9:2,11:4,14:4}));
  });
  check('Vertical reef isolation',()=>{
    const b=board({2:2,17:2});
    for(const dir of ['up','down'])assert.deepEqual(T.slide(b,dir).board,b);
  });
  check('Combined score across separate reef segments',()=>{
    const r=T.slide(board({5:4,6:4,8:4,9:4,13:8,14:8}),'right');
    assert.equal(r.gain,32);assert.deepEqual(r.board,board({6:8,9:8,14:16}));
  });
  check('Cell-by-cell oracle for four directions',()=>{
    let x=1901, cases=0;
    const options=[0,0,0,2,2,4,8,16,32,64];
    for(let i=0;i<384;i++){
      const b=freeze(blank().map(v=>v===-1?v:options[((x=(Math.imul(x,1664525)+1013904223)>>>0)>>>16)%options.length]));
      for(const dir of directions) {
        const actual=T.slide(b,dir), expected=forecast(b,dir);
        try { assert.deepEqual(actual.board,expected.board);assert.equal(actual.gain,expected.gain);assert.equal(actual.changed,expected.changed); }
        catch(e) {throw Error('Case '+i+' '+dir+' input '+b.join(',')+' '+e.message);}
        cases++;
      }
    }
    report.samples.slides=cases;
  });
  const stuck=blank().map((v,i)=>v===-1?v:(i%2?2:4));
  check('A full board can still be playable',()=>{
    assert.equal(T.status(board({...stuck,0:2})),'playing');
  });
  check('No legal moves means loss',()=>{
    assert.equal(T.status(stuck),'lost');
    for(const d of directions){const s=freeze(state(stuck));assert.deepEqual(T.move(s,d),s);}
  });
  check('Target reached takes precedence over loss',()=>{
    for(const value of [2048,4096]) {
      const s=freeze(state({...stuck,0:value}));
      assert.equal(T.status(s.board),'won');
      const open=freeze(state({0:value,4:2}));
      for(const d of directions)assert.deepEqual(T.move(open,d),open);
    }
  });
  check('No-op preserves score, history, turn and RNG',()=>{
    const s=freeze(state({0:2,5:4,10:8}));
    assert.deepEqual(T.move(s,'left'),s);assert.deepEqual(T.undo(s),s);
    const next=freeze(T.move(s,'right'));
    const noOp=freeze({...s,previous:next.previous,score:8,turns:1});
    assert.deepEqual(T.move(noOp,'left'),noOp);
  });
  check('Scoring and one spawn after a move',()=>{
    const s=freeze({...state({0:2,2:2,3:8,4:8}),score:100,turns:16});
    const t=T.move(s,'left');
    assert.equal(t.score,120);assert.equal(t.turns,17);assert.equal(singles(t.board).length,3);
    assert.equal(t.board[0],4);assert.equal(t.board[1],16);validateBoard(t.board);
  });
  check('Undo restores RNG and replay',()=>{
    const s=freeze(T.create(471));
    const dir=directions.find(d=>forecast(s.board,d).changed);
    const moved=freeze(T.move(s,dir));
    const undone=freeze(T.undo(moved));
    assert.deepEqual(undone,s);assert.deepEqual(T.move(undone,dir),moved);
  });
  check('Undo history is limited to one step',()=>{
    const s=T.create(991);
    const one=freeze(T.move(s,directions.find(d=>forecast(s.board,d).changed)));
    const two=freeze(T.move(one,directions.find(d=>forecast(one.board,d).changed)));
    const back=freeze(T.undo(two));
    assert.deepEqual(back.board,one.board);assert.equal(back.score,one.score);
    assert.equal(back.turns,one.turns);assert.equal(back.seed,one.seed);
    assert.deepEqual(T.undo(back),back);
  });
  check('Winning merge can be undone',()=>{
    const s=freeze(state([1024,0,0,0,1024]));
    const win=freeze(T.move(s,'left'));
    assert.equal(win.score,2048);assert.equal(T.status(win.board),'won');assert.deepEqual(T.undo(win),s);
  });
  check('Spawn distribution across 17 empty cells',()=>{
    const n=17000,counts=blank().map(()=>0);
    let seed=42,fours=0;
    for(let i=0;i<n;i++){
      const result=T.move(state({1:2},seed),'left');seed=result.seed;
      const b=result.board;
      assert.equal(b[0],2);assert.equal(singles(b).length,2);
      const ix=b.findIndex((v,k)=>k!==0&&v>0);
      assert.ok(ix!==7&&ix!==12&&(b[ix]===2||b[ix]===4),'Bad spawn '+ix);
      counts[ix]++;if(b[ix]===4)fours++;
    }
    const cells=counts.filter((_,i)=>![0,7,12].includes(i));
    report.samples.spawns={total:n,fours,min:Math.min(...cells),max:Math.max(...cells)};
    assert.ok(Math.abs(fours/n-.1)<.02,'4 frequency '+fours+'/'+n);
    assert.ok(cells.every(n=>n>=800&&n<=1200),'Spawn counts '+cells.join(','));
  });
  check('End-to-end seeded games',()=>{
    let turns=0;
    for(let seed=1;seed<=30;seed++){
      let s=T.create(seed);
      for(let i=0;i<160;i++){
        freeze(s);
        const options=directions.map(d=>({d,...forecast(s.board,d)})).filter(f=>f.changed);
        if(Math.max(...s.board)>=2048){assert.equal(T.status(s.board),'won');break;}
        if(!options.length){assert.equal(T.status(s.board),'lost');break;}
        assert.equal(T.status(s.board),'playing');
        const f=options[(seed*31+i*7)%options.length];
        const next=T.move(s,f.d);validateBoard(next.board);
        assert.equal(next.turns,s.turns+1);assert.equal(next.score,s.score+f.gain);
        const differences=next.board.flatMap((v,k)=>v!==f.board[k]?[k]:[]);
        assert.equal(differences.length,1,'Exactly one spawn required');
        const index=differences[0];
        assert.equal(f.board[index],0);assert.ok([2,4].includes(next.board[index]));
        assert.deepEqual(T.move(s,f.d),next);
        s=next;turns++;
      }
    }
    report.samples.gameTurns=turns;
  });
}
check('Engine loads',()=>{require(modulePath);assert.ok(globalThis.Tide,'globalThis.Tide missing');});
if(!report.failed)exercise(globalThis.Tide);
finish();
