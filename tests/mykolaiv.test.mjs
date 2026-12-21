import test from 'node:test';
import assert from 'node:assert/strict';
import { collectMykolaiv, mykolaivSource } from '../src/mykolaiv.mjs';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { groupDay } from '../src/periods.mjs';
import { createWorker } from '../src/worker.mjs';

const dates=['2026-12-21','2026-12-22'];
const op=operators.find(o=>o.id==='mykolaiv');
const queues=QUEUES.map((name,i)=>({id:[14,15,16,17,19,20,21,22,24,25,26,27][i],name,type_id:3,deleted:0}));
const time=i=>String(Math.floor(i/2)%24).padStart(2,'0')+(i%2?':30:00':':00:00');
const slots=Array.from({length:48},(_,i)=>({id:i+1,start:time(i),end:time(i+1)}));
function day(id=234,n=21) {
  const series=[];
  function cell(queue,slot,type) {
    series.push({id:series.length+1,outage_schedule_id:id,outage_queue_id:queue,time_series_id:slot,type});
  }
  for(const q of queues) cell(q.id,1,'POSSIBLE_OUTAGE');
  cell(14,37,'PROBABLY_OFF');
  cell(14,38,'OFF');
  cell(14,39,'OFF');
  cell(14,39,'POSSIBLE_OUTAGE');
  cell(14,48,'SURE_OFF');
  cell(14,48,'PROBABLY_OFF');
  return {id,from:'2026-12-'+(n-1)+'T22:00:00.000000Z',to:'2026-12-'+n+'T21:59:00.000000Z',series};
}
function fixture({active=[day()],times=slots,groups=queues}={}) {
  const replies=new Map([['api/v2/schedule/active',active],['api/schedule/time-series',times],
    ['api/outage-queue/by-type/3',groups]]);
  return async url=>{
    assert.ok(url.startsWith('https://off.energy.mk.ua/'));
    const key=url.slice(mykolaivSource.length);
    assert.ok(replies.has(key));
    const value=replies.get(key);
    replies.delete(key);
    return value===null ? new Response(null,{status:503}) : Response.json(value);
  };
}
const run=options=>collectMykolaiv({dates,fetcher:fixture(options)});

test('Mykolaiv maps the official non-contiguous IDs, differentiates uncertainty and respects overrides',async()=>{
  const rows=await run({active:[day(),day(235,22)],groups:queues.toReversed()});
  assert.equal(rows.length,24);
  assert.deepEqual(rows.slice(0,12).map(r=>r.queue),QUEUES);
  assert.ok(rows.every(r=>r.kind==='schedule' && r.sourceUrl===mykolaivSource));
  assert.equal(rows[12].date,dates[1]);
  assert.deepEqual(rows[0].outages,[{start:'18:30',end:'19:30'},{start:'23:30',end:'24:00'}]);
  assert.deepEqual(rows[0].switching,[{start:'18:00',end:'18:30'}]);
  assert.deepEqual(rows[0].possible,[{start:'00:00',end:'00:30'}]);
  assert.deepEqual(rows[11].outages,[]);
  assert.equal((await run()).length,12);
  assert.deepEqual(await run({active:[]}),[]);
  assert.throws(()=>groupDay(rows[0].outages,[],rows[0].outages));
});

test('Mykolaiv overlays a second notice on a Kyiv summer day and rejects impossible UTC dates',async()=>{
  const summer={...day(),from:'2026-06-20T21:00:00.000000Z',to:'2026-06-21T20:59:00.000000Z'};
  const extra={...summer,id:235,series:[{...summer.series[0],outage_schedule_id:235,type:'SURE_OFF'}]};
  const result=await collectMykolaiv({dates:['2026-06-21'],fetcher:fixture({active:[summer,extra]})});
  assert.equal(result.length,12);
  assert.deepEqual(result[0].outages[0],{start:'00:00',end:'00:30'});
  assert.deepEqual(result[0].possible,[]);
  const broken={...day(),from:'2026-02-29T22:00:00.000000Z',to:'2026-03-02T21:59:00.000000Z'};
  const invalid=await collectMykolaiv({dates:['2026-03-02'],fetcher:fixture({active:[broken]})});
  assert.equal(invalid[0].kind,'unknown');
});

test('Mykolaiv invalidates a broken day independently of the next publication',async()=>{
  for(const breakDay of [d=>d.series[0].type='OTHER',d=>d.series=[],
    d=>d.series[0].time_series_id=49,d=>d.series[1].outage_queue_id=18,
    d=>d.series[0].outage_schedule_id=222,d=>d.to=d.from,d=>d.series.splice(11,1)]) {
    const current=day();
    breakDay(current);
    const rows=await run({active:[current,day(235,22)]});
    assert.equal(rows.filter(r=>r.date===dates[0] && r.kind==='unknown').length,12);
    assert.equal(rows.filter(r=>r.date===dates[1] && r.kind==='schedule').length,12);
  }
  for(const bad of [{times:slots.slice(1)},{times:slots.with(2,slots[3])},{groups:queues.with(2,queues[3])},
    {groups:queues.slice(1)},{active:[day(),day()]},{active:''},{active:[{...day(),from:'invalid'}]}]) {
    const rows=await run(bad);
    assert.ok(rows.length>=12 && rows.every(row=>row.kind==='unknown'));
  }
  await assert.rejects(run({active:null}),/HTTP 503/);
});

test('Mykolaiv accepts only its official schedule and offers external address lookup',()=>{
  assert.deepEqual(op.regions,['UA48']);
  assert.deepEqual(op.queues,QUEUES);
  assert.equal(op.addressUrl,mykolaivSource);
  assert.ok(trustedSource(op,mykolaivSource));
  assert.ok(!trustedSource(op,mykolaivSource+'other'));
  assert.ok(!trustedSource(op,'https://poweron.loe.lviv.ua/'));
});

test('v2 retains possible outages across syncs and excludes them from totals and queue comparison',async()=>{
  const values=new Map();
  const read=k=>JSON.parse(values.get(k)??'null');
  const env={SCHEDULES:{put:async(k,v)=>values.set(k,v),get:async k=>Array.isArray(k)?new Map(k.map(id=>[id,read(id)])):read(k)}};
  let at=new Date('2026-12-20T22:10:00Z');
  const operators=[op];
  const sync=active=>syncOperators(env,{at,operators,fetcher:fixture({active})});
  const worker=createWorker({now:()=>at,operators});
  const view=async (queue='1.1',date=dates[0])=>(await worker.fetch(new Request(
    'https://local.test/api/v2/schedule?operator=mykolaiv&date='+date+'&queue='+queue),env)).json();
  await sync([day()]);
  const data=await view();
  assert.equal(data.state,'possible_off');
  assert.equal(data.nextChangeLocal,'00:30');
  assert.equal(data.totalOutageMinutes,90);
  assert.equal(data.periods.find(p=>p.start==='18:00').state,'switching');
  assert.deepEqual((await view('all')).queues['1.1'],data.outages);
  assert.equal((await view('1.1',dates[1])).reason,'not_published');
  const revised=day();
  revised.series[0].time_series_id=2;
  at=new Date(+at+240000);
  await sync([revised]);
  assert.equal((await view()).state,'scheduled_on');
  at=new Date(+at+21*60000);
  await sync(null);
  assert.equal((await view()).reason,'stale');
});
