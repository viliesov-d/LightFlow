import test from 'node:test';
import assert from 'node:assert/strict';
import { operators, trustedSource, QUEUES } from '../src/operators.mjs';
import { collectKharkiv } from '../src/kharkiv.mjs';
import { collectRivne, rivneSource, rivneBackup } from '../src/rivne.mjs';
import { collectPrykarpattia } from '../src/prykarpattia.mjs';

const dates=['2026-12-31','2027-01-01'];
const at=new Date('2026-12-31T20:00:00Z');
const get=text=>async()=>new Response(text);
const row=(label,values)=>'<tr><td>'+[label,...values].join('</td><td>')+'</td></tr>';
function rivne(values,other='',queues=QUEUES) {
  const table='<table><tr><td>Графік погодинних відключень (ГПВ)</td></tr>'+
    row('Підчерга',queues)+row('31.12.2026',values)+other+'</table>';
  return collectRivne({dates,fetcher:get(table)});
}

test('Rivne follows subqueue headers, including multiple paragraphs, and separates pending dates',async()=>{
  const values=QUEUES.map(()=>'<p>7:00-09:30</p>');
  values[0]='<p>00:00 – 01:00</p><p>21:00&nbsp;— 24:00</p>';
  const rows=await rivne(values,row('01.01.2027',QUEUES.map(()=>'Очікується')),QUEUES.toReversed());
  assert.equal(rows.length,24);
  assert.deepEqual(rows.find(r=>r.queue==='6.2').outages,[{start:'00:00',end:'01:00'},{start:'21:00',end:'24:00'}]);
  assert.ok(rows.slice(12).every(r=>r.reason==='not_published'));
  assert.deepEqual(rows[1].outages,[{start:'07:00',end:'09:30'}]);
});

test('Rivne rejects merged, repeated, missing, partial and overlapping data',async()=>{
  const ok=QUEUES.map(()=>'07:30-09:30');
  await assert.rejects(rivne(ok.slice(1)));
  await assert.rejects(rivne(ok,'',ok));
  await assert.rejects(rivne(ok.with(1,'<p rowspan="2">10:00-11:30</p>')));
  for (const value of ['Очікується','','—','08:00-11:00 10:00-14:30','7:30-25:00','11:15-12:00']) {
    assert.ok((await rivne(ok.with(2,value))).slice(0,12).every(r=>r.reason==='invalid_data'));
  }
  assert.equal((await rivne(ok,row('31.12.2026',ok)))[0].reason,'invalid_data');
});

test('Rivne fallback checks provenance and time and never fills a missing date with power-on hours',async()=>{
  const midnight=Date.parse('2026-12-30T22:00:00Z')/1000;
  const stamp='2026-12-31T19:53:00.000Z';
  const copy={regionId:'rivne',regionAffiliation:'Рівненська область',lastUpdated:stamp,
    meta:{schemaVersion:'1.0.0'},lastUpdateStatus:{status:'parsed',ok:true,code:200,at:stamp},
    preset:{sch_names:Object.fromEntries(QUEUES.map(q=>['GPV'+q,'Черга '+q]))},
    fact:{today:midnight,data:{}}};
  const run=()=>collectRivne({dates,at,fetcher:async url=>url===rivneSource
    ? new Response('',{status:503}) : Response.json(copy)});
  assert.ok((await run()).every(r=>r.reason==='not_published' && r.outages===undefined));
  const table=copy.fact.data[midnight]=Object.fromEntries(QUEUES.map(q=>['GPV'+q,
    Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,'yes']))]));
  table['GPV1.1'][1]='second';
  table['GPV1.1'][2]='first';
  const rows=await run();
  assert.equal(rows[0].sourceUrl,rivneBackup);
  assert.equal(rows[0].checkedAt,stamp);
  assert.deepEqual(rows[0].outages,[{start:'00:30',end:'01:30'}]);
  assert.equal(rows[12].reason,'not_published');
  for(const bad of [c=>c.lastUpdated='2026-12-31T19:40:00.000Z',c=>c.regionId='poltava',
    c=>c.lastUpdateStatus.ok=false,c=>c.fact.today++,c=>c.fact.data[midnight]['GPV1.1'][1]='maybe',
    c=>delete c.fact.data[midnight]['GPV1.1']]) {
    const before=structuredClone(copy);
    bad(copy);
    await assert.rejects(run(),/503/);
    Object.assign(copy,before);
  }
});

