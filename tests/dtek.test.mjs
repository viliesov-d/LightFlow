import test from 'node:test';
import assert from 'node:assert/strict';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { createWorker } from '../src/worker.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { catalog } from '../web-data/ukraine.mjs';

const at=new Date('2026-12-20T12:00:00Z');
const dates=['2026-12-20','2026-12-21'];
const networks=[
  ['dtek-kyiv','kem','UA80000000000093317','м. Київ','60.1'],
  ['dtek-kyiv-region','krem','UA32060050010081797','м. Бровари','6.2'],
  ['dtek-odesa','oem','UA51100270010076757','м. Одеса','6.2']
];
const active=id=>operators.find(o=>o.id===id);
const hours=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,'yes']));
const html=(data,menu={})=>'<meta name="csrf-token" content="private">\nDisconSchedule.streets = '+
  JSON.stringify(menu)+'\nDisconSchedule.fact = '+JSON.stringify({data})+';</script>';

test('DTEK uses separate daily tables, groups and exact source links for Kyiv, its region and Odesa',async()=>{
  // Group 1.1 on 20 December, in the order of the three official pages.
  const samples=[
    [{9:'second',10:'no',11:'no',12:'no',13:'no',14:'first',20:'no',21:'no',22:'no',23:'no'},
      [{start:'08:30',end:'13:30'},{start:'19:00',end:'23:00'}]],
    [{13:'no',14:'no',15:'no',16:'no',17:'no',23:'second',24:'no'},
      [{start:'12:00',end:'17:00'},{start:'22:30',end:'24:00'}]],
    [{},[]]
  ];
  for(const [i,[id,code,,,last]] of networks.entries()){
    const op=active(id);
    assert.ok(op,id);
    const source='https://www.dtek-'+code+'.com.ua/ua/shutdowns';
    assert.deepEqual(op.queues,code==='kem'?Array.from({length:60},(_,i)=>i+1+'.1'):QUEUES);
    assert.ok(trustedSource(op,source) && !trustedSource(op,source+'/other'));
    assert.ok(!trustedSource(op,active('dtek-dnipro').source));
    const [changes,expected]=samples[i];
    const today={'GPV1.1':{...hours,...changes},['GPV'+last]:{...hours,3:'maybe'},'GPV1001.1':hours};
    const load=data=>op.collect({dates,fetcher:url=>{
      assert.equal(url,source);
      return new Response(html(data));
    }});
    const rows=await load({1797717600:today,1797804000:{'GPV1.1':hours}});
    assert.equal(rows.length,op.queues.length*2);
    assert.ok(rows.every(row=>row.operator===id && row.sourceUrl===source));
    assert.deepEqual(rows[0].outages,expected);
    assert.equal(rows.find(r=>r.queue===last).kind,'unknown');
    assert.deepEqual(rows.find(r=>r.date===dates[1]).outages,[]);
    const corrected=await load({1797717600:{'GPV1.1':{...hours,1:'first'}}});
    assert.equal(corrected.length,op.queues.length);
    assert.deepEqual(corrected[0].outages,[{start:'00:00',end:'00:30'}]);
  }
});

test('DTEK only links unambiguous localities and never matches the village named Kyiv',()=>{
  const {places}=JSON.parse(catalog);
  for(const [id,,place] of networks){
    const op=active(id);
    assert.ok(op?.directory.places[place],id);
    const region=places.filter(([code])=>code.startsWith(place.slice(0,4)));
    const unique=new Map();
    for(const [code,type,name] of region){
      const key=type+' '+name;
      unique.set(key,unique.has(key)?null:code);
    }
    const allowed=new Set(unique.values());
    assert.ok(Object.keys(op.directory.places).every(code=>allowed.has(code)));
    assert.equal(op.directory.localOnly,true);
  }
  assert.deepEqual(Object.keys(active('dtek-kyiv').directory.places),['UA80000000000093317']);
  assert.ok(active('dtek-kyiv-region').directory.places.UA32080150010049888);
  assert.ok(active('dtek-odesa').directory.places.UA51080030010072039);
});

