import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from '../src/worker.mjs';
import { collectKirovohrad, decodeDay } from '../src/kirovohrad.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { operators, QUEUES } from '../src/operators.mjs';
import { catalog } from '../web-data/ukraine.mjs';
import mapping from '../web-data/kirovohrad.json' with {type:'json'};

const at=new Date('2026-12-20T09:10:00Z');
const date='2026-12-20', next='2026-12-21';
const base='https://test.invalid/ukraine/addresses';
const op=operators.find(o=>o.id==='kirovohrad');
const code='UA35040290010080227';
const time=n=>String(Math.floor(n/2)).padStart(2,'0')+':'+(n%2?'30':'00');
const times=Object.fromEntries(Array.from({length:48},(_,i)=>[time(i),'0']));
const day={...times,'11:30':'10','12:00':'1','12:30':'1','13:00':'1','13:30':'1','14:00':'10'};
const graphs=()=>Object.fromEntries(QUEUES.map(q=>[q,{times:day}]));
const env=()=>{
  const kv=new Map();
  return {SCHEDULES:{
    async get(k){return Array.isArray(k)?new Map(k.map(x=>[x,kv.get(x)])):kv.get(k);},
    async put(k,v){kv.set(k,JSON.parse(v));}
  }};
};
function form({graphsForDay=graphs(),on=date,queues=['5.1']}={}){
  return async(url,options)=>{
    const endpoint=new URL(url).pathname.split('/electricity-blackout')[1];
    const headers={Date:new Date(on+'T09:10:00Z').toUTCString()};
    if (!endpoint) return new Response('<script>window.BlackoutConfig = {ajaxToken: "public-test"}</script>',{headers});
    assert.equal(options.method,'POST');
    assert.equal(options.body.get('token'),'public-test');
    const data={
      '/actual-gpv-graphs':graphsForDay,
      '/street/1411':[{CityId:'1411',StreetId:'20846',StreetName:'вул. Тараса Шевченка',StreetType:''},
        {CityId:'888',StreetId:'78',StreetName:'Чужа'}],
      '/house/20846':[{id:'249679',CityId:'1411',StreetId:'20846',HouseName:'2/11'},
        {id:'12',CityId:'1411',StreetId:'20846',HouseName:'1а'},{id:'13',CityId:'888',StreetId:'20846',HouseName:'2'}],
      '/get-house-queues':{queues:queues.map(chergGpv=>({chergGpv,cnt:'1'}))}
    }[endpoint];
    assert.ok(data);
    if (endpoint==='/get-house-queues') {
      assert.equal(options.body.get('cityId'),'1411');
      assert.equal(options.body.get('streetId'),'20846');
      assert.equal(options.body.get('houseName'),'2/11');
    }
    return Response.json({success:true,data},{headers});
  };
}

test('Kirovohrad maps only unique official settlements and shares no Cherkasy address entries',()=>{
  const codes=new Set(JSON.parse(catalog).places.filter(p=>p[0].startsWith('UA35')).map(p=>p[0]));
  assert.equal(codes.size,1027);
  assert.equal(mapping.cities[code],'1411');
  assert.ok(Object.keys(mapping.cities).length>=939);
  assert.deepEqual(new Set(Object.keys(op.directory.places)),new Set(Object.keys(mapping.cities)));
  assert.ok(Object.keys(mapping.cities).every(id=>codes.has(id)));
  assert.equal(new Set(Object.values(mapping.cities)).size,Object.keys(mapping.cities).length);
  assert.equal(mapping.cities.UA35020070010065136,undefined);
});

test('operator switching cells follow the official pairs and retain half-hour transitions',()=>{
  assert.deepEqual(decodeDay(day),{outages:[{start:'12:00',end:'14:00'}],unconfirmed:[]});
  assert.deepEqual(decodeDay({...times,'05:30':'1','06:00':'1','06:30':'10','23:30':'1'}).outages,
    [{start:'05:30',end:'07:00'},{start:'23:30',end:'24:00'}]);
  assert.deepEqual(decodeDay(times),{outages:[],unconfirmed:[]});
  assert.throws(()=>decodeDay({...times,'10:00':'2'}));
  assert.throws(()=>decodeDay({...times,'10:00':'10','10:30':undefined}));
  assert.throws(()=>decodeDay({'00:00':'0'}));
});

