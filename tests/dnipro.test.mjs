import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCek, collectCek, cekSource } from '../src/dnipro.mjs';
import { decodeDtek } from '../src/dtek.mjs';
import { cekStreets } from '../src/dtek-cek-address.mjs';
import { createWorker } from '../src/worker.mjs';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { catalog } from '../web-data/ukraine.mjs';

const day='2026-12-20',next='2026-12-21',dates=[day,next];
const at=new Date('2026-12-20T11:00:00Z');
const city='UA12020010010037010',street='вул. Приклад';
const url='https://lightflow.test/ukraine/addresses/';
const op=id=>operators.find(o=>o.id===id);
const {collect:collectDtek,queues:dtekGroups,source:dtekSource}=op('dtek-dnipro');
const menuKey='address-menu:dtek-dnipro:v1';
const hours=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,'yes']));
const parseDtek=data=>collectDtek({dates,fetcher:()=>new Response(
  '<script>DisconSchedule.preset = {"data":{}}\nDisconSchedule.fact = '+JSON.stringify({data})+'</script>')});
const header='20 ГРУДНЯ з 00:00 до 24:00 застосовуватимуться відключення наступних черг:';
const notice=header+QUEUES.map(q=>'<p>🔹 Черга '+q+'<br />00:00-05:30<br />19:30 – 24:00</p>').join('')+
  '<p>Попереджаємо, графік може змінюватися</p>📢 Павлоград. 2.2 черга: 05:00-10:00';

test('DTEK decodes each half of an hour and uses the published Kyiv day only',async()=>{
  const active={...hours,1:'first',2:'second',3:'no',4:'first',24:'second'};
  const rows=await parseDtek({1797717600:{'GPV1.1':active,'GPV18.1':hours,'GPV1001.1':hours},1797631200:{'GPV1.1':hours}});
  assert.equal(rows.length,18);
  assert.deepEqual(rows.map(r=>r.queue),dtekGroups);
  assert.ok(rows.every(r=>r.operator==='dtek-dnipro' && r.date===day && r.sourceUrl===dtekSource));
  assert.deepEqual(rows[0].outages,[
    {start:'00:00',end:'00:30'},{start:'01:30',end:'03:30'},{start:'23:30',end:'24:00'}
  ]);
  assert.deepEqual(rows.at(-1).outages,[]);
  assert.equal(rows[1].kind,'unknown');
  assert.equal(decodeDtek({...hours,4:'maybe'}),null);
  assert.equal(decodeDtek({...hours,4:'mfirst'}),null);
  assert.equal(decodeDtek({1:'no'}),null);
  const changed=await parseDtek({1797717600:{'GPV1.1':hours}});
  assert.deepEqual(changed[0].outages,[]);
  const summer=await collectDtek({dates:['2026-07-01'],fetcher:()=>new Response(
    'DisconSchedule.fact = '+JSON.stringify({data:{[Date.parse('2026-06-30T21:00Z')/1000]:{'GPV1.1':hours}}}))});
  assert.equal(summer[0].date,'2026-07-01');
});

test('CEK separates daily bulletins from city exceptions, missing rows and revisions',async()=>{
  const rows=await collectCek({dates,at,fetcher:()=>new Response(notice,{headers:{Date:at.toUTCString()}})});
  assert.deepEqual(rows.map(r=>r.queue),QUEUES);
  for (const row of rows) {
    assert.ok(row.operator==='cek' && row.date===day && row.sourceUrl===cekSource);
    assert.deepEqual(row.outages,[{start:'00:00',end:'05:30'},{start:'19:30',end:'24:00'}]);
  }
  assert.equal(parseCek(notice.replace('1.1','1.2'),dates)[1].kind,'unknown');
  assert.equal(parseCek(notice.replace('00:00-05:30','уточнюється'),dates)[0].kind,'unknown');
  assert.deepEqual(parseCek(header+' Черга 1.1 без відключень',dates)[0].outages,[]);
  assert.deepEqual(parseCek(notice.replace('20 ГРУДНЯ','20 ГРУДНЯ 2025'),dates),[]);
  assert.equal(parseCek(notice.replace('05:30','02:00'),dates)[0].outages[0].end,'02:00');
  assert.equal(parseCek(notice+notice.replace('20 ГРУДНЯ','21 ГРУДНЯ'),dates).length,24);
  await assert.rejects(collectCek({dates,at,fetcher:()=>new Response(notice)}));
});

