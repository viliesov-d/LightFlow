import test from 'node:test';
import assert from 'node:assert/strict';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { CHECKS, dayKey, syncOperators } from '../src/operator-sync.mjs';
import { createWorker } from '../src/worker.mjs';
import { catalog } from '../web-data/ukraine.mjs';
import { createRelay, fetchSnapshot } from '../scripts/zaporizhzhia-relay.mjs';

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

function storage() {
  const values=new Map();
  return {async get(k){return Array.isArray(k)?new Map(k.map(id=>[id,values.get(id)])):values.get(k);},
    async put(k,v){values.set(k,JSON.parse(v));}};
}

const relayUrl='https://relay.example/zaporizhzhia.json';
const snapshot=(html=article(title,rows))=>fetchSnapshot({at,fetcher:async()=>response(html)});

test('the separate server publishes only dated official intervals and explicit unknown rows',async()=>{
  const page=article('22 ГРУДНЯ ДІЯТИМУТЬ ГПВ',rows)+article(title,rows.filter(r=>!/^1\.2:|^4\.1:/.test(r)))+
    article(title,rows);
  const served=new Date(+at-90000);
  const data=await fetchSnapshot({at,fetcher:async (url,options)=>{
    assert.equal(url,op.source);
    assert.equal(options.redirect,'error');
    return response(page,served);
  }});
  assert.equal(data.source,op.source);
  assert.equal(data.checkedAt,served.toISOString());
  assert.equal(Object.values(data.days[dates[1]]).filter(Boolean).length,12);
  assert.equal(Object.values(data.days[dates[0]]).filter(Boolean).length,10);
  for (const queue of ['1.2','4.1']) assert.equal(data.days[dates[0]][queue],null);
  assert.deepEqual(data.days[dates[0]]['1.1'],[{start:'10:00',end:'15:00'},{start:'20:30',end:'24:00'}]);
  assert.ok(!JSON.stringify(data).includes('<article'));
  await assert.rejects(snapshot('<article><h2>ПРОГНОЗ ГПВ НА 22 ГРУДНЯ</h2></article>'));
});

test('the relay refreshes 30 seconds before each four-minute Worker tick',async t=>{
  const timer=t.mock.method(globalThis,'setTimeout',()=>({unref(){}}));
  let now=new Date('2026-12-21T20:46:37.000Z');
  const sample=await snapshot();
  const relay=createRelay({now:()=>now,load:async()=>sample});
  relay.schedule();
  assert.equal(timer.mock.calls[0].arguments[1],53000);
  now=new Date('2026-12-21T20:47:32.000Z');
  await timer.mock.calls[0].arguments[0]();
  assert.equal(timer.mock.calls[1].arguments[1],238000);
});

test('relay clients cannot trigger downloads or extend the lifetime of the last successful result',async t=>{
  t.mock.method(console,'warn',()=>{});
  let now=at,loads=0;
  const relay=createRelay({now:()=>now,load:async()=>{
    if (++loads>1) throw Error('offline');
    return snapshot();
  }});
  const request=(url='/zaporizhzhia.json',method='GET')=>{
    const result={status:200};
    relay.serve({url,method},{
      setHeader(name,value){result[name]=value},
      writeHead(status){result.status=status;return this},
      end(value){result.data=JSON.parse(value)}
    });
    return result;
  };
  assert.equal(request().status,503);
  assert.equal(request('/zaporizhzhia.json?url=https://invalid.example').status,404);
  assert.equal(request(undefined,'POST').status,405);
  assert.equal(loads,0);
  await relay.refresh();
  assert.equal(request()['Cache-Control'],'no-store');
  now=new Date(+at+16*60000);
  await relay.refresh();
  assert.equal(request().data.checkedAt,at.toISOString());
  now=new Date(+at+20*60000);
  assert.equal(request().status,503);
  assert.equal(loads,2);
});

test('a relayed publication reaches the API without direct access and expires at the original deadline',async()=>{
  const data=await snapshot(article(title,[rows[0]])+article('22 ГРУДНЯ ДІЯТИМУТЬ ГПВ',rows));
  const env={SCHEDULES:storage(),ZAPORIZHZHIA_RELAY_URL:relayUrl};
  const calls=[];
  const later=m=>new Date(+at+m*60000);
  for (const minutes of [4,16]) {
    await syncOperators(env,{at:later(minutes),operators:[op],fetcher:async url=>{
      calls.push(url);
      if (url!==relayUrl) throw Error('offline');
      return Response.json(data);
    }});
  }
  assert.deepEqual(calls,[relayUrl,relayUrl]);
  const view=async (queue,date=dates[0],minutes=17)=>{
    const worker=createWorker({now:()=>later(minutes)});
    const url='https://test/api/v2/schedule?operator=zaporizhzhia&date='+date+'&queue='+queue;
    return (await worker.fetch(new Request(url),env)).json();
  };
  const current=await view('1.1');
  assert.equal(current.sourceKind,'official_relay');
  assert.equal(current.sourceUrl,op.source);
  assert.equal(current.checkedAt,at.toISOString());
  assert.equal(current.expiresAt,later(20).toISOString());
  assert.equal(current.totalOutageMinutes,510);
  assert.equal((await view('1.2')).reason,'new_revision_not_verified');
  assert.equal((await view('1.2',dates[1])).state,'future_schedule');
  assert.equal((await view('1.1',dates[0],21)).reason,'stale');
});

