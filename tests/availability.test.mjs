import test from 'node:test';
import assert from 'node:assert/strict';
import { operators, QUEUES } from '../src/operators.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { createWorker } from '../src/worker.mjs';
import { payload } from './nuxt-fixture.mjs';

const dates=['2026-12-27','2026-12-28'];
const at=new Date('2026-12-27T08:00:00Z');
const stamp=m=>new Date(+at+m*60000).toISOString();
const zp=operators.find(o=>o.id==='zaporizhzhia');
const poltava=operators.find(o=>o.id==='poltava');
const region=operators.find(o=>o.id==='dtek-kyiv-region');
const blocked=()=>new Response(null,{status:403});

function runtime(op) {
  const map=new Map();
  const env={SCHEDULES:{
    async get(k){return Array.isArray(k)?new Map(k.map(id=>[id,map.get(id)])):map.get(k);},
    async put(k,v){map.set(k,JSON.parse(v));}
  }};
  const active=[op];
  const get=async (path,m)=>{
    const worker=createWorker({operators:active,now:()=>new Date(stamp(m))});
    return (await worker.fetch(new Request('https://local.test'+path,{headers:{'X-LightFlow-Sources':'1'}}),env)).json();
  };
  return {
    sync:(m,fetcher)=>syncOperators(env,{operators:active,at:new Date(stamp(m)),fetcher}),
    health:m=>get('/health',m),
    read:(queue,m=0)=>get('/api/v2/schedule?operator='+op.id+'&date='+dates[0]+'&queue='+queue,m)
  };
}

function zapCopy(m) {
  const q=Object.fromEntries(QUEUES.map(queue=>[queue,'1'.repeat(48)]));
  q['4.1']='1'.repeat(24)+'0'.repeat(10)+'1'.repeat(14);
  return async url=>url===zp.source?blocked():new Response(payload({
    slug:'zaporizka',ok:true,queues:QUEUES,fetchedAt:stamp(m),
    days:[{date:dates[0],status:'schedule',q},{date:dates[1],status:'not_published',q:{}}]
  }));
}

test('only listed Zaporizhzhia intervals are shown, with the original clock and no empty schedules',async()=>{
  const app=runtime(zp);
  await app.sync(0,zapCopy(-4));
  const [choice]=(await app.read('4.1')).choices;
  assert.equal(choice.trust,'single');
  assert.equal(choice.checkedAt,stamp(-4));
  assert.deepEqual(choice.outages,[{start:'12:00',end:'17:00'}]);
  assert.equal((await app.read('1.1')).reason,'new_revision_not_verified');
  assert.equal((await app.read('4.1',16)).choices[0].trust,'stale');
  for (const m of [-20,1]) await assert.rejects(zp.collect({at,dates,fetcher:zapCopy(m)}));
});

test('health distinguishes missing dates, retained schedules, repeated errors, recovery and missed cron',async t=>{
  t.mock.method(console,'error',()=>{});
  const app=runtime(zp);
  await app.sync(0,zapCopy(-1));
  const days=(await app.health(1)).networks[zp.id];
  assert.equal(days[dates[0]].fresh,1);
  assert.equal(days[dates[0]].reason,'partial');
  assert.equal(days[dates[1]].reason,'not_published');
  assert.equal(days[dates[1]].failures,0);
  await app.sync(8,blocked);
  assert.deepEqual((await app.health(8)).alerts,[]);
  await app.sync(16,blocked);
  const status=await app.health(20);
  assert.equal(status.alerts.length,2);
  const today=status.networks[zp.id][dates[0]];
  assert.equal(today.failures,2);
  assert.equal(today.httpStatus,403);
  assert.equal(today.reason,'source_http_error');
  assert.equal(today.sources[0].ageMinutes,21);
  assert.equal(today.stale,1);
  assert.equal(today.fresh,0);
  await app.sync(24,zapCopy(23));
  assert.deepEqual((await app.health(24)).alerts,[]);
  assert.equal((await app.health(40)).alerts[0].reason,'sync_overdue');
});

