import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../src/worker.mjs';
import { catalog } from '../web-data/ukraine.mjs';
import { sources, operators, QUEUES } from '../src/operators.mjs';
import { CHECKS, dayKey, syncOperators } from '../src/operator-sync.mjs';

const time = new Date('2026-12-20T09:30:00Z');
const date = '2026-12-20', next = '2026-12-21';
const later = m => new Date(+time+m*60_000);
const url = (operator,queue='1.1',day=date) =>
  '/api/v2/schedule?operator='+operator+'&queue='+queue+'&date='+day;

class Store {
  map = new Map();
  writes = [];
  async get(key) {
    const read = k => this.map.has(k) ? JSON.parse(this.map.get(k)) : null;
    return Array.isArray(key) ? new Map(key.map(k=>[k,read(k)])) : read(key);
  }
  async put(key,value) { this.writes.push(key); this.map.set(key,value); }
}
function fixture(id, start, queue) {
  const source = 'https://'+id+'.example/';
  return {id, name:'Оператор '+id, regions:['UA35'], queues:['1.1',queue], source,
    links:[source], collect:async ({dates}) => dates.map((day,i)=>({
      operator:id, kind:'schedule', date:day, queue:'1.1', sourceUrl:source+day,
      outages:[{start:i?'02:00':start, end:i?'03:30':'17:00'}]
    }))};
}
function setup() {
  const env={SCHEDULES:new Store()};
  const a=fixture('north','11:00','2.3'), b=fixture('south','15:15','B');
  const list=[a,b];
  const sync=at=>syncOperators(env,{at,operators:list});
  const get=async (path,at=time)=>{
    const worker=createWorker({now:()=>at,operators:list,fetcher:()=>assert.fail('GET reached a source')});
    const res=await worker.fetch(new Request('https://local.test'+path),env);
    return {status:res.status,data:await res.json()};
  };
  return {env,a,b,get,sync};
}

