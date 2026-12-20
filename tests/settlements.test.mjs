import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { settlements } from '../src/settlements.mjs';
import { landingResponse } from '../src/landing.mjs';
import { houseLookupScript } from '../src/location-picker.mjs';
import directory from '../src/address-directory.json' with {type:'json'};
import { QUEUES } from '../src/worker.mjs';

test('settlements include all four districts and preserve unique official codes',()=>{
  assert.equal(settlements.length,854);
  assert.equal(new Set(settlements.map(s=>s.id)).size,settlements.length);
  assert.equal(new Set(settlements.map(s=>s.district)).size,4);
  assert.equal(settlements.filter(s=>s.type==='місто').length,16);
  assert.ok(settlements.every(s=>s.id.startsWith('UA71')&&s.name&&s.community&&s.district&&!('queue' in s)));
});
test('settlement suggestions start at three letters and address lookup stays on the site',async()=>{
  const html=await landingResponse().text();
  assert.match(html,/id="settlement-search"/);
  assert.match(html,/id="settlement-select" class="options" role="listbox"/);
  assert.match(html,/combobox\('settlement','settlement-select',3,/);
  assert.match(html,/id="queue-select"/);
  assert.match(html,/id="queue-overview"/);
  assert.match(html,/id="all-queues"/);
  assert.match(html,/id="street-search"/);
  assert.match(html,/id="house"/);
  assert.match(html,/id="use-address"/);
  assert.match(html,/const storagePrefix = 'lightflow\.'/);
  assert.doesNotMatch(html,/cherkasyoblenergo\.com\/off/);
});

test('all addresses use known settlement codes and only their listed queues',()=>{
  const codes=new Set(settlements.map(s=>s.id));
  const used=new Set();
  assert.ok(directory.start<=directory.asOf && directory.asOf<directory.end);
  for(const [code,{queues,streets}] of Object.entries(directory.places)){
    assert.ok(codes.has(code),code);
    assert.ok(queues.length>0);
    assert.deepEqual(queues,QUEUES.filter(q=>queues.includes(q)),code);
    queues.forEach(q=>used.add(q));
    for(const [street,entries] of Object.entries(streets)){
      assert.ok(street.trim() && Object.keys(entries).length);
      for(const [q,numbers] of Object.entries(entries)){
        assert.ok(queues.includes(q),code+' '+street+' '+q);
        assert.equal(typeof numbers,'string');
      }
    }
  }
  assert.deepEqual([...used].sort(),QUEUES);
});

test('filtering distinguishes communities, two-queue villages and missing entries',()=>{
  const queues=(name,community)=>{
    const item=settlements.find(s=>s.name===name && s.community===community);
    return directory.places[item.id]?.queues;
  };
  assert.deepEqual(queues('Леськи','Леськівська'),['2.1','5.1']);
  assert.deepEqual(queues('Михайлівка','Михайлівська'),['6.2']);
  assert.deepEqual(queues('Михайлівка','Канівська'),['1.2']);
  assert.deepEqual(queues('Мала Маньківка','Маньківська'),['5.2']);
  assert.deepEqual(queues('Полствин','Степанецька'),['1.2']);
  assert.deepEqual(queues('Веселий Хутір','Чорнобаївська'),['2.1']);
  assert.equal(queues('Оршанець','Черкаська'),undefined);
});

test('historical hints are distinct from official queues and never merge namesakes',()=>{
  const codes=new Set(settlements.map(s=>s.id));
  for(const [id,hints] of Object.entries(directory.suggestions)){
    assert.ok(codes.has(id),id);
    assert.equal(directory.places[id],undefined,id);
    assert.ok(hints.length && hints.every(q=>QUEUES.includes(q)),id);
    assert.equal(new Set(hints).size,hints.length);
  }
  const hints=(name,community)=>directory.suggestions[settlements.find(s=>s.name===name && s.community===community).id];
  assert.deepEqual(hints('Скаливатка','Ватутінська'),['1.1']);
  assert.deepEqual(hints('Драбове-Барятинське','Драбівська'),['3.1','6.1']);
  assert.deepEqual(hints('Тарасівка','Тальнівська'),['1.2']);
  assert.equal(hints('Тарасівка','Шевченківська'),undefined);
});

test('house lookup preserves fractions, ranges, suffixes and conflicting matches',()=>{
  const {normalizeHouse,houseQueues}=runInNewContext(houseLookupScript+'\n({normalizeHouse,houseQueues})');
  const lookup=(entries,n)=>[...houseQueues(entries,normalizeHouse(n))];
  const city=settlements.find(s=>s.name==='Черкаси');
  const boulevard=directory.places[city.id].streets['бул. Шевченка'];
  assert.deepEqual(lookup(boulevard,'279'),['1.1']);
  assert.deepEqual(lookup(boulevard,'№ 112 / 2'),['4.1']);
  assert.deepEqual(lookup(boulevard,'367'),['2.1','3.1']);
  assert.deepEqual(lookup(boulevard,'9797'),[]);
  const street={'1.1':'1-74','2.1':'60А,77','3.1':''};
  assert.deepEqual(lookup(street,'60-a'),['2.1']);
  assert.deepEqual(lookup(street,'60'),['1.1']);
  assert.deepEqual(lookup(street,'74'),['1.1']);
  assert.deepEqual(lookup(street,'75'),[]);
});
