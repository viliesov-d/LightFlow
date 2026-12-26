import test from 'node:test';
import assert from 'node:assert/strict';
import { operators } from '../src/operators.mjs';
import { chooseSources,scheduleSources } from '../src/source-choice.mjs';
import { budeSource,gpvSource } from '../src/vinnytsia.mjs';

const op=operators.find(o=>o.id==='vinnytsia');
const at=new Date('2026-12-26T16:00:00Z'), date='2026-12-26', queue='1.1';
const time=m=>new Date(+at+m*60000).toISOString();
const a={operator:op.id,date,queue,sourceUrl:budeSource,sourceKind:'bude',kind:'schedule',
  outages:[{start:'10:00',end:'11:00'}],checkedAt:time(-3)};
const b={...a,sourceKind:'gpv',sourceUrl:gpvSource,checkedAt:time(-8)};
const other={...b,outages:[{start:'10:00',end:'11:30'}]};
const pick=rows=>chooseSources(op,rows,date,queue,at)?.choices;

test('a single public copy, including an explicit empty day, is unconfirmed',()=>{
  assert.equal(pick([a])[0].trust,'single');
  assert.equal(pick([b])[0].trust,'single');
  assert.equal(pick([{...a,outages:[]}])[0].trust,'single');
  assert.equal(pick([a,a])[0].trust,'single');
  assert.equal(pick([]),undefined);
});

test('matching schedules collapse to one option using the oldest verification',()=>{
  const views=pick([a,b]);
  assert.equal(views.length,1);
  assert.equal(views[0].trust,'matched');
  assert.equal(views[0].refs.length,2);
  assert.equal(views[0].checkedAt,time(-8));
  assert.equal(views[0].expiresAt,time(12));
});

test('different copies remain separate, and an official source takes priority',()=>{
  assert.deepEqual(pick([other,a]).map(v=>v.trust),['conflict','conflict']);
  const official={...other,sourceUrl:op.source,sourceKind:'official_table'};
  const views=pick([a,official]);
  assert.equal(views.length,2);
  assert.equal(views[0].trust,'official');
  const copies=[other,a].map(row=>({...row,queues:{[queue]:row.outages}}));
  assert.equal(scheduleSources(op,copies,null,date,queue,at).choices.length,2);
  assert.equal(scheduleSources(op,copies,null,date,'1.2',at),null);
});

test('stale data is usable only on its own day when no fresh data is available',()=>{
  const old={...a,checkedAt:time(-20)};
  assert.equal(pick([old])[0].trust,'stale');
  assert.equal(pick([old])[0].expiresAt,null);
  assert.deepEqual(pick([old,other]).map(v=>v.trust),['single']);
  assert.equal(pick([{...a,stale:true}])[0].trust,'stale');
  const next='2026-12-27';
  assert.equal(chooseSources(op,[{...old,date:next}],next,queue,at),null);
});

test('ignore invalid times, foreign sources, bad periods, other queues and other days',()=>{
  for (const fields of [{checkedAt:time(1)},{sourceUrl:'https://example.org/'},{operator:'rivne'},
    {sourceKind:'official_table'},{queue:'6.2'},{date:'2026-12-25'},{outages:[{start:'12:30',end:'10:00'}]}])
    assert.equal(pick([{...a,...fields}]),undefined);
});