const entry=(queue,intervals=[])=>({eventDate:'31.12.2026',createdAt:'30.12.2026 18:30',
  scheduleApprovedSince:'31.12.2026 12:00',queues:{[queue]:intervals}});
const interval={from:'20:00',to:'00:00',status:1,shutdownHours:'20:00-00:00'};
const prykarpattia=make=>collectPrykarpattia({dates,fetcher:async url=>{
  const queue=new URL(url).searchParams.get('queue');
  return Response.json(make(queue));
}});

test('Prykarpattia requires a dated entry for an empty timetable and handles midnight',async()=>{
  const empty=await prykarpattia(()=>[]);
  assert.equal(empty.length,24);
  assert.ok(empty.every(r=>r.reason==='not_published'));
  const rows=await prykarpattia(q=>[entry(q,q==='1.1'?[interval]:[]),{...entry(q),eventDate:'01.01.2027'}]);
  assert.deepEqual(rows[0].outages,[{start:'20:00',end:'24:00'}]);
  assert.ok(rows.slice(1).every(r=>r.outages.length===0));
  assert.equal(rows[0].publishedAtLocal,'2026-12-31T12:00:00');
});

test('Prykarpattia refuses mixed editions, duplicate subqueues and inconsistent intervals',async()=>{
  const valid=entry('2.1');
  for (const bad of [[],[valid,valid],[entry('2.2')],[{...valid,createdAt:'31.12.2026 11:00'}],
      [{...valid,scheduleApprovedSince:'31.12.2026 12:05'}],[entry('2.1',[{...interval,status:0}])],
      [entry('2.1',[{...interval,to:'23:30'}])],[entry('2.1',[interval,interval])]]) {
    const rows=await prykarpattia(q=>q==='2.1'?bad:[entry(q)]);
    assert.ok(rows.slice(0,12).every(r=>r.reason==='invalid_data'));
    assert.ok(rows.slice(12).every(r=>r.reason==='not_published'));
  }
});

function post(id,day,first='10:00-12:00; 22:00-24:00') {
  const lines=['У четвер, '+day+', у Харківській області діють графіки погодинних відключень (ГПВ).',
    'Години відсутності електропостачання по чергам/підчергам (орієнтовно):',
    ...QUEUES.map((q,i)=>q+' '+(i?'не вимикається':first)),
    'Перелік адрес за чергами','ДЛЯ ПРОМИСЛОВОСТІ ТА БІЗНЕСУ з 00:00 до 24:00'];
  return '<div class="tgme_widget_message_wrap"><div data-post="kharkivenergy/'+id+'">'+
    '<div class="tgme_widget_message_text js-message_text">'+lines.join('<br>')+
    '</div><time datetime="2026-12-31T19:00:00+00:00"></time></div></div>';
}
const kharkiv=html=>collectKharkiv({dates,at,fetcher:get(html)});

test('Kharkiv respects dates across New Year, revision order, explicit no-outage lines and channel isolation',async()=>{
  const rows=await kharkiv(post(3,'31 грудня')+post(2,'31 грудня','08:00-10:00')+post(4,'1 січня','02:00-03:30')+
    post(5,'31 грудня').replace('kharkivenergy','other'));
  assert.equal(rows.length,24);
  assert.equal(rows[0].sourceUrl,'https://t.me/kharkivenergy/3');
  assert.deepEqual(rows[0].outages,[{start:'10:00',end:'12:00'},{start:'22:00',end:'24:00'}]);
  assert.deepEqual(rows[1].outages,[]);
  assert.deepEqual(rows[12].outages,[{start:'02:00',end:'03:30'}]);
  const op=operators.find(o=>o.id==='kharkiv');
  assert.ok(trustedSource(op,rows[0].sourceUrl));
  for (const url of ['https://t.me/kharkivenergy/1?redirect=bad','https://t.me/other/1','https://t.me/kharkivenergy/1/more'])
    assert.equal(trustedSource(op,url),false);
});

test('a broken Kharkiv update supersedes the previous schedule without guessing missing hours',async()=>{
  await assert.rejects(kharkiv('<html>no messages</html>'));
  for (const change of ['18:00:21:00','17:00-19:00; 18:00-21:00','не відомо','17:00-22:00<br>1.2 не вимикається']) {
    const rows=await kharkiv(post(1,'31 грудня')+post(2,'31 грудня',change));
    assert.ok(rows.slice(0,12).every(r=>r.reason==='invalid_data'));
    assert.ok(rows.slice(12).every(r=>r.reason==='not_published'));
  }
});
