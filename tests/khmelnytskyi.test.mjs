import test from 'node:test';
import assert from 'node:assert/strict';
import { collectKhmelnytskyi, khmelnytskyiSource } from '../src/khmelnytskyi.mjs';
import { QUEUES } from '../src/operators.mjs';

const dates=['2026-12-26','2026-12-27'];
const post=(day,body)=>'<p>За розпорядженням НЕК «Укренерго» '+day+'.12.2026 р. на Хмельниччині будуть застосовані графіки погодинних відключень (ГПВ).</p>'+
  '<p>Години відсутності електроенергії:&nbsp;</p><p>'+body+'</p><hr />';
const run=body=>collectKhmelnytskyi({dates,fetcher:url=>{
  assert.equal(url,khmelnytskyiSource);
  return new Response('<div class="post">'+body+'</div>');
}});
const row='Підчерга 1.1 – 20:00-22:00.';

test('Khmelnytskyi separates dated bulletins, explicit supply, corrections and omissions',async()=>{
  const full=QUEUES.map(q=>q==='1.1'?row:'Підчерга '+q+' – вимкнень немає.').join('<br />');
  const today=await run(post(26,full)+post(24,row));
  assert.equal(today.length,12);
  assert.deepEqual(today[0].outages,[{start:'20:00',end:'22:00'}]);
  assert.deepEqual(today[1].outages,[]);
  const both=await run(post(27,full)+post(26,'Підчерга 1.1 – 00:00-01:00, 22:30-24:00.'));
  assert.deepEqual(both[0].outages,[{start:'00:00',end:'01:00'},{start:'22:30',end:'24:00'}]);
  assert.equal(both[1].kind,'unknown');
  assert.deepEqual(both.slice(12).map(r=>r.date),Array(12).fill(dates[1]));
});

test('Khmelnytskyi rejects ambiguous revisions and malformed rows',async()=>{
  for (const bad of [row+'<br>'+row,row+' 12:',row.replace('22:00','25:00'),row.replace('22:00','19:00')]) {
    const rows=await run(post(26,bad+'<br>Підчерга 1.2 – вимкнень немає.'));
    assert.equal(rows[0].kind,'unknown');
    assert.equal(rows[1].kind,'schedule');
  }
  assert.ok((await run(post(26,row)+post(26,row))).every(r=>r.kind==='unknown'));
  assert.deepEqual(await run(post(25,row)),[]);
});