test('cached streets and live house searches stay on the correct DTEK network',async()=>{
  const cache=new Map();
  const kv={get:async(k,type)=>type==='json'?JSON.parse(cache.get(k)??'null'):cache.get(k),
    put:async(k,v)=>cache.set(k,v)};
  const url='https://lightflow.test/ukraine/addresses/';
  for(const [operator,code,id,city,queue] of networks){
    const op=active(operator);
    const street='вул. Приклад '+code;
    const menu=code==='kem'?[street]:{[city]:[street]};
    const page=html({1797717600:{['GPV'+queue]:hours}},menu);
    await op.collect({dates,kv,fetcher:()=>new Response(page)});
    const calls=[];
    const worker=createWorker({now:()=>at,fetcher:(target,options)=>{
      calls.push(target);
      if(target===op.source) return new Response(page);
      const fields=options.body;
      assert.equal(fields.get('method'),'getHomeNum');
      assert.equal(options.headers.Referer,op.source);
      const values=[...fields.values()];
      assert.ok(values.includes(street));
      assert.equal(values.includes('city'),code!=='kem');
      assert.equal(values.includes(city),code!=='kem');
      return Response.json({result:true,data:{
        '1':{sub_type_reason:['GPV'+queue]},'2':{sub_type_reason:['GPV1001.1']},
        '3':{sub_type_reason:[code==='kem'?'GPV1.2':'GPV60.1']}
      }});
    }});
    const get=place=>worker.fetch(new Request(url+place+'?operator='+operator),{SCHEDULES:kv});
    const post=params=>worker.fetch(new Request(url+operator,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,streetId:street,...params})}),{SCHEDULES:kv});
    const list=await (await get(id)).json();
    assert.equal(list.operator,operator);
    assert.deepEqual(list.streets,{[street]:street});
    const other=networks.find(n=>n[0]!==operator)[2];
    assert.equal((await get(other)).status,404);
    assert.equal((await post({id:other})).status,404);
    assert.equal((await post({houseId:'1'})).status,400);
    assert.deepEqual(calls,[]);
    assert.deepEqual(await (await post({})).json(),{houses:[['1','1',[queue]]]});
    assert.deepEqual(calls,[op.source,'https://www.dtek-'+code+'.com.ua/ua/ajax']);
  }
  assert.equal(cache.size,6);
  assert.ok(![...cache.values()].join('').includes('private'));
});

