import assert from 'node:assert/strict';
import test from 'node:test';
import { collectTernopil } from '../src/ternopil.mjs';
import { clockOf } from '../src/periods.mjs';

const dates=['2026-12-26','2026-12-27'];
function run(change=()=>{}) {
  let calls=0;
  return collectTernopil({dates,async fetcher(url,{headers}){
    const params=new URL(url).searchParams;
    assert.equal(atob(headers['X-debug-key']).replace('/',''),params.get('time'));
    assert.equal(params.get('before'),dates[1]+'T00:00:00+00:00');
    const queues=params.getAll('group[]');
    const entries=dates.map((date,i)=>({
      id:81+i,dateGraph:date+'T00:00:00Z',dateCreate:'2026-12-26T02:00:00Z',
      dataJson:Object.fromEntries(queues.map(q=>[q,{times:Object.fromEntries(Array.from({length:48},
        (_,k)=>[clockOf(30*k),i===1?'0':k===45?'10':k>45?'1':'0']))}]))
    }));
    change(entries,++calls);
    return Response.json({'hydra:totalItems':entries.length,'hydra:member':entries});
  }});
}

test('Ternopil separates switching, confirmed outages and explicit supply across midnight',async()=>{
  const rows=await run();
  assert.equal(rows.length,24);
  for (const row of rows) {
    assert.deepEqual(row.outages,row.date===dates[0]?[{start:'23:00',end:'24:00'}]:[]);
    assert.deepEqual(row.switching,row.date===dates[0]?[{start:'22:30',end:'23:00'}]:[]);
  }
  assert.deepEqual(await run(entries=>entries.splice(0)),[]);
});

test('Ternopil never mixes editions or fills a missing queue from a local variant',async()=>{
  for (const mutate of [entry=>entry.id++,entry=>entry.dataJson['3.2'].times['00:00']='1']) {
    const rows=await run(([entry],call)=>{if(call===2) mutate(entry)});
    assert.equal(rows.filter(r=>r.kind==='unknown' && r.date===dates[0]).length,12);
    assert.equal(rows.filter(r=>r.kind==='schedule' && r.date===dates[1]).length,12);
  }
  const rows=await run(([entry],call)=>{
    if (call!==1) return;
    entry.dataJson['1.1#Пд']=entry.dataJson['1.1'];
    delete entry.dataJson['1.1'];
    entry.dataJson['2.1'].times['00:00']='?';
  });
  assert.deepEqual(rows.filter(r=>r.kind==='unknown').map(r=>r.queue),['1.1','2.1']);
});