test('one GPV download covers both Poltava dates and preserves switching separately',async t=>{
  t.mock.method(console,'warn',()=>{});
  const app=runtime(poltava),start=Date.parse(dates[0]+'T00:00:00+02:00');
  const day={date:dates[0],status:'scheduled',length:1440,start,end:start+86400000,
    publishedAt:stamp(-8),changedAt:stamp(-6),minutesOff:90,intervals:[[0,60,'off'],[60,90,'maybe']],
    events:[[start,start+3600000,'off'],[start+3600000,start+5400000,'maybe']]};
  const props={dates,region:{slug:'poltava',operator:'Полтаваобленерго',covered:true,
    health:{status:'ok',stale:false,succeededAt:stamp(-2),attemptedAt:stamp(-2)}},
    groups:QUEUES.map(group=>({group,days:[day,{date:dates[1],status:'unknown',intervals:[],events:[]}]}))};
  let calls=0;
  const fetcher=async url=>{
    calls++;
    return url===poltava.backupSources.gpv?new Response('<script data-page="app" type="application/json">'+
      JSON.stringify({component:'Region',props})+'</script>'):blocked();
  };
  await app.sync(0,fetcher);
  assert.equal(calls,5);
  const overview=await app.read('all');
  assert.equal(overview.sharedSource.name,'ГПВ-UA');
  assert.deepEqual(overview.queues['1.1'],[{start:'00:00',end:'01:00'}]);
  assert.equal(overview.alerts['1.1'][0].state,'switching');
  assert.equal((await app.read('1.1')).choices[0].expiresAt,stamp(18));
  day.events[1][2]='off';
  assert.ok((await poltava.collect({at,dates,fetcher})).every(r=>r.kind==='unknown'));
});

test('Kyiv region compares both copies, separates conflicts and respects emergency notices',async t=>{
  t.mock.method(console,'error',()=>{});
  const app=runtime(region);
  const start=Date.parse(dates[0]+'T00:00:00+02:00');
  const q=Object.fromEntries(QUEUES.map(queue=>[queue,'00'+'1'.repeat(46)]));
  const props={dates,region:{slug:'kyiv-region',operator:'ДТЕК Київські регіональні електромережі',covered:true,
    health:{status:'ok',stale:false,succeededAt:stamp(-3),attemptedAt:stamp(-3)}},
    groups:QUEUES.map(group=>({group,days:[
      {date:dates[0],status:'scheduled',length:1440,start,end:start+86400000,minutesOff:60,
        intervals:[[0,60,'off']],events:[[start,start+3600000,'off']]},
      {date:dates[1],status:'unknown',intervals:[],events:[]}
    ]}))};
  q['2.1']='1'.repeat(46)+'00';
  let calls=0,attention=null;
  const fetcher=async url=>{
    calls++;
    if (url===region.source) return blocked();
    if (url.includes('githubusercontent')) return Response.json({attention});
    if (url===region.backupSources.bude+'/_payload.json') return new Response(payload({
      slug:'kyivska',ok:true,queues:QUEUES,fetchedAt:stamp(-2),
      days:[{date:dates[0],status:'schedule',q},{date:dates[1],status:'not_published',q:{}}]
    }));
    assert.equal(url,region.backupSources.gpv);
    return new Response('<script data-page="app" type="application/json">'+
      JSON.stringify({component:'Region',props})+'</script>');
  };
  await app.sync(0,fetcher);
  assert.equal(calls,4);
  const choice=(await app.read('1.1')).choices[0];
  assert.equal(choice.trust,'matched');
  assert.equal(choice.checkedAt,stamp(-3));
  assert.equal((await app.read('2.1')).choices.length,2);
  attention={text:'Екстрені відключення'};
  await assert.rejects(region.collect({at,dates,fetcher}));
  assert.equal(calls,6);
});
