import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker, syncSchedules } from '../src/worker.mjs';

const at = new Date('2026-11-10T09:30:00Z');
const queues = Array.from({length:12}, (_,i)=>`${Math.floor(i/2)+1}.${i%2+1}`);
const index = '<a href="/media/test-schedule">Графік погодинних відключень (ГПВ) на 10 листопада</a><p>09.11.2026 23:06</p>';
const article = rows => '<h1>Графік погодинних відключень (ГПВ) на 10 листопада</h1><p>Години відсутності електропостачання:</p>'+rows.map((q,i)=>`<p>${q} ${String(i).padStart(2,'0')}:00 - ${String(i+1).padStart(2,'0')}:00</p>`).join('');
class KV {
  map = new Map();
  writes = [];
  async get(key){
    const read=k=>this.map.has(k)?JSON.parse(this.map.get(k)):null;
    return Array.isArray(key)?new Map(key.map(k=>[k,read(k)])):read(key);
  }
  async put(key,value){this.map.set(key,value);this.writes.push(key);}
}
const fixture = rows => {
  const calls=[];
  return {calls,fetcher:async url=>{
    calls.push(url);
    return {ok:true,text:async()=>url.endsWith('/media')?index:url.includes('t.me')?'':article(rows)};
  }};
};
const get = async (worker, env, query='') => {
  const res=await worker.fetch(new Request('https://local.test/api/v1/schedule'+query),env);
  return {status:res.status,body:await res.json()};
};

test('all 12 queues share a single article fetch and two daily storage keys',async()=>{
  const env={SCHEDULES:new KV()};
  const {calls,fetcher}=fixture(queues);
  await syncSchedules(env,{at,fetcher});
  const worker=createWorker({now:()=>at});
  for(const [i,q] of queues.entries()){
    const {status,body}=await get(worker,env,'?queue='+q);
    assert.equal(status,200);
    assert.equal(body.queue,q);
    assert.equal(body.kind,'schedule');
    assert.equal(body.outages[0].start,String(i).padStart(2,'0')+':00');
  }
  assert.equal((await get(worker,env)).body.queue,'1.1');
  assert.equal(calls.filter(x=>x.endsWith('/media/test-schedule')).length,1);
  assert.equal(env.SCHEDULES.writes.filter(x=>x.startsWith('schedule:')).length,2);
});

test('unknown queue is rejected; a missing queue does not inherit another queue schedule',async()=>{
  const env={SCHEDULES:new KV()};
  await syncSchedules(env,{at,fetcher:fixture(['1.1']).fetcher});
  const worker=createWorker({now:()=>at});
  assert.equal((await get(worker,env,'?queue=7.1')).status,400);
  const missing=(await get(worker,env,'?queue=6.2')).body;
  assert.equal(missing.queue,'6.2');
  assert.equal(missing.state,'unknown');
  assert.equal(missing.outages,null);
});

test('stale queue returns unknown rather than a previous interval',async()=>{
  const env={SCHEDULES:new KV()};
  await syncSchedules(env,{at,fetcher:fixture(queues).fetcher});
  const worker=createWorker({now:()=>new Date(at.getTime()+21*60*1000)});
  const body=(await get(worker,env,'?queue=6.2')).body;
  assert.equal(body.state,'unknown');
  assert.equal(body.reason,'stale');
});

test('queue comparison reads once and leaves missing or stale rows unverified',async()=>{
  const env={SCHEDULES:new KV()};
  await syncSchedules(env,{at,fetcher:fixture(queues.slice(0,11)).fetcher});
  let reads=0;
  const read=env.SCHEDULES.get.bind(env.SCHEDULES);
  env.SCHEDULES.get=key=>{reads++;return read(key);};
  const {status,body}=await get(createWorker({now:()=>at}),env,'?queue=all');
  assert.equal(status,200);
  assert.equal(reads,1);
  assert.equal(body.date,'2026-11-10');
  assert.deepEqual(Object.keys(body.queues),queues);
  assert.deepEqual(body.queues['2.1'],[{start:'02:00',end:'03:00'}]);
  assert.equal(body.queues['6.2'],null);
  const stale=createWorker({now:()=>new Date(at.getTime()+21*60*1000)});
  const result=await get(stale,env,'?queue=all');
  assert.ok(Object.values(result.body.queues).every(row=>row===null));
});