test('paired tens preserve the rest of the day and never count as confirmed outages',async()=>{
  const storage=env();
  const worker=createWorker({now:()=>at});
  const read=async queue=>(await worker.fetch(new Request(
    'https://t/api/v2/schedule?operator=kirovohrad&date='+date+'&queue='+queue),storage)).json();
  const rows=graphs();
  const sync=()=>syncOperators(storage,{at,operators:[op],fetcher:form({graphsForDay:rows})});
  rows['2.1']={times:{...day,'10:00':'1','10:30':'1','11:00':'10'}};
  rows['4.2']={times:{...times,'22:00':'10','22:30':'10','23:00':'10','23:30':'10'}};
  await sync();
  const result=await read('2.1');
  const outages=[{start:'10:00',end:'11:00'},{start:'12:00',end:'14:00'}];
  assert.equal(result.kind,'schedule');
  assert.equal(result.state,'unconfirmed');
  assert.equal(result.nextChangeLocal,'12:00');
  assert.equal(result.totalOutageMinutes,180);
  assert.deepEqual(result.outages,outages);
  assert.deepEqual(result.periods.map(p=>[p.state,p.durationMinutes]),[
    ['scheduled_on',600],['scheduled_off',60],['unconfirmed',60],['scheduled_off',120],['scheduled_on',600]
  ]);
  const all=await read('all');
  assert.deepEqual(all.queues['2.1'],outages);
  assert.deepEqual(all.queues['4.2'],[]);
  assert.deepEqual(all.unconfirmed,{'2.1':[{start:'11:00',end:'12:00'}],'4.2':[{start:'22:00',end:'24:00'}]});
  rows['2.1'].times['11:00']='0';
  rows['4.2']={times};
  await sync();
  assert.equal((await read('2.1')).state,'scheduled_on');
  assert.equal((await read('all')).unconfirmed,undefined);
});

test('only the current Kyiv day can be published from this form',async()=>{
  const collect=fetcher=>collectKirovohrad({at,dates:[date,next],fetcher});
  const rows=await collect(form());
  assert.equal(rows.length,12);
  assert.ok(rows.every(r=>r.date===date && r.kind==='schedule' && r.operator===op.id));
  await assert.rejects(collect(form({on:'2026-12-19'})));
  await assert.rejects(collect(form({graphsForDay:{}})));
});

test('updated, invalid and missing rows cannot leak across dates or operators',async()=>{
  const storage=env();
  const worker=createWorker({now:()=>at});
  const read=async(queue,day=date)=>(await worker.fetch(new Request('https://t/api/v2/schedule?operator=kirovohrad&queue='+queue+'&date='+day),storage)).json();
  const update=async data=>syncOperators(storage,{at,operators:[op],fetcher:form({graphsForDay:data})});
  await update(graphs());
  assert.equal((await read('1.1')).nextChangeLocal,'12:00');
  assert.equal((await read('1.1',next)).reason,'not_published');
  const updated=graphs();
  updated['1.1']={times};
  updated['2.2']={times:{...day,'23:00':'2'}};
  delete updated['3.2'];
  await update(updated);
  const all=await read('all');
  assert.deepEqual(all.queues['1.1'],[]);
  assert.equal(all.queues['2.2'],null);
  assert.equal(all.queues['3.2'],null);
  assert.deepEqual(all.queues['5.1'],[{start:'12:00',end:'14:00'}]);
  assert.equal((await (await worker.fetch(new Request('https://t/api/v1/schedule'),storage)).json()).kind,'unknown');
});

test('address lookup accepts only a matching operator street and house, keeping all valid queues',async()=>{
  const worker=createWorker({now:()=>at,fetcher:form({queues:['2.1','5.1','2.1']})});
  const read=async id=>(await worker.fetch(new Request(base+'/'+id+'?operator=kirovohrad'),{}));
  const post=async data=>worker.fetch(new Request(base+'/kirovohrad',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({id:code,streetId:'20846',...data})}),{});
  assert.equal((await read('UA71080490010015879')).status,404);
  const streetList=await (await read(code)).json();
  assert.deepEqual(streetList.streets,{'вул. Тараса Шевченка':'20846'});
  const houses=await (await post({})).json();
  assert.deepEqual(houses.houses,[['249679','2/11'],['12','1а']]);
  assert.equal((await post({houseId:'13'})).status,404);
  assert.equal((await post({streetId:'../bad'})).status,400);
  assert.equal((await post({houseName:'2/11'})).status,400);
  assert.equal((await post({id:'UA71080490010015879'})).status,404);
  const answer=await post({houseId:'249679'});
  assert.equal(answer.headers.get('cache-control'),'no-store');
  assert.deepEqual((await answer.json()).queues,['2.1','5.1']);
});
