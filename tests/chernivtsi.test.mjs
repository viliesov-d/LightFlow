import test from 'node:test';
import assert from 'node:assert/strict';
import { chernivtsiGroups, collectChernivtsi } from '../src/chernivtsi.mjs';
import { viewSchedule } from '../src/worker.mjs';

const dates=['2026-12-26','2026-12-27'];
const on='<u>з</u>',off='<o>в</o>',maybe='<s>мз</s>';
const row=(q,cells)=>'<div id="inf'+q+'" data-id="'+q+'">'+cells+'</div>';
function table(day,cells) {
  const labels=chernivtsiGroups.map(q=>'<li id="grp'+q+'" data-id="'+q+'">Група<b>'+q+'</b></li>');
  const hours=Array.from({length:24},(_,i)=>{
    const h=String(i).padStart(2,'0');
    return '<u><b>'+h+'<em>:00</em></b><u>'+h+'<em>:30</em></u></u>';
  });
  return '<div id="gsv" highlight="0"><ul><p>'+day+'.12.2026\n</p>'+labels.join('')+'</ul><div><p>'+
    hours.join('')+'</p>'+chernivtsiGroups.map(q=>row(q,q==='12'?cells:on.repeat(48))).join('')+'</div></div>';
}
const run=html=>collectChernivtsi({dates,fetcher:()=>new Response(html)});

test('Chernivtsi keeps group 12, distinguishes possible supply and never carries today into tomorrow',async()=>{
  const first=table(26,on.repeat(45)+off+off+maybe);
  const rows=await run(first);
  assert.equal(rows.length,12);
  assert.deepEqual(rows[0].outages,[]);
  const at=new Date('2026-12-26T21:40:00Z');
  const view=viewSchedule({...rows[11],checkedAt:at.toISOString()},dates[0],at,'12','chernivtsi');
  assert.equal(view.state,'possible_off');
  assert.equal(view.totalOutageMinutes,60);
  assert.deepEqual(view.outages,[{start:'22:30',end:'23:30'}]);
  const revised=await run(table(26,on.repeat(48))+table(27,on.repeat(47)+off));
  assert.deepEqual(revised[11].outages,[]);
  assert.deepEqual(revised[23].outages,[{start:'23:30',end:'24:00'}]);
  assert.equal(revised[23].date,dates[1]);
});

test('Chernivtsi rejects damaged cells, duplicate groups and shifted hours',async()=>{
  for (const bad of [table(26,on.repeat(47)),table(26,on.repeat(47)+'<u>?</u>'),
      table(26,on.repeat(48))+row('12',on.repeat(48))]) {
    const rows=await run(bad);
    assert.equal(rows[0].kind,'schedule');
    assert.equal(rows[11].kind,'unknown');
  }
  const first=table(26,on.repeat(48));
  assert.ok((await run(first.replace('01<em>','02<em>'))).every(r=>r.kind==='unknown'));
  assert.deepEqual(await run(table(25,on.repeat(48))),[]);
});