test('a hidden fact table cannot certify a day without outages',async()=>{
  const page='DisconSchedule.showTableFact = false;\n'+html({1797717600:{'GPV1.1':hours}});
  const rows=await active('dtek-kyiv').collect({dates,fetcher:()=>new Response(page)});
  assert.equal(rows[0].kind,'unknown');
  assert.equal(rows[0].outages,undefined);
});
test('only Kyiv city can fall back to complete dated YASNO schedules after an unavailable DTEK page',async()=>{
  const sample={status:'ScheduleApplies',date:'2026-12-20T00:00:00+02:00',slots:[
    {start:0,end:510,type:'NotPlanned'},{start:510,end:810,type:'Definite'},{start:810,end:1440,type:'NotPlanned'}
  ]};
  const fetcher=async url=>url.startsWith('https://app.yasno.ua/') ? Response.json({
    '1.1':{today:sample,tomorrow:{...sample,date:'2026-12-21T00:00:00+02:00',slots:[{start:0,end:1440,type:'NotPlanned'}]}},
    '2.1':{today:{...sample,slots:sample.slots.slice(1)}},
    '3.1':{today:{...sample,status:'Unknown'}},
    '4.1':{today:{...sample,date:'2026-12-19T00:00:00+02:00'}},
    '5.1':{today:{...sample,slots:[{start:0,end:1440,type:'Possible'}]}}
  }) : new Response(null,{status:503});
  const rows=await active('dtek-kyiv').collect({fetcher,dates});
  assert.deepEqual(rows.map(r=>r.outages),[[{start:'08:30',end:'13:30'}],[]]);
  assert.ok(trustedSource(active('dtek-kyiv'),rows[0].sourceUrl));
  assert.ok(!trustedSource(active('dtek-kyiv-region'),rows[0].sourceUrl));
  await assert.rejects(active('dtek-kyiv-region').collect({fetcher,dates}));
});
test('Kyiv reports dated emergency suspensions without fabricating an all-clear',async()=>{
  const day={status:'EmergencyShutdowns',date:'2026-12-20T00:00:00+02:00',slots:[]};
  const fetcher=async url=>url.startsWith('https://app.yasno.ua/') ? Response.json({
    '1.1':{today:day},'2.1':{today:{...day,slots:[{type:'Definite'}]}},
    '3.1':{today:{...day,date:'2026-12-19T00:00:00+02:00'}}
  }) : new Response(null,{status:403});
  const rows=await active('dtek-kyiv').collect({fetcher,dates});
  assert.deepEqual(rows.map(r=>[r.queue,r.kind,r.outages]),[['1.1','suspended',undefined]]);
});
const region=active('dtek-kyiv-region');
const copyUrl='https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/kyiv-region.json';
function regionalCopy() {
  const stamp='2026-12-20T11:55:00.000Z';
  const day=Object.fromEntries(QUEUES.map(q=>['GPV'+q,{...hours,1:'second'}]));
  return {
    regionId:'kyiv-region',regionAffiliation:'Київська обл.',meta:{schemaVersion:'1.0.0'},
    lastUpdateStatus:{ok:true,status:'parsed',code:200,at:stamp},lastUpdated:stamp,
    fact:{today:1797717600,data:{1797717600:day}},attention:null
  };
}
const fallbackFetch=copy=>async url=>{
  if (url===region.source) return new Response(null,{status:403});
  assert.equal(url,copyUrl);
  return Response.json(copy);
};

test('Kyiv region refuses stale, unsuccessful, unrelated, incomplete or emergency copies',async()=>{
  for (const change of [
    c=>c.regionId='kyiv',
    c=>c.lastUpdateStatus.ok=false,
    c=>c.lastUpdated='2026-12-20T11:35:00.000Z',
    c=>c.lastUpdateStatus.at='2026-12-20T12:05:00.000Z',
    c=>c.fact.today=1797804000,
    c=>delete c.fact.data[1797717600]['GPV6.2'],
    c=>c.fact.data[1797717600]['GPV4.2'][24]='maybe'
  ]) {
    const copy=regionalCopy();
    change(copy);
    await assert.rejects(region.collect({at,dates,fetcher:fallbackFetch(copy)}),/HTTP 403/);
  }
  const warning=regionalCopy();
  warning.attention={text:'Екстрені відключення'};
  const withdrawn=await region.collect({at,dates,fetcher:fallbackFetch(warning)});
  assert.equal(withdrawn.length,24);
  assert.ok(withdrawn.every(r=>r.kind==='unknown' && !r.outages));
  const calls=[];
  const rows=await region.collect({at,dates,fetcher:async url=>{
    calls.push(url);
    return new Response('DisconSchedule.showTableFact = false;');
  }});
  assert.deepEqual(calls,[region.source]);
  assert.ok(rows.length && rows.every(row=>row.kind==='unknown'));
});