test('only uniquely mapped places can use the two local networks',()=>{
  const places=JSON.parse(catalog).places;
  const names=new Map(places.map(([id,,name])=>[id,name]));
  const dtek=op('dtek-dnipro'),cek=op('cek');
  const ids=Object.keys(dtek.directory.places);
  assert.ok(ids.includes(city) && ids.every(id=>id.startsWith('UA12') && names.has(id)));
  assert.ok(ids.some(id=>names.get(id)==='Китайгород'));
  assert.deepEqual(ids.filter(id=>cek.directory.places[id]).map(id=>names.get(id)).sort(),['Дніпро','Кривий Ріг']);
  assert.ok(!trustedSource(dtek,cekSource) && !trustedSource(cek,dtekSource));
  assert.ok(!trustedSource(dtek,dtekSource+'/other'));
  assert.ok(!dtek.queues.includes('1.2') && !cek.queues.includes('18.1'));
});

test('CEK discards whole queues, foreign networks and ranges, preserving exact alternatives',()=>{
  const html='const locations = '+JSON.stringify({'м. Дніпро':{[street]:{
    '1':'Черга 3','2А':'Черга 4.1','3/2':'Черга 1.2 та 3.1','5-9':'Черга 2.1','10':'Група 1.1 (АТ "ДТЕК ДЕМ")'
  }}});
  assert.deepEqual(cekStreets(html,'м. Дніпро'),{[street]:{'4.1':'2А','1.2':'3/2','3.1':'3/2'}});
  assert.deepEqual(cekStreets(html,'м. Кривий Ріг'),{});
});

test('DTEK street lookup checks the official menu and returns only supported groups, never a session',async()=>{
  const sent=[];
  const fetcher=(target,init)=>{
    if (target===dtekSource) return new Response('<meta name="csrf-token" content="session">'+
      'DisconSchedule.streets = '+JSON.stringify({'м. Дніпро':[street]}),{headers:{'Set-Cookie':'id=session; Secure'}});
    sent.push([target,init.body]);
    return Response.json({result:true,data:{
      '3/4':{sub_type_reason:['GPV18.1']},'5А':{sub_type_reason:['GPV2.1','GPV1.1']},
      '6':{sub_type_reason:['GPV1001.1']},'7':{sub_type_reason:['GPV1.1','GPV11.2']},'8':{sub_type_reason:[]}
    }});
  };
  const worker=createWorker({now:()=>at,fetcher});
  const post=(params,origin='https://lightflow.test')=>worker.fetch(new Request(url+'dtek-dnipro',{
    method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({id:city,streetId:street,...params})
  }),{});
  const list=await worker.fetch(new Request(url+city+'?operator=dtek-dnipro'),{});
  assert.deepEqual((await list.json()).streets,{[street]:street});
  assert.equal((await post({streetId:'Інша'})).status,404);
  assert.equal((await post({id:'UA80000000000093317'})).status,404);
  assert.equal((await post({houseId:'1'})).status,400);
  assert.equal((await post({},'https://other.test')).status,400);
  const result=await post({});
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.deepEqual(await result.json(),{houses:[['3/4','3/4',['18.1']],['5А','5А',['1.1','2.1']]]});
  assert.equal(sent.length,1);
  assert.equal(sent[0][0],'https://www.dtek-dnem.com.ua/ua/ajax');
  assert.equal(sent[0][1].get('data[2][value]'),street);
  assert.equal(sent[0][1].get('data[3][value]'),'');
});
test('a successful daily fetch caches just street labels, and a cached street cannot bypass live validation',async()=>{
  const kv=new Map();
  const store={get:async(key,type)=>type==='json'?JSON.parse(kv.get(key)):kv.get(key),
    put:async(key,value)=>kv.set(key,value)};
  const names={'м. Дніпро':[street]};
  const menu='DisconSchedule.streets = '+JSON.stringify(names);
  const html='<meta name="csrf-token" content="private">\n'+menu+'\nDisconSchedule.fact = '+
    JSON.stringify({data:{1797717600:{'GPV1.1':hours}}});
  await collectDtek({dates,kv:store,fetcher:()=>new Response(html)});
  assert.deepEqual(JSON.parse(kv.get(menuKey)),names);
  const env={SCHEDULES:store};
  let calls=0;
  const worker=createWorker({now:()=>at,fetcher:()=>{
    calls++;
    if (calls===1) return new Response('Busy',{status:503});
    return new Response(menu.replace(street,'вул. Інша'));
  }});
  const list=await worker.fetch(new Request(url+city+'?operator=dtek-dnipro'),env);
  assert.deepEqual((await list.json()).streets,{[street]:street});
  assert.equal(calls,0);
  const result=await worker.fetch(new Request(url+'dtek-dnipro',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({id:city,streetId:street})}),env);
  assert.equal(result.status,404);
  assert.equal(calls,2);
});
