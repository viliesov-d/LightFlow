import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { landingResponse } from '../src/landing.mjs';
import { settlements } from '../src/settlements.mjs';
import { catalogURL, directoryResponse } from '../src/web-directory.mjs';

const html = await landingResponse().text();
const script = new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
const previewHtml = await landingResponse({preview:true}).text();
const previewScript = new Script(previewHtml.match(/<script>([\s\S]*?)<\/script>/)[1]);
const idOf = name => settlements.find(p => p.name===name).id;

// Run the shipped bootstrap and its timers with no network and a fixed directory season.
function open({place, queue, search='', blocked=false, preview=false}={}) {
  const stored = new Map([['lightflow.settlement',place],['lightflow.queue',queue]]);
  if (preview) {
    stored.set('lightflow.ukraine.settlement',place);
    stored.set('lightflow.ukraine.queue',queue);
  }
  const calls = [];
  const timers = [];
  const nodes = new Map();
  function element(id) {
    if (!nodes.has(id)) nodes.set(id,{
      hidden:true, classList:{toggle(){}}, add(){}, addEventListener(){}, setAttribute(){}, removeAttribute(){},
      replaceChildren(...items){ this.children=items; }, dataset:{}
    });
    return nodes.get(id);
  }
  const document = {
    getElementById:element,
    addEventListener(name,handle) { if (name==='visibilitychange') timers.push(handle); }
  };
  const ready = (preview ? previewScript : script).runInNewContext({
    document, location:new URL('https://lightflow.test/'+search), history:{},
    window:{addEventListener(){}}, Option:function(text,value){ this.value=value; },
    localStorage:{
      getItem(key) { if(blocked) throw Error('Storage unavailable'); return stored.get(key)??null; },
      setItem(key,value) { stored.set(key,value); }
    },
    Date:class extends Date { constructor(...args) { super(...(args.length?args:['2026-12-19T08:00:00Z'])); } },
    AbortController, URL, URLSearchParams,
    fetch(url) { calls.push(url); return url===catalogURL ? directoryResponse(url) : new Promise(()=>{}); },
    setInterval(handle) { timers.push(handle); }
  });
  return {ready, element, stored, calls, tick(){ for(const run of timers)run(); }};
}

test('the page starts with both screens hidden and an empty schedule until a location is chosen',()=>{
  assert.match(html,/<main id="location-screen" hidden>/);
  assert.match(html,/<main id="home" hidden/);
  for(const scenario of [{},{blocked:true},{queue:'1.1'},{search:'?queue=invalid'},{place:'UA000000',queue:'2.1'}]){
    const site=open(scenario);
    assert.equal(site.element('location-screen').hidden,false);
    assert.equal(site.element('home').hidden,true);
    site.tick();
    assert.deepEqual(site.calls,[]);
  }
});

test('a saved settlement restores its local queues and does not silently pick the first',()=>{
  const place=idOf('Леськи');
  const site=open({place});
  assert.equal(site.element('home').hidden,false);
  assert.equal(site.element('location-screen').hidden,true);
  assert.equal(site.element('place-name').textContent,'Леськи');
  assert.deepEqual(site.element('queue-select').children.map(o=>o.value),['','2.1','5.1']);
  assert.deepEqual(site.calls,['/api/v1/schedule?queue=all']);
  assert.deepEqual(open({place,queue:'5.1'}).calls,['/api/v1/schedule?queue=5.1']);
});

test('automatic selection requires one confirmed local queue without a coverage warning',()=>{
  assert.deepEqual(open({place:idOf('Мала Маньківка')}).calls,['/api/v1/schedule?queue=5.2']);
  for(const name of ['Полствин','Оршанець','Черкаси']){
    assert.deepEqual(open({place:idOf(name)}).calls,['/api/v1/schedule?queue=all']);
  }
});

test('a saved manual override survives alongside the selected settlement',()=>{
  const site=open({place:idOf('Леськи'),queue:'6.2'});
  assert.equal(site.element('place-name').textContent,'Леськи');
  assert.equal(site.element('all-queues').textContent,'Місцеві підчерги');
  assert.deepEqual(site.calls,['/api/v1/schedule?queue=6.2']);
});

test('an explicit schedule link works with or without storage and leaves the saved place intact',()=>{
  for(const blocked of [true,false]){
    const place=idOf('Леськи');
    const site=open({place,queue:'2.1',blocked,search:'?queue=4.1'});
    assert.equal(site.element('home').hidden,false);
    assert.deepEqual(site.calls,['/api/v1/schedule?queue=4.1']);
    assert.equal(site.stored.get('lightflow.settlement'),place);
    assert.equal(site.stored.get('lightflow.queue'),'2.1');
  }
});

test('a restored Kyiv selection cannot show Cherkasy even with an old queue and refresh timers',async()=>{
  const site=open({preview:true,place:'UA80000000000093317',queue:'1.1'});
  await site.ready;
  assert.equal(site.element('place-name').textContent,'Київ');
  assert.equal(site.element('no-coverage').hidden,false);
  for(const id of ['schedule','queue-field','address-panel','site-footer']) assert.ok(site.element(id).hidden);
  site.tick();
  assert.deepEqual(site.calls,[catalogURL]);
});

test('the preview still serves a restored local schedule without downloading addresses',async()=>{
  const site=open({preview:true,place:idOf('Леськи'),queue:'5.1'});
  await site.ready;
  assert.equal(site.element('place-name').textContent,'Леськи');
  assert.equal(site.element('schedule').hidden,false);
  assert.deepEqual(site.calls,[catalogURL,'/api/v1/schedule?queue=5.1']);
});
