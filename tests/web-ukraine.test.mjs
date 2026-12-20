import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext, Script } from 'node:vm';
import { createWorker } from '../src/worker.mjs';
import { settlements } from '../src/settlements.mjs';
import directory from '../src/address-directory.json' with {type:'json'};
import { nationalSearch } from '../src/ukraine-search.mjs';
import { catalogURL } from '../src/web-directory.mjs';

const site = createWorker();
const get = path => site.fetch(new Request('https://lightflow.test'+path),{});
const data = await (await get(catalogURL)).json();
const index = runInNewContext(nationalSearch+'\nprepareCatalog')(data);
const names = (query,region) => Array.from(index.find(query,region),p=>p.name);

test('both web entry points offer nationwide search without preloading addresses', async()=>{
  const main=await get('/');
  assert.equal(main.headers.has('x-robots-tag'),false);
  const root=await main.text();
  assert.match(root,/id="region-select"/);
  assert.match(root,/id="no-coverage"/);
  assert.ok(root.includes(catalogURL));
  assert.doesNotMatch(root,/"streets":|noindex/);
  const res = await get('/ukraine');
  assert.match(res.headers.get('x-robots-tag'),/noindex/);
  const html = await res.text();
  new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  assert.match(html,/id="region-select"/);
  assert.ok(html.includes(catalogURL));
  assert.ok(!html.includes('"streets":'));
  assert.ok(!html.includes('бул. Шевченка'));
  assert.ok(!html.includes('вул. Хрещатик'));
  assert.ok(!html.includes('UA48040230080020671'));
  assert.equal((await get('/ukraine/')).status,200);
  assert.equal((await get('/ukraine/not-found')).status,404);
  assert.match((await get(catalogURL)).headers.get('cache-control'),/max-age/);
});

test('the 07.07.2026 directory covers 27 regions and exactly 29,703 distinct settlement codes',()=>{
  assert.equal(data.edition,'2026-07-07');
  assert.equal(index.places.length,29703);
  const codes=new Map(index.places.map(p=>[p.id,p]));
  assert.equal(codes.size,29703);
  const regions=new Set(index.places.map(p=>p.region));
  assert.deepEqual(regions,new Set(Object.keys(data.regions)));
  assert.equal(regions.size,27);
  for(const p of index.places) {
    assert.match(p.id,/^UA\d{17}$/);
    assert.ok(p.name && p.caption && !p.caption.includes('undefined'));
  }
  for(const {id,name} of settlements) assert.equal(codes.get(id)?.name,name);
  assert.equal(index.places.filter(p=>p.region==='UA71').length,854);
  for(const code of regions) {
    const sample=index.places.find(p=>p.region===code);
    const results=index.find(sample.name,code);
    assert.ok(results.every(r=>r.region===code) && results.some(r=>r.id===sample.id),code);
  }
});

test('short names, aliases, punctuation and community filters do not lose homonyms',()=>{
  assert.deepEqual(names('яр'),['Яр','Яр']);
  assert.deepEqual(names('Ас'),['Ас']);
  assert.deepEqual(names('Ки'),[]);
  assert.equal(names(' Київ ').filter(n=>n==='Київ').length,2);
  assert.equal(index.find('Київ')[0].region,'UA80');
  assert.equal(index.find('Київ','UA48')[0].name,'Київ');
  assert.equal(names('ІВАНІВКА').filter(n=>n==='Іванівка').length,119);
  assert.equal(names('Червоноград')[0],'Шептицький');
  assert.equal(names('Ватутіне','UA71')[0],'Багачеве');
  assert.equal(names('Нью‑Йорк')[0],'Нью-Йорк');
  assert.equal(names("ПРИП'ЯТЬ")[0],'Прип’ять');
  assert.equal(names('Чорнобиль','UA32')[0],'Чорнобиль');
  assert.equal(index.find('Михайлівка Канівська','UA71')[0].id,'UA71080150070093788');
  const groups=Object.groupBy(index.places,p=>p.id.slice(0,9)+'|'+p.name+'|'+p.caption.split(' · ')[0]);
  const duplicates=Object.values(groups).filter(g=>g.length>1);
  assert.equal(duplicates.length,59);
  for(const group of duplicates) {
    assert.equal(new Set(group.map(p=>p.caption)).size,group.length);
    assert.ok(group.every(p=>data.hints[p.id]));
  }
});

test('only the selected Cherkasy settlement can supply its address list',async()=>{
  const id='UA71080490010015879';
  const res=await get('/ukraine/addresses/'+id);
  assert.equal(res.status,200);
  const local=await res.json();
  assert.equal(local.id,id);
  assert.equal(local.asOf,directory.asOf);
  assert.deepEqual(local.streets,directory.places[id].streets);
  for(const code of ['UA80000000000093317','UA71080490020090727','all',id+'x']) {
    assert.equal((await get('/ukraine/addresses/'+code)).status,404);
  }
});