test('Kyiv region preserves the observation time across KV refreshes and returns to DTEK',async()=>{
  const store=new Map();
  const get=key=>JSON.parse(store.get(key)??'null');
  const env={SCHEDULES:{
    get:async key=>Array.isArray(key)?new Map(key.map(k=>[k,get(k)])):get(key),
    put:async (key,value)=>store.set(key,value)
  }};
  let now=at;
  const operators=[region];
  const worker=createWorker({operators,now:()=>now});
  const schedule=async queue=>{
    const request=new Request('https://lightflow.test/api/v2/schedule?operator='+region.id+'&date='+dates[0]+'&queue='+queue);
    return (await worker.fetch(request,env)).json();
  };
  const copy=regionalCopy();
  const sync=fetcher=>syncOperators(env,{at:now,operators,fetcher});
  await sync(fallbackFetch(copy));
  const first=await schedule('1.1');
  assert.equal(first.sourceKind,'outage_data_ua');
  assert.equal(first.checkedAt,copy.lastUpdated);
  assert.deepEqual(first.outages,[{start:'00:30',end:'01:00'}]);
  assert.equal((await schedule('all')).sourceUrl,first.sourceUrl);
  assert.ok(trustedSource(region,first.sourceUrl));
  assert.ok(!trustedSource(region,first.sourceUrl+'?other') && !trustedSource(active('dtek-kyiv'),first.sourceUrl));
  now=new Date('2026-12-20T12:12:00Z');
  await sync(fallbackFetch(copy));
  assert.equal((await schedule('1.1')).expiresAt,'2026-12-20T12:15:00.000Z');
  now=new Date('2026-12-20T12:16:00Z');
  assert.equal((await schedule('1.1')).reason,'stale');
  await sync(async()=>new Response(html({1797717600:{'GPV1.1':hours}})));
  assert.equal((await schedule('1.1')).sourceUrl,region.source);
  copy.lastUpdated=copy.lastUpdateStatus.at='2026-12-20T12:14:00.000Z';
  await sync(fallbackFetch(copy));
  assert.deepEqual((await schedule('1.1')).outages,[]);
});

test('a Kyiv region form can supply the shared street list without a daily table',async()=>{
  const cache=new Map();
  const env={SCHEDULES:{get:async key=>cache.get(key),put:async (key,value,opts)=>cache.set(key,{value,opts})}};
  const street='вул. Приклад';
  const page='DisconSchedule.streets = '+JSON.stringify({'м. Бровари':[street]})+';';
  const worker=createWorker({operators:[region],now:()=>at,fetcher:async()=>new Response(page)});
  const url='https://lightflow.test/ukraine/addresses/UA32060050010081797?operator=dtek-kyiv-region';
  const response=await worker.fetch(new Request(url),env);
  assert.equal(response.status,200);
  const saved=cache.get('address-menu:dtek-kyiv-region:v1');
  assert.equal(saved.opts.expirationTtl,604800);
  assert.deepEqual(JSON.parse(saved.value),{'м. Бровари':[street]});
});

test('an explicit Kyiv address submission resolves exact matches only',async()=>{
  const path='https://lightflow.test/ukraine/addresses/yasno-kyiv';
  const query=async (id,ambiguous=false)=>{
    const worker=createWorker({now:()=>at,fetcher:async url=>{
      const u=new URL(url);
      assert.equal(u.searchParams.get('dsoId'),'902');
      assert.equal(u.searchParams.get('regionId'),'25');
      if (u.pathname.endsWith('/streets')) return Response.json([{id:911,value:'вул. Хрещатик'}]);
      if (u.pathname.endsWith('/houses')) return Response.json(ambiguous?[{id:1,value:'1'},{id:2,value:'1'}]:[{id:1,value:'1'},{id:3,value:'1/2'}]);
      assert.equal(u.searchParams.get('streetId'),'911');
      assert.equal(u.searchParams.get('houseId'),'1');
      return Response.json({group:19,subgroup:1});
    }});
    return worker.fetch(new Request(path,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({id,street:'Хрещатик',number:'1'})}),{});
  };
  assert.deepEqual(await (await query('UA80000000000093317')).json(),{queue:'19.1'});
  assert.equal((await query('UA80000000000093317',true)).status,404);
  assert.equal((await query('UA32060050010081797')).status,400);
});
