import test from 'node:test';
import assert from 'node:assert/strict';
import { budeSource, gpvSource, collectVinnytsia } from '../src/vinnytsia.mjs';
import { operators, QUEUES } from '../src/operators.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { createWorker } from '../src/worker.mjs';

const at=new Date('2026-12-26T16:00:00Z');
const dates=['2026-12-26','2026-12-27'];
const stamp=m=>new Date(+at+m*60000).toISOString();
const operator=operators.find(o=>o.id==='vinnytsia');

function payload(data) {
  const pool=[];
  function pack(value) {
    const i=pool.length;
    pool.push(null);
    pool[i]=Array.isArray(value) ? value.map(pack)
      : value && typeof value==='object' ? Object.fromEntries(Object.entries(value).map(([k,v])=>[k,pack(v)]))
      : value;
    return i;
  }
  pack({data:['ShallowReactive',{'out-vinnytska':data}]});
  pool[pool[0].data][0]='ShallowReactive';
  return JSON.stringify(pool);
}

function fixture() {
  const q=Object.fromEntries(QUEUES.map(queue=>[queue,'1'.repeat(46)+'00']));
  const a={slug:'vinnytska',ok:true,queues:QUEUES,fetchedAt:stamp(-3),
    days:[{date:dates[0],status:'schedule',q},{date:dates[1],status:'not_published',q:{}}]};
  const start=Date.parse('2026-12-26T00:00:00+02:00');
  const b={dates,region:{slug:'vinnytsia',operator:'Вінницяобленерго',covered:true,
    health:{status:'ok',stale:false,succeededAt:stamp(-5),attemptedAt:stamp(-5)}},
    groups:QUEUES.map(group=>({group,days:[
      {date:dates[0],status:'scheduled',length:1440,start,end:start+86400000,minutesOff:60,
        intervals:[[1380,1440,'off']],events:[[start+1380*60000,start+86400000,'off']]},
      {date:dates[1],status:'unknown',intervals:[],events:[]}
    ]}))};
  const fetcher=async url=>{
    if (url===budeSource+'/_payload.json') return new Response(payload(a));
    assert.equal(url,gpvSource);
    return new Response('<script data-page="app" type="application/json">'+JSON.stringify({component:'Region',props:b})+'</script>');
  };
  return {a,b,fetcher,collect:()=>collectVinnytsia({at,dates,fetcher})};
}

test('sync keeps valid independent copies without overriding the strict collector',async()=>{
  const {fetcher,a,b,collect}=fixture();
  a.days[0].q['1.1']='1'.repeat(48);
  a.days[0].q['1.2']='1'.repeat(47);
  b.region.health={status:'error',reason:'blocked',attemptedAt:stamp(-3),succeededAt:stamp(-41),stale:true};
  await assert.rejects(collect);
  let copies;
  const onSources=tables=>{copies=tables[dates[0]];};
  await assert.rejects(collectVinnytsia({dates,at,fetcher,onSources}));
  assert.equal(Object.keys(copies[0].queues).length,11);
  assert.deepEqual(copies[0].queues['1.1'],[]);
  assert.ok(copies[1].stale && copies[1].checkedAt===stamp(-41));
  await assert.rejects(collectVinnytsia({dates,at,onSources,fetcher:url=>url===gpvSource?Promise.reject(Error('offline')):fetcher(url)}));
  assert.deepEqual(copies.map(c=>c.sourceKind),['bude']);
});

test('one failed site preserves the other on the web without promoting it in legacy responses',async()=>{
  const {fetcher}=fixture();
  const kv=new Map();
  const env={SCHEDULES:{
    get:async key=>Array.isArray(key)?new Map(key.map(k=>[k,kv.get(k)])):kv.get(key),
    put:async(k,v)=>kv.set(k,JSON.parse(v))
  }};
  const worker=createWorker({operators:[operator],now:()=>at});
  async function get(queue,web=true,date=dates[0]) {
    const url='https://local.test/api/v2/schedule?operator=vinnytsia&queue='+queue+'&date='+date;
    const response=await worker.fetch(new Request(url,{headers:web?{'X-LightFlow-Sources':'1'}:{}}),env);
    assert.equal(response.status,200);
    return response.json();
  }
  let calls=0;
  await syncOperators(env,{operators:[operator],at,fetcher:async url=>{
    calls++;
    return url===gpvSource?new Response(null,{status:503}):fetcher(url);
  }});
  assert.equal(calls,2);
  assert.equal((await get('1.1',false)).kind,'unknown');
  const overview=await get('all');
  assert.equal(overview.sharedSource.trust,'single');
  assert.equal(overview.sharedSource.checkedAt,stamp(-3));
  assert.equal((await get('1.1')).choices[0].sourceUrl,budeSource);
  assert.equal((await get('1.1',true,dates[1])).reason,'not_published');
  await syncOperators(env,{operators:[operator],at,fetcher:async()=>new Response(null,{status:503})});
  const last=(await get('1.1')).choices[0];
  assert.equal(last.trust,'stale');
  assert.equal(last.checkedAt,stamp(-3));
  assert.equal(last.expiresAt,null);
  assert.equal((await get('1.1',true,dates[1])).kind,'unknown');
});

