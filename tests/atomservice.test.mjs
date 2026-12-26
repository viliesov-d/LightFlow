import test from 'node:test';
import assert from 'node:assert/strict';
import { atomSource, collectAtomservice } from '../src/atomservice.mjs';
import { clockOf } from '../src/periods.mjs';
import { operators } from '../src/operators.mjs';
import { createWorker } from '../src/worker.mjs';
import { syncOperators } from '../src/operator-sync.mjs';

const dates=['2026-12-27','2026-12-28'];
const at=new Date('2026-12-27T11:30:00Z');
const op=operators.find(o=>o.id==='atomservice');
const cells=()=>['1','2','2','3',...Array(570).fill('0'),'4','4'];

function page(records=[{date:dates[0],data:cells()}]) {
  const header=Array.from({length:48},(_,i)=>'<td>'+clockOf(i*30)+'<br>'+clockOf((i+1)%48*30)+'</td>');
  const rows=op.queues.map((_,i)=>{
    const label=(Math.floor(i/2)+1)+(i%2?'-ІІ':'-І');
    const slots=header.map((_,j)=>"<td class='color-cell_new' data-cell-index='"+(48*i+j)+"'></td>");
    return "<tr><td><div class='big'>"+label+"</div></td>"+slots.join('')+'</tr>';
  });
  const legend=['Застосовується перемикання','Відсутнє електропостачання','Застосовується перемикання','Можливе відключення'];
  return '<title>ДПЕМ ПрАТ «Атомсервіс»</title><table id="dataTable_ch"><tr>'+header.join('')+'</tr>'+rows.join('')+'</table>'+
    legend.map((s,i)=>"<span style=\"background-image:url('./chergi/table/img/"+(i+1)+".png');\"></span> "+s).join('')+
    '\nrecords = '+JSON.stringify(records)+';\n';
}
const collect=html=>collectAtomservice({dates,fetcher:async()=>new Response(html)});

test('Atomservice preserves all five cell meanings and selects dates independently of page order',async()=>{
  const data=cells();
  const rows=await collect(page([{date:dates[1],data:data.map(()=>'0')},{date:dates[0],data}]));
  assert.equal(rows.length,24);
  assert.deepEqual(rows[0].switching,[{start:'00:00',end:'00:30'},{start:'01:30',end:'02:00'}]);
  assert.deepEqual(rows[0].outages,[{start:'00:30',end:'01:30'}]);
  assert.equal(rows[11].queue,'6.2');
  assert.deepEqual(rows[11].possible,[{start:'23:00',end:'24:00'}]);
  assert.deepEqual(rows[23].possible,[]);
  assert.deepEqual(rows[23].outages,[]);
});

test('Atomservice refuses changed rows, columns, legend, cell indices and old archives',async()=>{
  for (const [from,to] of [['1-ІІ','1-І'],['00:00<br>00:30','00:30<br>01:00'],
    ['Можливе відключення','Невідомо'],["index='55'","index='54'"],[dates[0],'2026-12-26']]) {
    await assert.rejects(collect(page().replace(from,to)));
  }
});

test('incomplete, unknown and duplicate days cannot be reported as uninterrupted supply',async()=>{
  const day={date:dates[0],data:cells()};
  for (const list of [[day,day],[{...day,data:day.data.slice(1)}],[{...day,data:day.data.with(3,'9')}]]) {
    const rows=await collect(page(list));
    assert.ok(rows.slice(0,12).every(r=>r.kind==='unknown' && r.reason==='invalid_data'));
    assert.ok(rows.slice(12).every(r=>r.kind==='unknown' && r.reason==='not_published'));
  }
});

test('the API preserves possible outages and switching in both the overview and full schedule',async()=>{
  const kv=new Map();
  const env={SCHEDULES:{get:async k=>Array.isArray(k)?new Map(k.map(key=>[key,kv.get(key)])):kv.get(k),
    put:async(k,v)=>kv.set(k,JSON.parse(v))}};
  let calls=0;
  await syncOperators(env,{at,operators:[op],fetcher:async url=>{
    assert.equal(url,atomSource);
    calls++;
    return new Response(page());
  }});
  assert.equal(calls,1);
  const worker=createWorker({now:()=>at,operators:[op]});
  const read=async queue=>(await worker.fetch(new Request('https://local/api/v2/schedule?operator=atomservice&date='+dates[0]+'&queue='+queue,
    {headers:{'X-LightFlow-Sources':'1'}}),env)).json();
  const overview=await read('all');
  assert.deepEqual(overview.alerts['1.1'].map(s=>s.state),['switching','switching']);
  assert.deepEqual(overview.queues['6.2'],[]);
  const detail=(await read('6.2')).choices[0];
  assert.equal(detail.trust,'official');
  assert.equal(detail.periods.at(-1).state,'possible_off');
  assert.deepEqual(overview.alerts['6.2'],[detail.periods.at(-1)]);
});