test('relay data cannot overwrite a newer direct revision, even if that revision removed a queue',async()=>{
  const env={SCHEDULES:storage()};
  const data=await snapshot();
  const revised=new Date(+at+240000);
  await syncOperators(env,{at:revised,operators:[op],fetcher:async()=>response(article(title,['1.1: 02:00 – 03:00']),revised)});
  env.ZAPORIZHZHIA_RELAY_URL=relayUrl;
  await syncOperators(env,{at:new Date(+at+480000),operators:[op],fetcher:async()=>Response.json(data)});
  const key=dayKey(op.id,dates[0]);
  const saved=await env.SCHEDULES.get(key);
  assert.deepEqual(saved.byQueue['1.1'].outages,[{start:'02:00',end:'03:00'}]);
  assert.equal(saved.byQueue['1.2'].reason,'new_revision_not_verified');
  assert.equal((await env.SCHEDULES.get(CHECKS))[key].times['1.1'],revised.toISOString());
});

test('invalid, future, expired or unavailable relay data falls back to the operator',async t=>{
  t.mock.method(console,'warn',()=>{});
  const valid=await snapshot();
  const table=valid.days[dates[0]];
  for (const patch of [
    {source:'https://wrong.example/'},{checkedAt:new Date(+at+1000).toISOString()},
    {checkedAt:new Date(+at-1200000).toISOString()},{days:{}},{days:{'2026-12-20':table}},
    {days:{[dates[0]]:{'1.1':null}}},{days:{[dates[0]]:{...table,'2.1':[]}}},
    {days:{[dates[0]]:{...table,'1.1':[{start:'10:00',end:'26:00'}]}}},null
  ]) {
    const calls=[];
    const records=await op.collect({dates,at,relayUrl,fetcher:async url=>{
      calls.push(url);
      if (url===relayUrl) return patch ? Response.json({...valid,...patch}) : new Response('',{status:503});
      return response(article(title,rows));
    }});
    assert.deepEqual(calls,[relayUrl,op.source]);
    assert.ok(records.every(row=>row.sourceKind==='official_media'));
  }
});

test('a timed-out download retries once with a fresh 30-second deadline and logs only the category',async t=>{
  const warn=t.mock.method(console,'warn',()=>{});
  const timers=t.mock.method(AbortSignal,'timeout',()=>new AbortController().signal);
  const signals=[];
  const report=await syncOperators({SCHEDULES:storage()},{at,operators:[op],fetcher:async (url,{signal})=>{
    signals.push(signal);
    if (signals.length===1) throw new DOMException('private fetch details','TimeoutError');
    return response(article(title,rows));
  }});
  assert.equal(report[op.id][0].outcome,'verified');
  assert.deepEqual(timers.mock.calls.map(call=>call.arguments[0]),[30000,30000]);
  assert.notEqual(signals[0],signals[1]);
  assert.equal(warn.mock.callCount(),1);
  assert.deepEqual(JSON.parse(warn.mock.calls[0].arguments[0]),{operator:op.id,retry:true,reason:'source_timeout'});
});

test('two timeouts while reading the body keep the old check time and report source_timeout',async t=>{
  t.mock.method(console,'warn',()=>{});
  t.mock.method(console,'error',()=>{});
  const env={SCHEDULES:storage()};
  await syncOperators(env,{at,operators:[op],fetcher:async()=>response(article(title,rows))});
  const later=new Date(+at+240000);
  let calls=0;
  t.mock.method(AbortSignal,'timeout',()=>AbortSignal.abort(new DOMException('Timed out','TimeoutError')));
  const report=await syncOperators(env,{at:later,operators:[op],fetcher:async()=>{
    calls++;
    return response(new ReadableStream({start(controller){
      controller.error(new DOMException('Interrupted','AbortError'));
    }}),later);
  }});
  assert.equal(calls,2);
  assert.equal(report[op.id][0].outcome,'retained_previous_until_stale');
  assert.ok(report[op.id].every(item=>item.reason==='source_timeout'));
  assert.equal((await env.SCHEDULES.get(CHECKS))[dayKey(op.id,dates[0])].times['1.1'],at.toISOString());
  const worker=createWorker({now:()=>new Date(+at+21*60000)});
  const request=new Request('https://test/api/v2/schedule?operator=zaporizhzhia&date='+dates[0]+'&queue=1.1');
  assert.equal((await (await worker.fetch(request,env)).json()).reason,'stale');
});

test('a transient network or server failure can recover on the second download',async t=>{
  t.mock.method(console,'warn',()=>{});
  for (const failure of [()=>{throw TypeError('fetch failed')},()=>new Response('',{status:503})]) {
    let calls=0;
    const result=await op.collect({dates,at,fetcher:async()=>++calls===1 ? failure() : response(article(title,rows))});
    assert.equal(calls,2);
    assert.equal(result.filter(row=>row.kind==='schedule').length,12);
  }
});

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
  const env={SCHEDULES:storage()};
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

test('permanent errors, rate limits, stale and unrelated pages fail without retrying',async()=>{
  for (const page of [response('<html>error</html>'),response(article(title,rows),new Date(+at-3600000)),
    new Response('',{status:403}),new Response('',{status:429}),new Response('',{status:503,headers:{'Retry-After':'120'}})]) {
    let calls=0;
    await assert.rejects(op.collect({dates,at,fetcher:async()=>{calls++;return page;}}));
    assert.equal(calls,1);
  }
});

test('the configured KATOTTG prefix covers only Zaporizhzhia district',()=>{
  const {places,areas}=JSON.parse(catalog);
  const district=places.filter(([id])=>id.startsWith(op.regions[0]));
  assert.equal(district.length,283);
  assert.ok(district.every(([id])=>areas[id.slice(0,9)][1]==='Запорізький'));
});
