import test from 'node:test';
import assert from 'node:assert/strict';
import { collectLviv, lvivSource } from '../src/lviv.mjs';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { createWorker } from '../src/worker.mjs';

const dates=['2026-12-21','2026-12-22'];
const at=new Date('2026-12-21T11:10:00Z');
const op=operators.find(o=>o.id==='lviv');
// Format of the operator's dated text, including multi-interval days in the archive.
function bulletin(day=21,stamp='07:15') {
  const rows=QUEUES.map(q=>'<p>Група '+q+'. '+(q==='1.1'
    ? 'Електроенергії немає з 12:00 до 14:30, з 22:00 до 24:00.'
    : 'Електроенергія є.')+'</p>');
  return ['<div><p><b>Графік погодинних відключень на '+day+'.12.2026</b></p>',
    '<p><b>Інформація станом на '+stamp+' 21.12.2026</b></p>',...rows,'</div>'].join('\n');
}
function item(id,rawHtml) {
  return {id,menu:'/api/menus/9',name:id===238?'Today':'Tomorrow',description:'',
    imageUrl:rawHtml?'/media/GPV.png':'',slug:rawHtml?'/media/GPV-mobile.png':'',
    rawHtml,rawMobileHtml:rawHtml};
}
function fixture(today=item(238,bulletin()),tomorrow=item(256,'')) {
  const items=new Map([['https://api.loe.lviv.ua/api/menu_items/238?jsonld=1',today],
    ['https://api.loe.lviv.ua/api/menu_items/256?jsonld=1',tomorrow]]);
  return async url=>items.get(url) ? Response.json(items.get(url)) : new Response(null,{status:503});
}
const run=(...items)=>collectLviv({at,dates,fetcher:fixture(...items)});

test('Lviv offers only the 12 regional groups and links to the official address form',()=>{
  assert.deepEqual(op.regions,['UA46']);
  assert.deepEqual(op.queues,QUEUES);
  assert.equal(op.addressUrl,'https://poweron.loe.lviv.ua/shedule-off');
  assert.ok(trustedSource(op,lvivSource));
  assert.ok(!trustedSource(op,lvivSource+'unrelated'));
  assert.ok(!trustedSource(operators.find(o=>o.id==='poltava'),lvivSource));
});

test('Lviv distinguishes explicit supply, multiple outages, tomorrow and an empty publication',async()=>{
  const today=await run();
  assert.deepEqual(today.map(row=>row.queue),QUEUES);
  assert.deepEqual(today[0].outages,[{start:'12:00',end:'14:30'},{start:'22:00',end:'24:00'}]);
  assert.deepEqual(today[1].outages,[]);
  assert.equal(today[0].publishedAtLocal,'2026-12-21T07:15:00');
  const both=await run(undefined,item(256,bulletin(22)));
  assert.equal(both.length,24);
  assert.equal(both[12].date,dates[1]);
  assert.ok(both.every(row=>row.sourceUrl===lvivSource && row.kind==='schedule'));
});

test('Lviv accepts the previous evening across New Year and rejects an impossible publication date',async()=>{
  const read=async (date,stamp)=>{
    const html=bulletin(21,'20:30').replace('21.12.2026',date.split('-').reverse().join('.'))
      .replace('21.12.2026',stamp);
    return collectLviv({dates:[date],at:new Date(date+'T01:00:00Z'),fetcher:fixture(item(238,html))});
  };
  assert.equal((await read('2027-01-01','31.12.2026'))[0].kind,'schedule');
  assert.equal((await read('2027-03-02','29.02.2027'))[0].kind,'unknown');
});

test('Lviv never trusts a partial, mismatched or superseded bulletin',async()=>{
  const html=bulletin();
  for(const bad of [bulletin(22),bulletin(21,'19:00'),html.replace('Група 6.2','Група 1.2'),
    html.replace(/<p>Група 1\.2.*?<\/p>/,''),html.replace('14:30','25:00'),
    html.replace('22:00','14:00'),html.replace('24:00','00:00'),
    html.replace('Електроенергія є','Немає відомостей')]) {
    const rows=await run(item(238,bad));
    assert.equal(rows.length,12);
    assert.ok(rows.every(r=>r.kind==='unknown' && !r.outages));
  }
  for (const change of [{description:'Застосовано аварійні відключення'},{name:'Tomorrow'},
    {rawMobileHtml:bulletin(21,'08:00')},{rawHtml:'',rawMobileHtml:''}]) {
    const rows=await run({...item(238,html),...change},item(256,bulletin(22)));
    assert.equal(rows.filter(r=>r.kind==='schedule').length,12);
    assert.ok(rows.filter(r=>r.kind==='schedule').every(r=>r.date===dates[1]));
  }
});

test('Lviv v2 applies revisions, expires on network failure and hides a broken replacement',async()=>{
  const values=new Map();
  const read=k=>JSON.parse(values.get(k)??'null');
  const env={SCHEDULES:{put:async(k,v)=>values.set(k,v),get:async k=>Array.isArray(k)?new Map(k.map(id=>[id,read(id)])):read(k)}};
  const active=[op];
  let now=at;
  const sync=first=>syncOperators(env,{at:now,operators:active,fetcher:fixture(first)});
  const worker=createWorker({now:()=>now,operators:active});
  const view=async (date=dates[0],queue='1.1')=>(await worker.fetch(new Request(
    'https://local.test/api/v2/schedule?operator=lviv&date='+date+'&queue='+queue),env)).json();
  await sync();
  assert.equal((await view()).nextChangeLocal,'14:30');
  assert.equal((await view(dates[1])).reason,'not_published');
  assert.equal(Object.keys((await view(dates[0],'all')).queues).length,12);
  now=new Date(+at+240000);
  await sync(item(238,bulletin(21,'13:12').replace('14:30','15:00')));
  assert.equal((await view()).nextChangeLocal,'15:00');
  now=new Date(+at+8*60000);
  await sync(null);
  assert.equal((await view()).checkedAt,new Date(+at+240000).toISOString());
  now=new Date(+at+25*60000);
  assert.equal((await view()).reason,'stale');
  await sync(item(238,bulletin(21,'13:30').replace('Група 6.1','Група 6.2')));
  assert.equal((await view()).reason,'new_revision_not_verified');
});
