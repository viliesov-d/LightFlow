import test from 'node:test';
import assert from 'node:assert/strict';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { scheduleSources } from '../src/source-choice.mjs';
import { payload } from './nuxt-fixture.mjs';

const dates=['2026-12-27','2026-12-28'];
const start=Date.parse(dates[0]+'T00:00:00+02:00');
const at=new Date('2026-12-27T08:00:00Z');
const stamp=new Date(+at-60000).toISOString();
const sumy=operators.find(op=>op.id==='sumy');
const chernihiv=operators.find(op=>op.id==='chernihiv');

async function read(op,body,backup) {
  let copies;
  const fetcher=async url=>{
    if (url.startsWith('https://raw.githubusercontent.com/') && backup) return Response.json(backup);
    if (url===op.copySources.gpv || url===op.copySources.bude+'/_payload.json') return new Response(body);
    throw Error('Unavailable');
  };
  const rows=await op.collect({dates,at,fetcher,onSources:tables=>{copies=tables;}});
  return {row:(q,date=dates[0])=>rows.find(r=>r.queue===q && r.date===date),
    choices:q=>scheduleSources(op,copies[dates[0]],null,dates[0],q,at)?.choices};
}

function sumyPage(change) {
  const props={dates,region:{slug:'sumy',operator:sumy.name,covered:true,
    health:{status:'ok',stale:false,succeededAt:stamp,attemptedAt:stamp}},
    groups:QUEUES.map(group=>({group,days:[
      {date:dates[0],status:'scheduled',start,end:start+86400000,length:1440,publishedAt:stamp,
        changedAt:stamp,intervals:[],events:[],minutesOff:0},
      {date:dates[1],status:'unknown',intervals:[],events:[]}
    ]}))};
  Object.assign(props.groups[0].days[0],{minutesOff:120,intervals:[[1320,1440,'off']],
    events:[[start+1320*60000,start+86400000,'off']]});
  change?.(props);
  return '<script data-page="app" type="application/json">'+JSON.stringify({component:'Region',props})+'</script>';
}

test('Sumy distinguishes a published empty queue from a missing day or partial table',async()=>{
  const {row,choices}=await read(sumy,sumyPage());
  assert.deepEqual(row('1.1').outages,[{start:'22:00',end:'24:00'}]);
  assert.deepEqual(row('1.2').outages,[]);
  assert.equal(choices('1.2')[0].trust,'single');
  assert.equal(row('1.2',dates[1]).reason,'not_published');
  const partial=await read(sumy,sumyPage(p=>p.groups.pop()));
  assert.equal(partial.row('1.1').kind,'schedule');
  assert.equal(partial.row('1.2').reason,'invalid_data');
  assert.equal(partial.choices('6.2'),undefined);
});

test('Sumy rejects foreign groups, inconsistent events and undated empty rows',async()=>{
  await assert.rejects(read(sumy,sumyPage(p=>{p.region.slug='vinnytsia';})));
  const broken=await read(sumy,sumyPage(p=>{
    p.groups[0].days[0].events[0][0]+=60000;
    delete p.groups[1].days[0].publishedAt;
  }));
  assert.equal(broken.choices('1.1'),undefined);
  assert.equal(broken.choices('1.2'),undefined);
  assert.equal(trustedSource(sumy,chernihiv.copySources.bude),false);
});

function page() {
  const q=Object.fromEntries(QUEUES.map(queue=>[queue,'1'.repeat(46)+'00']));
  return {slug:'chernihivska',ok:true,queues:QUEUES,fetchedAt:stamp,
    days:[{date:dates[0],status:'schedule',q},{date:dates[1],status:'not_published',q:{}}]};
}

function grid() {
  const table=Object.fromEntries(QUEUES.map(q=>['GPV'+q,
    Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,i===23?'no':'yes']))]));
  return {regionId:'chernihiv',regionAffiliation:'Чернігівська область',lastUpdated:stamp,
    lastUpdateStatus:{status:'parsed',ok:true,code:200,at:stamp},meta:{schemaVersion:'1.0.0'},
    fact:{today:start/1000,data:{[start/1000]:table}},
    preset:{sch_names:Object.fromEntries(QUEUES.map(q=>['GPV'+q,'Черга '+q]))}};
}

test('a check during the fetch is accepted but future timestamps are rejected',async()=>{
  const a=page();
  const options={at,dates,now:()=>new Date(+at+2000),fetcher:async url=>{
    if (url!==chernihiv.copySources.bude+'/_payload.json') throw Error('Unavailable');
    return new Response(payload(a));
  }};
  a.fetchedAt=new Date(+at+1000).toISOString();
  assert.equal((await chernihiv.collect(options))[0].checkedAt,a.fetchedAt);
  a.fetchedAt=new Date(+at+3000).toISOString();
  await assert.rejects(chernihiv.collect(options));
});

test('Chernihiv compares the copies per queue and leaves conflicts to the visitor',async()=>{
  const a=page();
  a.days[0].q['1.1']='1'.repeat(48);
  const {row,choices}=await read(chernihiv,payload(a),grid());
  assert.equal(row('1.1').reason,'invalid_data');
  assert.deepEqual(choices('1.1').map(v=>v.trust),['conflict','conflict']);
  assert.equal(choices('1.2')[0].trust,'matched');
  assert.equal(choices('1.2')[0].refs.length,2);
  assert.deepEqual(row('1.2').outages,[{start:'23:00',end:'24:00'}]);
  assert.equal(row('1.2',dates[1]).reason,'not_published');
});

test('Chernihiv skips malformed slots and expires each source by its own clock',async()=>{
  const a=page();
  a.days[0].q['1.1']='1'.repeat(47);
  const older=new Date(+at-20*60000).toISOString();
  const b=grid();
  b.lastUpdated=older;
  const partial=await read(chernihiv,payload(a),b);
  assert.equal(partial.choices('1.1'),undefined);
  assert.equal(partial.choices('1.2')[0].trust,'single');
  a.fetchedAt=older;
  const stale=await read(chernihiv,payload(a),b);
  assert.equal(stale.row('1.2').kind,'unknown');
  assert.equal(stale.choices('1.2')[0].trust,'stale');
  const fallback=await read(chernihiv,payload({...a,slug:'vinnytska'}),grid());
  assert.equal(fallback.choices('1.2')[0].sourceKind,'outage_data_ua');
  await assert.rejects(read(chernihiv,'{}',{...grid(),regionId:'sumy'}));
});