test('all regions have an explicit source status, only verified adapters are live',()=>{
  const regions=Object.keys(JSON.parse(catalog).regions);
  const ids=new Set();
  for(const row of sources.operators) {
    assert.match(row.id,/^[a-z][a-z0-9-]+$/);
    assert.ok(!ids.has(row.id));
    ids.add(row.id);
    assert.ok(row.name && row.territory && row.status && row.reuse && row.schedule && row.addresses);
    assert.ok(row.regions.every(r=>regions.includes(r)));
    assert.match(row.url,/^https:\/\//);
    assert.ok('validity' in row);
  }
  assert.deepEqual(new Set([...sources.operators.flatMap(r=>r.regions),...sources.uncovered]),new Set(regions));
  assert.ok(sources.operators.filter(r=>r.regions.includes('UA12')).length>=2);
  assert.equal(sources.operators.filter(r=>r.status==='active').length,operators.length);
  assert.deepEqual(operators.map(o=>o.id).sort(),['atomservice','cek','cherkasy','chernihiv','chernivtsi','dtek-dnipro','dtek-kyiv','dtek-kyiv-region','dtek-odesa','kharkiv','khmelnytskyi','kirovohrad','lviv','mykolaiv','poltava','prykarpattia','rivne','sumy','ternopil','vinnytsia','volyn','zakarpattia','zaporizhzhia','zhytomyr']);
  assert.equal(operators.find(o=>o.id==='cherkasy').directory.asOf,'2026-12-16');
});

test('v2 scopes each day, source, next change and list of queues even for identical 1.1 labels',async()=>{
  const {get,sync}=setup();
  await sync(time);
  for (const [id,state,change,extra] of [['north','scheduled_off','17:00','2.3'],['south','scheduled_on','15:15','B']]) {
    const {status,data}=await get(url(id));
    assert.equal(status,200);
    assert.equal(data.operator,id);
    assert.equal(data.operatorName,'Оператор '+id);
    assert.equal(data.sourceUrl,'https://'+id+'.example/'+date);
    assert.equal(data.state,state);
    assert.equal(data.nextChangeLocal,change);
    assert.equal(data.expiresAt,later(20).toISOString());
    const other=(await get(url(id,'1.1',next))).data;
    assert.equal(other.state,'future_schedule');
    assert.equal(other.outages[0].start,'02:00');
    assert.equal(other.nextChangeLocal,null);
    const all=(await get(url(id,'all'))).data;
    assert.equal(all.operator,id);
    assert.deepEqual(Object.keys(all.queues),['1.1',extra]);
    assert.equal(all.queues[extra],null);
    assert.deepEqual(all.queues['1.1'],data.outages);
    assert.equal((await get(url(id,extra))).data.outages,null);
  }
});

test('unknown or inactive operators, duplicates, implicit dates and foreign queues never fall back',async()=>{
  const {get}=setup();
  for(const [path,status] of [[url('unknown'),404],[url('kirovohrad'),404],[url('north','B'),400],
    [url('north')+'&operator=south',400],[url('north')+'&queue=all',400],[url('north')+'&date='+next,400],
    [url('north','1.1','2026-12-22'),400],[url('north').split('&date')[0],400],
    [url('north').replace('queue=1.1&',''),400],['/api/v2/schedule',400]]) {
    const result=await get(path);
    assert.equal(result.status,status,path);
    assert.ok(result.data.error);
  }
});

test('unchanged intervals share one freshness write, an outage only ages the affected operator',async()=>{
  const {sync,env,a,get}=setup();
  await sync(time);
  const kv=env.SCHEDULES;
  kv.writes=[];
  await sync(later(16));
  assert.equal(kv.writes.length,1);
  assert.equal((await get(url('north'),later(25))).data.checkedAt,later(16).toISOString());
  a.collect=async()=>{throw Error('offline')};
  await sync(later(32));
  assert.equal((await get(url('north'),later(33))).data.checkedAt,later(16).toISOString());
  const stale=(await get(url('north'),later(37))).data;
  assert.equal(stale.reason,'stale');
  assert.equal(stale.periods,null);
  assert.equal(stale.nextChangeLocal,null);
  assert.equal((await get(url('south'),later(37))).data.state,'scheduled_on');
});

test('pending changes use only receipts until publication, withdrawal or suspension',async()=>{
  const {sync,env,a,get}=setup();
  const collect=a.collect;
  const kv=env.SCHEDULES, key=dayKey(a.id,date);
  const pending=async()=>a.queues.map(queue=>({operator:a.id,queue,date,kind:'unknown',
    reason:'not_published',sourceUrl:a.source,sourceKind:'official_table'}));
  a.collect=pending;
  await sync(time);
  const original=await kv.get(key);
  kv.writes=[];
  for (let n=1;n<=20;n++) {
    a.collect=n%2?async()=>a.queues.map(queue=>({date,queue,kind:'unknown',reason:'source_unavailable'})):pending;
    await sync(later(n*4));
    const row=(await get(url(a.id),later(n*4))).data;
    assert.equal(row.reason,n%2?'source_unavailable':'not_published');
    assert.equal(row.sourceUrl,n%2?null:a.source);
    assert.equal(row.checkedAt,later(n*4).toISOString());
  }
  assert.deepEqual(kv.writes,Array(20).fill(CHECKS));
  assert.deepEqual(await kv.get(key),original);
  const delayed=kv.map.get(CHECKS);
  a.collect=collect;
  await sync(later(84));
  assert.ok(kv.writes.includes(key));
  assert.ok(kv.writes.some(k=>k.startsWith('version:v2:north:')));
  assert.equal((await kv.get(key)).byQueue['1.1'].revision,22);
  assert.ok(!(await kv.get(CHECKS))[key].pending);
  const current=kv.map.get(CHECKS);
  kv.map.set(CHECKS,delayed);
  assert.equal((await get(url(a.id),later(84))).data.kind,'schedule');
  kv.map.set(CHECKS,current);
  a.collect=pending;
  kv.writes=[];
  await sync(later(88));
  assert.ok(kv.writes.includes(key));
  assert.equal((await get(url(a.id),later(88))).data.reason,'not_published');
  a.collect=async()=>a.queues.map(queue=>({operator:a.id,date,queue,kind:'suspended',sourceUrl:a.source}));
  kv.writes=[];
  await sync(later(92));
  assert.ok(kv.writes.includes(key));
  assert.equal((await get(url(a.id),later(92))).data.reason,'suspended');
});

test('a verified suspension, an empty day and no publication are distinct',async()=>{
  const {sync,get,a}=setup();
  const collect=a.collect;
  a.collect=async opt=>{
    const [today,tomorrow]=await collect(opt);
    return [{...today,kind:'suspended',outages:undefined},{...tomorrow,outages:[]}];
  };
  await sync(time);
  const paused=(await get(url('north'))).data;
  assert.equal(paused.reason,'suspended');
  assert.equal(paused.nextChangeLocal,null);
  assert.equal((await get(url('north','2.3'))).data.reason,'not_published');
  assert.deepEqual((await get(url('north','1.1',next))).data.outages,[]);
  assert.equal((await get(url('north','all'))).data.reasons['1.1'],'suspended');
});

test('a damaged new revision or forged source cannot inherit a healthy day or refresh an old one',async()=>{
  for (const patch of [{operator:'south'},{sourceUrl:'https://north.example.invalid/gpv'},
    {outages:[{start:'25:00',end:'00:00'}]},{outages:null}]) {
    const {sync,get,a}=setup();
    await sync(time);
    const collect=a.collect;
    a.collect=async opt=>{const [first,second]=await collect(opt);return [{...first,...patch},second]};
    await sync(later(4));
    assert.equal((await get(url('north'),later(4))).data.outages,null);
    assert.equal((await get(url('north','1.1',next),later(4))).data.state,'future_schedule');
    assert.equal((await get(url('south'),later(4))).data.state,'scheduled_on');
  }
});
test('one slow source leaves two slots for all remaining operators',async()=>{
  const env={SCHEDULES:new Store()};
  const slow=Promise.withResolvers();
  let active=0,peak=0;
  const started=[];
  const list=Array.from({length:12},(_,i)=>{
    const op=fixture('slow-'+i,'10:00','2.3');
    const collect=op.collect;
    return {...op,async collect(options){
      started.push(i);
      peak=Math.max(peak,++active);
      if (i===0) await slow.promise;
      const rows=await collect(options);
      active--;
      return rows;
    }};
  });
  const sync=syncOperators(env,{at:time,operators:list});
  await new Promise(resolve=>setImmediate(resolve));
  const beforeRelease=started.slice();
  slow.resolve();
  await sync;
  assert.deepEqual(beforeRelease,list.map((_,i)=>i));
  assert.equal(peak,3);
  assert.equal(started.length,12);
});

test('daily sync models bounded requests, KV writes and freshness without live traffic',async()=>{
  const {simulate}=await import('../scripts/simulate-operators.mjs');
  const pair=await simulate(2);
  assert.equal(pair.ticks,360);
  assert.equal(pair.checks,360);
  assert.equal(pair.requests,2*4*360);
  assert.equal(pair.schedules,6);
  assert.equal(pair.history,6);
  assert.equal(pair.maxAgeMinutes,4);
  const current=await simulate(operators.length,operators);
  assert.equal(current.maxAgeMinutes,8);
  assert.equal(current.monitor,0);
  assert.equal(current.writes,current.checks+current.schedules+current.history);
  assert.equal(current.requests,180*operators.reduce((sum,op)=>sum+(op.maxRequests??4),0));
  assert.ok(current.peakRequests<=48);
  assert.ok(current.writes+32<1000);
  const mixed=await simulate(24,[{maxRequests:8}]);
  assert.ok(mixed.peakRequests<=48);
  assert.equal(mixed.maxAgeMinutes,12);
  const expanded=await simulate(30);
  assert.ok(expanded.writes<1000);
  assert.equal(expanded.maxAgeMinutes,12);
  assert.equal(expanded.peakRequests,40);
  assert.equal(expanded.schedules,30*3);
});
test('a one-request adapter cannot spend the budget of another operator',async()=>{
  let count=0;
  const limited={...fixture('limited','10:00','2.3'),maxRequests:1,async collect({fetcher}){
    await fetcher('https://limited.example/');
    await fetcher('https://limited.example/');
    return [];
  }};
  const reports=await syncOperators({SCHEDULES:new Store()},{at:time,operators:[limited],fetcher:()=>count++});
  assert.equal(count,1);
  assert.equal(reports.limited[0].outcome,'source_error');
});
test('a delayed KV replica cannot refresh superseded intervals',async()=>{
  const {a,sync,env,get}=setup();
  await sync(time);
  const kv=env.SCHEDULES;
  const key=[...kv.map.keys()].find(k=>k.startsWith('schedule:') && k.endsWith('north:'+date));
  const before=kv.map.get(key);
  const collect=a.collect;
  a.collect=async opt=>{
    const [first,second]=await collect(opt);
    return [{...first,outages:[]},second];
  };
  await sync(later(4));
  assert.deepEqual((await get(url('north'),later(5))).data.outages,[]);
  kv.map.set(key,before);
  assert.equal((await get(url('north'),later(6))).data.outages,null);
  assert.equal((await get(url('south'),later(6))).data.state,'scheduled_on');
});

test('re-checking one queue cannot extend another queue or an unverified tomorrow',async()=>{
  const {a,sync,get}=setup();
  const collect=a.collect;
  a.collect=async opt=>{
    const [first,second]=await collect(opt);
    return [first,{...first,queue:'2.3'},second];
  };
  await sync(time);
  a.collect=async opt=>[(await collect(opt))[0]];
  await sync(later(16));
  assert.equal((await get(url('north'),later(22))).data.kind,'schedule');
  assert.equal((await get(url('north','2.3'),later(22))).data.reason,'stale');
  assert.equal((await get(url('north','1.1',next),later(22))).data.reason,'stale');
});

test('a failed first fetch reports an unavailable source without inventing intervals',async()=>{
  const {a,sync,get}=setup();
  a.collect=async()=>{throw Error('network')};
  await sync(time);
  assert.equal((await get(url('north'))).data.reason,'source_unavailable');
  assert.equal((await get(url('south'))).data.kind,'schedule');
});

test('v1 and v2 share every Cherkasy interval and check time without changing the mobile schema',async()=>{
  const env={SCHEDULES:new Store()};
  const index='<a href="/media/gpv">Графік погодинних відключень (ГПВ) на 20 грудня</a><p>19.12.2026 20:00</p>';
  const body='<h1>Графік погодинних відключень (ГПВ) на 20 грудня</h1><p>Години відсутності електропостачання:</p>'+
    QUEUES.map(q=>'<p>'+q+' 08:00 - 11:00</p>').join('');
  const fetcher=async url=>new Response(url.endsWith('/media')?index:url.endsWith('/gpv')?body:'');
  await syncOperators(env,{operators:operators.filter(o=>o.id==='cherkasy'),fetcher,at:time});
  env.SCHEDULES.writes=[];
  await syncOperators(env,{operators:operators.filter(o=>o.id==='cherkasy'),fetcher,at:later(16)});
  assert.equal(env.SCHEDULES.writes.length,1);
  const worker=createWorker({now:()=>later(22)});
  const read=async path=>(await worker.fetch(new Request('https://local.test'+path),env)).json();
  for (const q of QUEUES) {
    const v1=await read('/api/v1/schedule?queue='+q), v2=await read(url('cherkasy',q));
    assert.ok(!('operator' in v1 || 'expiresAt' in v1));
    assert.equal(v1.checkedAt,later(16).toISOString());
    assert.equal(v1.checkedAt,v2.checkedAt);
    assert.equal(v1.nextChangeLocal,'24:00');
    assert.equal(v2.nextChangeLocal,null);
    assert.equal(v2.kind,'schedule');
    assert.deepEqual(v2.periods,v1.periods);
  }
});
test('address data is isolated by operator even when the same place code is requested',async()=>{
  const code='UA71080490010015879';
  const worker=createWorker();
  const res=await worker.fetch(new Request('https://local.test/ukraine/addresses/'+code+'?operator=kirovohrad'),{});
  assert.equal(res.status,404);
});

test('a portal link cannot move collection to another port or outside the provider route',async()=>{
  const seen=[];
  const redirects=[];
  const fetcher=async (url,options)=>{
    redirects.push(options.redirect);
    seen.push(url);
    return new Response('<a href="https://www.cherkasyoblenergo.com:8443/media/gpv">Графік погодинних відключень (ГПВ) на 20 грудня</a><p>19.12.2026 20:00</p>');
  };
  await syncOperators({SCHEDULES:new Store()},{at:time,fetcher,operators:operators.filter(o=>o.id==='cherkasy')});
  assert.deepEqual(redirects,['manual','manual']);
  assert.ok(seen.every(url=>['https://www.cherkasyoblenergo.com/media','https://t.me/s/pat_cherkasyoblenergo'].includes(url)));
});
