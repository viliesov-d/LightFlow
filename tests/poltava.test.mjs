import test from 'node:test';
import assert from 'node:assert/strict';
import { collectPoltava, parsePoltava, poltavaSource, poltavaBackup } from '../src/poltava.mjs';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { createWorker } from '../src/worker.mjs';
import { groupDay } from '../src/periods.mjs';

const op=operators.find(o=>o.id==='poltava');
const at=new Date('2026-12-21T08:10:00Z');
const dates=['2026-12-21','2026-12-22'];
const time=i=>String(Math.floor(i/2)).padStart(2,'0')+(i%2?':30':':00');
function table(day=21) {
  const rows=QUEUES.map(q=>{
    const cells=Array.from({length:48},(_,i)=>{
      const state=i===18||i===19||i===47 ? 2 : i===20 ? 3 : 1;
      return '<td class="gpv-c gpv-s'+state+' gpv-h" title="'+q+': '+time(i)+'–'+time(i+1)+' — опис"></td>';
    });
    return '<tr><td class="gpv-q">'+q+'</td>'+cells.join('')+'</tr>';
  });
  return '<b>'+day+' грудня 2026 року</b><p class="gpv-title">Черги</p><table class="gpv-table">'+rows.join('')+'</table>';
}
const daily=table();
const fixture=({current=daily,next='',notices=[],copy=null}={})=>async(url,options)=>{
  if (url.startsWith('https://raw.githubusercontent.com/')) return Response.json(copy);
  assert.equal(options.method,'POST');
  const date=JSON.parse(options.body.get('seldate')).date_in;
  assert.ok(['21-12-2026','22-12-2026'].includes(date));
  if (url.endsWith('/unloading-info.php')) return Response.json(notices);
  assert.equal(url,'https://www.poe.pl.ua/customs/newgpv-info.php');
  if (date==='22-12-2026') return new Response(next);
  return current===null ? new Response(null,{status:503}) : new Response(current);
};
const run=opts=>collectPoltava({at,dates,fetcher:fixture(opts)});
test('Poltava accepts exact links and twelve queues for UA53 only',()=>{
  assert.deepEqual(op.regions,['UA53']);
  assert.deepEqual(op.queues,QUEUES);
  for(const url of [poltavaSource,poltavaBackup]){
    assert.ok(trustedSource(op,url));
    assert.ok(!trustedSource(op,url+'?other'));
    assert.ok(!trustedSource(operators.find(o=>o.id==='dtek-kyiv-region'),url));
  }
});
test('Poltava reads 48 slots per queue and separates switching from outages',async()=>{
  const rows=await run({next:table(22)});
  assert.equal(rows.length,24);
  for (const row of rows) {
    assert.equal(row.sourceUrl,poltavaSource);
    assert.deepEqual(row.outages,[{start:'09:00',end:'10:00'},{start:'23:30',end:'24:00'}]);
    assert.deepEqual(row.switching,[{start:'10:00',end:'10:30'}]);
  }
  assert.equal(rows.filter(r=>r.date===dates[1]).length,12);
  assert.equal((await run()).length,12);
});
test('Poltava rejects wrong dates, duplicate queues, shifted or missing cells and unknown codes',()=>{
  for(const damaged of [table(22),daily.replace('>6.2<','>1.1<'),daily.replace('00:30–01:00','01:00–01:30'),
    daily.replace(/<td class="gpv-c .*?<\/td>/,''),daily.replace('gpv-s1','gpv-s9'),daily+daily]) {
    assert.throws(()=>parsePoltava(damaged,dates[0]));
  }
  assert.throws(()=>groupDay([{start:'09:00',end:'10:00'}],[{start:'09:30',end:'10:30'}]));
});
test('active emergency overrides the table, industrial restrictions do not',async()=>{
  const alert={unloaddata:'21-12-2026',beginhour:10,beginminute:0,endhour:11,endminute:0};
  for (const [unloadingtypeid,kind] of [[1,'suspended'],[2,'suspended'],[5,'schedule']]){
    const rows=await run({notices:[{...alert,unloadingtypeid}]});
    assert.equal(rows.length,12);
    assert.ok(rows.every(r=>r.kind===kind));
  }
});
function snapshot() {
  const stamp='2026-12-21T08:04:00.000Z';
  const day=Object.fromEntries(QUEUES.map(q=>['GPV'+q,Object.fromEntries(Array.from({length:24},
    (_,i)=>[i+1,i===9?'no':i===10?'mfirst':'yes']))]));
  return {regionId:'poltava',regionAffiliation:'Полтава та обл.',meta:{schemaVersion:'1.0.0'},
    lastUpdateStatus:{status:'parsed',code:200,ok:true,at:stamp},lastUpdated:stamp,
    fact:{today:1797804000,data:{1797804000:day}},attention:{text:'ГПВ'}};
}
test('the regional backup never extends the scrape time or replaces a damaged revision',async()=>{
  const copy=snapshot();
  const rows=await run({current:null,copy});
  assert.equal(rows[0].sourceUrl,poltavaBackup);
  assert.equal(rows[0].checkedAt,copy.lastUpdated);
  assert.deepEqual(rows[0].switching,[{start:'10:00',end:'10:30'}]);
  assert.equal((await run({current:table(22),copy}))[0].kind,'unknown');
  for (const change of [s=>s.regionId='kyiv-region',s=>s.lastUpdated='2026-12-21T07:01:00.000Z',
    s=>s.attention.text='Діє ГАВ',s=>delete s.fact.data[s.fact.today]['GPV1.1']]){
    const bad=snapshot();change(bad);
    assert.ok((await run({current:null,copy:bad})).every(r=>r.kind==='unknown'));
  }
});
test('Poltava v2 keeps switching and expiry through sync and excludes it from outage totals',async()=>{
  const values=new Map();
  const get=k=>JSON.parse(values.get(k)??'null');
  const env={SCHEDULES:{put:async(k,v)=>values.set(k,v),get:async k=>Array.isArray(k)?new Map(k.map(id=>[id,get(id)])):get(k)}};
  const operators=[op];
  await syncOperators(env,{at,operators,fetcher:fixture()});
  const worker=createWorker({operators,now:()=>at});
  const view=async date=>(await worker.fetch(new Request('https://local.test/api/v2/schedule?operator=poltava&queue=1.1&date='+date),env)).json();
  const data=await view(dates[0]);
  assert.equal(data.state,'switching');
  assert.equal(data.nextChangeLocal,'10:30');
  assert.equal(data.totalOutageMinutes,90);
  assert.equal(data.expiresAt,'2026-12-21T08:30:00.000Z');
  assert.equal((await view(dates[1])).reason,'not_published');
});