test('Vinnytsia compares the entire day, preserving midnight and the older check time',async()=>{
  const rows=await fixture().collect();
  assert.equal(rows.length,24);
  for (const row of rows) {
    assert.equal(row.checkedAt,stamp(-5));
    assert.equal(row.sourceUrl,budeSource);
    if (row.date===dates[0]) assert.deepEqual(row.outages,[{start:'23:00',end:'24:00'}]);
    else assert.equal(row.reason,'not_published');
  }
});

test('missing or conflicting queues, invalid events and overlapping intervals are isolated',async()=>{
  const {a,b,collect}=fixture();
  a.days[0].q['1.1']='0'+'1'.repeat(45)+'00';
  a.days[0].q['1.2']='1'.repeat(48);
  b.groups.splice(1,1);
  b.groups[1].days[0].events[0][0]++;
  const overlap=b.groups[2].days[0];
  overlap.intervals.push(...overlap.intervals);
  overlap.events.push(...overlap.events);
  overlap.minutesOff=120;
  const rows=await collect();
  assert.deepEqual(rows.slice(0,4).map(row=>row.reason),Array(4).fill('invalid_data'));
  assert.ok(rows.slice(4,12).every(row=>row.kind==='schedule'));
});

test('wrong region, dates, stale checks, future checks or a failed refresh invalidate the copy',async()=>{
  for (const change of [
    ({a})=>a.slug='other', ({b})=>b.region.slug='other',
    ({a})=>a.days.pop(), ({b})=>b.groups[0].days[0].date=dates[1],
    ({a})=>a.fetchedAt=stamp(-20), ({a})=>a.fetchedAt=stamp(1),
    ({b})=>b.region.health.stale=true, ({b})=>b.region.health.attemptedAt=stamp(-1),
    ({b})=>b.region.health.attemptedAt=b.region.health.succeededAt=stamp(-20)
  ]) {
    const data=fixture();
    change(data);
    await assert.rejects(data.collect);
  }
});

test('v2 withdraws a mismatch at the same timestamp and expires at exactly 20 minutes',async()=>{
  const {a,fetcher}=fixture();
  const kv=new Map();
  const env={SCHEDULES:{
    get:async k=>Array.isArray(k)?new Map(k.map(key=>[key,kv.get(key)])):kv.get(k),
    put:async(k,v)=>kv.set(k,JSON.parse(v))
  }};
  const sync=m=>syncOperators(env,{operators:[operator],at:new Date(stamp(m)),fetcher});
  async function view(queue,m=0,web=false) {
    const worker=createWorker({operators:[operator],now:()=>new Date(stamp(m))});
    const url='https://local.test/api/v2/schedule?operator=vinnytsia&queue='+queue+'&date='+dates[0];
    return (await worker.fetch(new Request(url,{headers:web?{'X-LightFlow-Sources':'1'}:{}}),env)).json();
  }
  await sync(0);
  assert.equal((await view('1.1',0,true)).choices[0].trust,'matched');
  const all=await view('all');
  assert.equal(all.checkedAt,stamp(-5));
  assert.equal(all.sourceUrl,budeSource);
  assert.equal(all.expiresAt,stamp(15));
  const q=a.days[0].q;
  q['1.2']='1'.repeat(48);
  await sync(2);
  assert.equal((await view('1.2',2)).reason,'new_revision_not_verified');
  assert.equal((await view('all',2)).queues['1.2'],null);
  assert.equal((await view('all',2,true)).trust['1.2'],'conflict');
  const conflict=await view('1.2',2,true);
  assert.deepEqual(conflict.choices.map(c=>c.sourceKind),['bude','gpv']);
  assert.deepEqual(conflict.choices[0].outages,[]);
  assert.deepEqual(conflict.choices[1].outages,[{start:'23:00',end:'24:00'}]);
  q['1.2']=q['1.1'];
  await sync(3);
  assert.equal((await view('1.2',14)).kind,'schedule');
  assert.equal((await view('1.2',15)).reason,'stale');
  assert.equal((await view('all',15)).queues['1.2'],null);
  assert.equal((await view('1.2',15,true)).choices[0].trust,'single');
  assert.equal((await view('1.2',17,true)).choices[0].trust,'stale');
});
