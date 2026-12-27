import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from '../src/worker.mjs';
import {CHECKS,syncOperators} from '../src/operator-sync.mjs';

function setup(){
  let now=new Date('2026-12-27T08:00:00Z');
  const kv=new Map(),cache=new Map(),reads=[];
  const get=k=>structuredClone(kv.get(k));
  const env={SCHEDULES:{put:async(k,v)=>kv.set(k,JSON.parse(v)),get:async k=>{
    if (!Array.isArray(k)) return get(k);
    reads.push(k);
    return new Map(k.map(key=>[key,get(key)]));
  }}};
  const operators=['east','west'].map(id=>({id,name:id,queues:['1','2'],links:['https://'+id+'.example/'],
    collect:async({dates})=>dates.flatMap(date=>['1','2'].map(queue=>({
      date,queue,operator:id,kind:'schedule',sourceKind:'official_table',sourceUrl:'https://'+id+'.example/',
      outages:queue==='1'?[{start:'10:01',end:'11:00'}]:[],possible:[{start:'12:00',end:'13:00'}]
    })))
  }));
  const worker=createWorker({operators,now:()=>now,cache:{
    match:async key=>cache.get(key)?.clone(),put:async(k,v)=>cache.set(k,v)
  }});
  const read=async(op='east',queue='1',date='2026-12-27')=>{
    const url='https://test/api/v2/days?operator='+op+'&queue='+queue+'&date='+date;
    const r=await worker.fetch(new Request(url),env);
    return r.ok?r.json():r.status;
  };
  return {cache,reads,read,kv,sync:()=>syncOperators(env,{operators,at:now}),advance:m=>now=new Date(+now+60000*m)};
}
test('mobile reads two dates in one batch, sharing raw data across queues without sharing states',async()=>{
  const {sync,reads,cache,read,advance}=setup();
  await sync();
  const {days}=await read();
  assert.deepEqual(days.map(d=>d.date),['2026-12-27','2026-12-28']);
  assert.equal(days[0].choices[0].state,'scheduled_on');
  assert.equal(days[1].choices[0].state,'future_schedule');
  advance(1);
  assert.equal((await read()).days[0].choices[0].state,'scheduled_off');
  assert.deepEqual((await read('east','2')).days[0].choices[0].outages,[]);
  assert.equal((await read('east','all')).days[0].alerts['2'][0].state,'possible_off');
  assert.equal(reads.length,1);
  assert.equal(reads[0].length,3);
  assert.equal([...cache.values()][0].headers.get('Cache-Control'),'public, max-age=120');
  assert.equal((await read('west')).days[0].operator,'west');
  assert.equal(cache.size,2);
  advance(20);
  const stale=(await read()).days;
  assert.equal(stale[0].choices[0].trust,'stale');
  assert.equal(stale[1].reason,'stale');
});
test('mobile rejects foreign queues and dates, and never caches incomplete KV replicas',async()=>{
  const {read,reads,sync,cache,kv}=setup();
  assert.equal(await read('unknown'),404);
  assert.equal(await read('east','1.1'),400);
  assert.equal(await read('east','1','2026-12-28'),400);
  assert.equal(await read('east','1&queue=2'),400);
  assert.equal(reads.length,0);
  await sync();
  kv.delete(CHECKS);
  await read();
  assert.equal(cache.size,0);
});

test('mobile falls back to KV on edge failures and shares a warm cache across a burst',async()=>{
  const {sync,reads,cache,read}=setup();
  await sync();
  await read();
  const burst=await Promise.all(Array.from({length:100},(_,i)=>read('east',String(i%2+1))));
  assert.ok(burst.every((r,i)=>r.days[0].choices[0].outages.length===1-i%2));
  assert.equal(reads.length,1);
  cache.get=cache.set=()=>{throw new Error('edge unavailable')};
  assert.equal((await read()).days[0].choices[0].trust,'official');
  assert.equal(reads.length,2);
});
