import test from 'node:test';
import assert from 'node:assert/strict';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { createWorker } from '../src/worker.mjs';
import { catalog } from '../web-data/ukraine.mjs';

const op=operators.find(o=>o.id==='zaporizhzhia');
const at=new Date('2026-12-21T14:55:00Z');
const dates=['2026-12-21','2026-12-22'];
const title='ОНОВЛЕНО ГПВ НА 21 ГРУДНЯ ПО ЗАПОРІЗЬКІЙ ОБЛАСТІ (оновлено 16:46)';
const article=(heading,lines)=>'<article id="post-123"><h2>'+heading+'</h2><div class="content">'+
  '<p>Години відсутності електропостачання по чергам (підчергам) (з урахуванням 30 хвилин на перемикання):</p>'+
  '<p>'+lines.join('<br />')+'</p></div></article>';
const rows=QUEUES.map(q=>q+': 10:00 &#8211; 15:00, 20:30 – 24:00');
const response=(html,when=at)=>new Response(html,{headers:{date:when.toUTCString()}});
const read=html=>op.collect({dates,at,fetcher:async()=>response(html)});

test('one request reads the latest official revision for each day, including yesterday’s late announcement',async()=>{
  let calls=0;
  const html=article(title,rows)+article('22 ГРУДНЯ ПО ЗАПОРІЗЬКІЙ ОБЛАСТІ ДІЯТИМУТЬ ГПВ',['2.1: 00:00 – 03:00'])+
    article(title.replace('16:46','23:16'),['1.1: 01:00 – 06:00']);
  const records=await op.collect({dates,at,fetcher:async url=>{
    calls++;
    assert.equal(url,op.source);
    return response(html);
  }});
  assert.equal(calls,1);
  assert.equal(records.filter(r=>r.date===dates[0] && r.kind==='schedule').length,12);
  assert.deepEqual(records[0].outages,[{start:'10:00',end:'15:00'},{start:'20:30',end:'24:00'}]);
  assert.deepEqual(records.find(r=>r.date===dates[1] && r.queue==='2.1').outages,[{start:'00:00',end:'03:00'}]);
  assert.ok(trustedSource(op,op.source));
  assert.ok(!trustedSource(op,op.source+'other'));
});

test('an aggregate forecast does not publish tomorrow and dates roll over in Kyiv',async()=>{
  const forecast='<article><h2>ПРОГНОЗ ГПВ НА 22 ГРУДНЯ</h2><p>з 00:00 до 06:00 – 1 черга</p></article>';
  assert.equal((await read(forecast+article(title,rows))).length,12);
  const newYear=new Date('2026-12-31T17:00:00Z');
  const result=await op.collect({at:newYear,dates:['2026-12-31','2027-01-01'],fetcher:async()=>
    response(article('1 СІЧНЯ ПО ЗАПОРІЗЬКІЙ ОБЛАСТІ ДІЯТИМУТЬ ГПВ',rows),newYear)});
  assert.equal(result.length,12);
  assert.ok(result.every(r=>r.date==='2027-01-01'));
});

test('missing, duplicate and malformed rows never inherit intervals from an older post',async()=>{
  const updated=article(title,['1.1: 22:00 – 24:00','1.2: 25:00 – 26:00',rows[2],rows[2],'2.2: 06:00 – 08:00, 07:00 – 09:00']);
  const values=new Map();
  const kv={async get(k){return Array.isArray(k)?new Map(k.map(id=>[id,values.get(id)])):values.get(k);},
    async put(k,v){values.set(k,JSON.parse(v));}};
  const env={SCHEDULES:kv};
  const sync=html=>syncOperators(env,{at,operators:[op],fetcher:async()=>response(html)});
  const worker=createWorker({now:()=>at});
  const view=async q=>(await worker.fetch(new Request('https://test/api/v2/schedule?operator=zaporizhzhia&date='+dates[0]+'&queue='+q),env)).json();
  await sync(article(title,rows));
  assert.equal((await view('1.1')).totalOutageMinutes,510);
  await sync(updated+article(title,rows));
  const all=await view('all');
  assert.deepEqual(all.queues['1.1'],[{start:'22:00',end:'24:00'}]);
  for(const q of QUEUES.slice(1)){
    assert.equal(all.queues[q],null);
    assert.equal(all.reasons[q],'new_revision_not_verified');
  }
});

test('unavailable, stale or unrelated pages cannot refresh the schedule',async()=>{
  await assert.rejects(read('<html>error</html>'));
  await assert.rejects(op.collect({dates,at,fetcher:async()=>response(article(title,rows),new Date(+at-3600000))}));
  await assert.rejects(op.collect({dates,at,fetcher:async()=>new Response('',{status:503})}));
});

test('the configured KATOTTG prefix covers only Zaporizhzhia district',()=>{
  const {places,areas}=JSON.parse(catalog);
  const district=places.filter(([id])=>id.startsWith(op.regions[0]));
  assert.equal(district.length,283);
  assert.ok(district.every(([id])=>areas[id.slice(0,9)][1]==='Запорізький'));
});
