import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { landingResponse } from '../src/landing.mjs';
import { settlements } from '../src/settlements.mjs';
import { catalogURL, directoryResponse } from '../src/web-directory.mjs';

import { operators } from '../src/operators.mjs';

const html = await landingResponse().text();
const script = new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
const previewHtml = await landingResponse({preview:true}).text();
const previewScript = new Script(previewHtml.match(/<script>([\s\S]*?)<\/script>/)[1]);
const idOf = name => settlements.find(p => p.name===name).id;

// Run the shipped bootstrap and its timers with no network and a fixed directory season.
async function open({place, queue, operator, mapping, compiled, overview, search='', blocked=false, preview=false}={}) {
  const stored = new Map([['lightflow.settlement',place],['lightflow.queue',queue]]);
  if (preview) {
    stored.set('lightflow.ukraine.settlement',place);
    stored.set('lightflow.ukraine.queue',queue);
  }
  const prefix=preview?'lightflow.ukraine.':'lightflow.';
  if (operator) stored.set(prefix+'operator',operator);
  if (mapping) stored.set(prefix+'mapping',mapping);
  const calls = [];
  const timers = [];
  const nodes = new Map();
  function element(id) {
    if (!nodes.has(id)) nodes.set(id,{
      hidden:true, classList:{toggle(){}}, add(){}, addEventListener(name,fn){this[name]=fn;},
      children:[], append(...items){this.children.push(...items.flatMap(item=>item.fragment ?? [item]));}, setAttribute(name,value){this[name]=value;}, removeAttribute(){},
      querySelector(){return this.children.find(item=>item['aria-pressed']==='true');}, focus(){},
      replaceChildren(...items){ this.children=items; }, dataset:{}
    });
    return nodes.get(id);
  }
  const document = {
    getElementById:element,
    createElement:()=>element(Symbol()),
    createDocumentFragment:()=>({fragment:[],append(item){this.fragment.push(item);}}),
    addEventListener(name,handle) { if (name==='visibilitychange') timers.push(handle); }
  };
  await (compiled ?? (preview ? previewScript : script)).runInNewContext({
    document, location:new URL('https://lightflow.test/'+search), history:{},
    window:{addEventListener(){}}, Option:function(text,value){ this.value=value; },
    localStorage:{
      getItem(key) { if(blocked) throw Error('Storage unavailable'); return stored.get(key)??null; },
      setItem(key,value) { stored.set(key,value); }
    },
    Date:class extends Date { constructor(...args) { super(...(args.length?args:['2026-12-19T08:00:00Z'])); } },
    AbortController, URL, URLSearchParams,
    fetch(url) { calls.push(url); return url===catalogURL ? directoryResponse(url) : overview ? Response.json(overview) : new Promise(()=>{}); },
    setInterval(handle) { timers.push(handle); }
  });
  return {element, stored, calls, tick(){ for(const run of timers)run(); }};
}

test('the page starts with both screens hidden and an empty schedule until a location is chosen',async()=>{
  assert.match(html,/<main id="location-screen" hidden>/);
  assert.match(html,/<main id="home" hidden/);
  for(const scenario of [{},{blocked:true},{queue:'1.1'},{search:'?queue=invalid'},{place:'UA000000',queue:'2.1'}]){
    const site=await open(scenario);
    assert.equal(site.element('location-screen').hidden,false);
    assert.equal(site.element('home').hidden,true);
    site.tick();
    assert.deepEqual(site.calls,[catalogURL]);
  }
});

test('the region filter below search puts connected regions first, sorted in Ukrainian within each group',async()=>{
  assert.ok(html.indexOf('id="settlement-search"')<html.indexOf('id="region-select"'));
  const {element}=await open();
  const [all,...rows]=element('region-list').children;
  assert.equal(all.textContent,'Усі області');
  assert.equal(rows.length,27);
  const firstUpcoming=rows.findIndex(row=>row.className==='upcoming');
  const live=rows.slice(0,firstUpcoming), upcoming=rows.slice(firstUpcoming);
  assert.ok(live.some(row=>row.value==='UA23'));
  assert.ok(live.some(row=>row.value==='UA05'));
  assert.deepEqual(upcoming.map(row=>row.value).sort(),['UA01','UA44','UA85']);
  assert.match(live.find(row=>row.value==='UA14').children[0].textContent,/Лише в оператора/);
  assert.equal(live.find(row=>row.value==='UA46').children.length,0);
  for(const code of ['UA59','UA74','UA65']) assert.ok(live.some(row=>row.value===code));
  assert.match(live.find(row=>row.value==='UA65').children[0].textContent,/Лише в оператора/);
  assert.ok(upcoming.every(row=>row.children[0]?.textContent==='Немає даних'));
  for (const group of [live,upcoming]) {
    const names=group.map(row=>row.textContent.replace(/^м\. /,''));
    assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b,'uk')));
  }
  upcoming[0].click();
  assert.equal(element('region-select').value,upcoming[0].value);
  all.click();
  assert.equal(element('region-select').value,'');
});

test('coverage follows the settlement code even within one region and Enter cannot save a pending place',async()=>{
  const {element,calls,stored}=await open();
  const input=element('settlement-search');
  const results=element('settlement-select');
  function search(value) {
    input.value=value;
    input.input();
    return results.children;
  }
  const [cherkasy,chernivtsi,chernihiv]=search('Чер');
  assert.ok(cherkasy.click && chernivtsi.click);
  assert.ok(chernihiv.click);
  const [kherson]=search('Херсон');
  assert.ok(kherson.click);
  assert.match(kherson.children.at(-1).textContent,/Лише в оператора/);
  const [donetsk]=search('Краматорськ');
  assert.ok(donetsk.click);
  assert.match(donetsk.children.at(-1).textContent,/Лише в оператора/);
  for (const name of ['Луганськ','Сімферополь','Севастополь']) {
    const [pending]=search(name);
    assert.equal(pending['aria-disabled'],'true');
    assert.equal(pending.children.at(-1).textContent,'Немає даних');
  }
  element('region-select').value='UA23';
  assert.ok(search('Запоріжжя')[0].click);
  assert.equal(search('Мелітополь')[0]['aria-disabled'],'true');
  input.keydown({key:'Enter',preventDefault(){}});
  assert.equal(stored.get('lightflow.settlement'),undefined);
  assert.deepEqual(calls,[catalogURL]);
});

test('choosing an overview row focuses the schedule and leaves the native selector alone',async()=>{
  const overview={operator:'cherkasy',date:'2026-12-19',queues:{'2.1':[],'5.1':[]}};
  const {element,calls,stored}=await open({place:idOf('Леськи'),overview});
  await new Promise(resolve=>setImmediate(resolve));
  const focused=[];
  const select=element('queue-select');
  select.focus=()=>focused.push('select');
  element('schedule').focus=()=>focused.push('schedule');
  element('schedule').scrollIntoView=()=>{};
  element('queue-rows').children[1].click();
  assert.deepEqual(focused,['schedule']);
  assert.match(html,/<section id="schedule" tabindex="-1"/);
  assert.equal(select.value,'5.1');
  assert.equal(stored.get('lightflow.queue'),'5.1');
  assert.match(calls.at(-1),/queue=5\.1&/);
  select.value='2.1';
  select.change();
  assert.match(calls.at(-1),/queue=2\.1&/);
});

test('a saved settlement restores its local queues and does not silently pick the first',async()=>{
  const place=idOf('Леськи');
  const site=await open({place});
  assert.equal(site.element('home').hidden,false);
  assert.equal(site.element('location-screen').hidden,true);
  assert.equal(site.element('place-name').textContent,'Леськи');
  assert.deepEqual(site.element('queue-select').children.map(o=>o.value),['','2.1','5.1']);
  assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=all&date=2026-12-19']);
  assert.deepEqual((await open({place,queue:'5.1'})).calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=5.1&date=2026-12-19']);
});

test('automatic selection requires one confirmed local queue without a coverage warning',async()=>{
  assert.deepEqual((await open({place:idOf('Мала Маньківка')})).calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=5.2&date=2026-12-19']);
  for(const name of ['Полствин','Оршанець','Черкаси']){
    assert.deepEqual((await open({place:idOf(name)})).calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=all&date=2026-12-19']);
  }
});

test('a saved manual override survives alongside the selected settlement',async()=>{
  const site=await open({place:idOf('Леськи'),queue:'6.2'});
  assert.equal(site.element('place-name').textContent,'Леськи');
  assert.equal(site.element('all-queues').textContent,'Місцеві підчерги');
  assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=6.2&date=2026-12-19']);
});

test('an explicit schedule link works with or without storage and leaves the saved place intact',async()=>{
  for(const blocked of [true,false]){
    const place=idOf('Леськи');
    const site=await open({place,queue:'2.1',blocked,search:'?queue=4.1'});
    assert.equal(site.element('home').hidden,false);
    assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=4.1&date=2026-12-19']);
    assert.equal(site.stored.get('lightflow.settlement'),place);
    assert.equal(site.stored.get('lightflow.queue'),'2.1');
  }
});

test('the village named Kyiv shows Mykolaiv queues without inheriting a Kyiv city selection',async()=>{
  const site=await open({preview:true,place:'UA48040230080020671',operator:'dtek-kyiv',queue:'1.1'});
  assert.equal(site.element('place-name').textContent,'Київ');
  assert.equal(site.element('source-name').textContent,'Миколаївобленерго');
  assert.equal(site.element('queue-select').children.length,13);
  assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator=mykolaiv&queue=all&date=2026-12-19']);
});

test('Mykolaiv comparison explains that possible outages are shown in group detail',async()=>{
  const operator='mykolaiv';
  const overview={operator,date:'2026-12-19',queues:{'1.1':[]}};
  const site=await open({place:'UA48060150010035747',operator,overview});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(site.element('overview-info').textContent,/можливі відключення/);
  assert.equal(site.element('queue-rows').children[0].children[1].textContent,'Без планових відключень');
});

test('Kirovohrad comparison shows unconfirmed hours even without any confirmed outages',async()=>{
  const operator='kirovohrad';
  const gap=[{start:'19:00',end:'20:00'}];
  const overview={operator,date:'2026-12-19',queues:{'1.1':[],'1.2':[{start:'20:00',end:'22:00'}]},
    unconfirmed:{'1.1':gap,'1.2':gap}};
  const site=await open({place:'UA35040210010019355',operator,overview});
  await new Promise(resolve=>setImmediate(resolve));
  const times=site.element('queue-rows').children.map(row=>row.children[1]);
  assert.equal(times[0].textContent,undefined);
  assert.equal(times[0].children[0].textContent,'19:00–20:00 · немає даних');
  assert.equal(times[1].children[0].className,'unconfirmed');
  assert.equal(times[1].children[1].textContent,'20:00–22:00');
});

test('Zaporizhzhia schedules cover the district, excluding a namesake elsewhere in the region',async()=>{
  for (const place of ['UA23060070010069526','UA23060010010065997']) {
    const site=await open({place});
    assert.equal(site.element('source-name').textContent,'Запоріжжяобленерго');
    assert.equal(site.element('queue-select').children.length,13);
    assert.equal(site.element('address-source').href,'https://www.zoe.com.ua/outage/');
    assert.match(site.calls.at(-1),/operator=zaporizhzhia&queue=all/);
  }
  const other=await open({place:'UA23080170060039287',queue:'1.1',operator:'zaporizhzhia'});
  assert.equal(other.element('no-coverage').hidden,false);
  assert.deepEqual(other.calls,[catalogURL]);
});

test('Khmelnytskyi has its own queue finder and ignores a selection from another network',async()=>{
  const site=await open({place:'UA68040470010096613',operator:'cherkasy',queue:'1.1'});
  assert.equal(site.element('source-name').textContent,'Хмельницькобленерго');
  assert.equal(site.element('address-source').href,'https://hoe.com.ua/shutdown/queue');
  assert.match(site.calls.at(-1),/operator=khmelnytskyi&queue=all/);
});

test('Chernivtsi uses group numbers and never silently converts a 1.1 subqueue',async()=>{
  const place='UA73060610010033137',operator='chernivtsi';
  const overview={operator,date:'2026-12-19',queues:{'1':[]},checkedAt:'2026-12-19T07:04:02Z',
    sourceUrl:'https://github.com/ABovsh/svitlyachok-data/blob/main/data/chernivtsi.json'};
  const site=await open({place,operator,queue:'1.1',overview});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(site.element('queue-label').textContent,'Група');
  assert.equal(site.element('queue-select').children.at(-1).value,'12');
  assert.equal(site.element('address-source').href,'https://oblenergo.cv.ua/shutdowns-search/');
  assert.match(site.calls.at(-1),/operator=chernivtsi&queue=all/);
  assert.match(site.element('overview-info').textContent,/МЗ/);
  assert.equal(site.element('source-name').textContent,'Неофіційна копія · Світлячок');
  assert.equal(site.element('updated').textContent,'Перевірено 09:04');
  const saved=await open({place,operator,queue:'12'});
  assert.match(saved.calls.at(-1),/operator=chernivtsi&queue=12&/);
});

test('western operators keep their own schedules, address forms and saved queues',async()=>{
  for (const [place,operator,name,lookup] of [
    ['UA07080170010083384','volyn','Волиньобленерго','https://energy.volyn.ua/spozhyvacham/perervy-u-elektropostachanni/hrafik-vidkliuchen/#move'],
    ['UA21100230010016545','zakarpattia','Закарпаттяобленерго','https://zakarpat.energy/customers/break-in-electricity-supply/schedule/'],
    ['UA61040490010069060','ternopil','Тернопільобленерго','https://poweron.toe.com.ua/']
  ]) {
    const site=await open({place,operator:'cherkasy',queue:'1.1'});
    assert.equal(site.element('source-name').textContent,name);
    assert.equal(site.element('address-source').href,lookup);
    assert.equal(site.element('queue-select').children.length,13);
    assert.ok(site.calls.at(-1).includes('operator='+operator+'&queue=all'));
    const saved=await open({place,operator,queue:'6.2'});
    assert.ok(saved.calls.at(-1).includes('operator='+operator+'&queue=6.2'));
  }
});

test('Rivne excludes Varash city, and all three regional profiles have independent queues',async()=>{
  const varash=await open({place:'UA56020030010034121',queue:'1.1',operator:'rivne'});
  assert.equal(varash.element('no-coverage').hidden,false);
  assert.deepEqual(varash.calls,[catalogURL]);
  for (const [place,operator] of [['UA56060470010041018','rivne'],['UA56040110010080334','rivne'],
      ['UA26040190010045761','prykarpattia'],['UA63120270010096107','kharkiv']]) {
    const site=await open({place,operator:'volyn',queue:'1.1'});
    assert.equal(site.element('queue-select').children.length,13);
    assert.equal(site.calls.at(-1),'/api/v2/schedule?operator='+operator+'&queue=all&date=2026-12-19');
  }
});

test('an empty Zakarpattia index is not a day without outages',async()=>{
  const operator='zakarpattia';
  const queues=operators.find(o=>o.id===operator).queues;
  const overview={operator,date:'2026-12-19',queues:Object.fromEntries(queues.map(q=>[q,null])),
    reasons:Object.fromEntries(queues.map(q=>[q,'not_published']))};
  const site=await open({place:'UA21100230010016545',operator,overview});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(site.element('overview-info').textContent,/ще не опублікував/);
  assert.equal(site.element('queue-rows').children.length,0);
});

test('Vinnytsia keeps queues separate and labels unconfirmed copies with their check time',async()=>{
  for (const place of ['UA05020030010063857','UA05060050010030599','UA05040030010071792','UA05120170010081140']) {
    const site=await open({place,operator:'cherkasy',queue:'1.1'});
    assert.ok(site.calls.at(-1).includes('operator=vinnytsia&queue=all'));
    assert.equal(site.element('queue-select').children.length,13);
    assert.equal(site.element('address-source').href,'https://disconnection.voe.com.ua/');
  }
  const overview={operator:'vinnytsia',queue:'2.1',date:'2026-12-19',kind:'unknown',reason:'new_revision_not_verified',
    sourceUrl:'https://budesvitlo.com.ua/grafik/vinnytska',checkedAt:'2026-12-19T07:04:00Z'};
  const site=await open({place:'UA05020030010063857',operator:'vinnytsia',queue:'2.1',overview});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(site.element('empty-title').textContent,'Графік не підтверджено');
  assert.equal(site.element('updated').textContent,'Перевірено 09:04');
  assert.equal(site.element('source-name').textContent,'Неофіційна копія · Буде світло');
});

test('Sumy and Chernihiv never inherit a foreign queue and link to operator forms',async()=>{
  for (const [place,operator,url] of [
    ['UA59080270010036634','sumy','https://www.soe.com.ua/consumers/shutdowns'],
    ['UA59100170010017917','sumy','https://www.soe.com.ua/consumers/shutdowns'],
    ['UA74100390010054825','chernihiv','https://chernihivoblenergo.com.ua/blackouts'],
    ['UA74040250010023991','chernihiv','https://chernihivoblenergo.com.ua/blackouts']
  ]) {
    const site=await open({place,operator:'cherkasy',queue:'2.2'});
    assert.equal(site.element('queue-select').children.length,13);
    assert.ok(site.calls.at(-1).includes('operator='+operator+'&queue=all&'));
    assert.equal(site.element('address-source').href,url);
    assert.equal(site.element('external-schedule').hidden,true);
    const saved=await open({place,operator,queue:'2.2'});
    assert.ok(saved.calls.at(-1).includes('operator='+operator+'&queue=2.2&'));
  }
});

test('Kherson only links to the operator, without a schedule, copied queue or automatic requests',async()=>{
  for (const place of ['UA65100150010064384','UA65040010010040633','UA65060110010021041']) {
    const site=await open({place,operator:'sumy',queue:'3.1'});
    assert.equal(site.element('external-schedule').hidden,false);
    assert.equal(site.element('external-bot').href,'https://t.me/KhersonoblenergoBot');
    assert.equal(site.element('external-site').href,'https://ksoe.com.ua/');
    for (const id of ['schedule','site-footer','queue-field','address-panel','no-coverage']) assert.ok(site.element(id).hidden);
    site.tick();
    assert.deepEqual(site.calls,[catalogURL]);
  }
});

test('a place without coverage ignores a stored queue even when timers refresh',async()=>{
  const site=await open({preview:true,place:'UA23080070010092407',queue:'1.1'});
  assert.equal(site.element('place-name').textContent,'Мелітополь');
  assert.equal(site.element('no-coverage').hidden,false);
  for(const id of ['schedule','queue-field','address-panel','site-footer']) assert.ok(site.element(id).hidden);
  site.tick();
  assert.deepEqual(site.calls,[catalogURL]);
});

test('external networks open the correct city channel and never request or restore a queue',async()=>{
  for (const [place,operator,name] of [
    ['UA14120090010038661','dtek-donetsk','DTEKDonetskiElektromerezhiBot'],
    ['UA65100150010064384','kherson','KhersonoblenergoBot'],
    ['UA46100150010069811','naftogaz-teplo','nr_merezhi'],
    ['UA46140050010045115','naftogaz-teplo','nya_merezhi']
  ]) {
    const site=await open({place,operator,queue:'1.1'});
    site.tick();
    assert.equal(site.element('external-schedule').hidden,false);
    assert.equal(site.element('external-bot').href,'https://t.me/'+name);
    assert.equal(site.element('external-more').children.length,operator==='dtek-donetsk'?3:0);
    assert.equal(site.element('queue-field').hidden,true);
    assert.deepEqual(site.calls,[catalogURL]);
    assert.deepEqual(site.element('other-links').children.map(a=>new URL(a.href).host).sort(),
      ['energy.uz.gov.ua','www.dtek-pem.com.ua','www.dtek-vvm.com.ua']);
  }
});

test('Atomservice can only be chosen for mapped places and switching networks clears the queue',async()=>{
  const site=await open({place:'UA48040250010045068',operator:'mykolaiv',queue:'1.1'});
  assert.match(site.calls.at(-1),/operator=mykolaiv&queue=1.1/);
  site.element('network-options').children.find(b=>b.textContent==='Атомсервіс').click();
  assert.match(site.calls.at(-1),/operator=atomservice&queue=all/);
  assert.equal(site.stored.get('lightflow.queue'),'');
  const other=await open({place:'UA48020010080089974',operator:'atomservice',queue:'1.1'});
  assert.match(other.calls.at(-1),/operator=mykolaiv&queue=all/);
  assert.equal(other.element('networks').hidden,true);
});

test('the preview still serves a restored local schedule without downloading addresses',async()=>{
  const site=await open({preview:true,place:idOf('Леськи'),queue:'5.1'});
  assert.equal(site.element('place-name').textContent,'Леськи');
  assert.equal(site.element('schedule').hidden,false);
  assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=5.1&date=2026-12-19']);
});
test('a changed mapping or operator cannot leak a previous manual selection',async()=>{
  for (const options of [{operator:'someone-else'},{operator:'cherkasy',mapping:'obsolete'}]){
    const site=await open({place:idOf('Леськи'),queue:'6.2',...options});
    assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator=cherkasy&queue=all&date=2026-12-19']);
    assert.deepEqual(site.element('queue-select').children.map(o=>o.value),['','2.1','5.1']);
  }
});

test('the same 1.1 in another region has its own groups and old links keep the saved profile',async()=>{
  const extra={id:'capital',name:'Тестовий оператор',regions:['UA80'],queues:['1.1','B'],
    source:'https://capital.example/',links:['https://capital.example/']};
  const doc=await landingResponse({preview:true,operators:[...operators.filter(op=>op.id!=='dtek-kyiv'),extra]}).text();
  const compiled=new Script(doc.match(/<script>([\s\S]*?)<\/script>/)[1]);
  const opts={preview:true,compiled,place:'UA80000000000093317',queue:'1.1',operator:'capital'};
  for (const [search,expected] of [['','capital'],['?queue=1.1','cherkasy'],['?operator=capital&queue=1.1','capital']]){
    const site=await open({...opts,search});
    assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator='+expected+'&queue=1.1&date=2026-12-19']);
    assert.equal(site.stored.get('lightflow.ukraine.operator'),'capital');
    if (expected==='capital') {
      assert.deepEqual(site.element('queue-select').children.map(o=>o.value),['','1.1','B']);
      assert.equal(site.element('source-name').textContent,extra.name);
    }
  }
  const unmapped=await open({...opts,operator:undefined});
  assert.deepEqual(unmapped.calls,[catalogURL,'/api/v2/schedule?operator=capital&queue=all&date=2026-12-19']);
});
test('a link to an inactive operator never opens the previously selected Cherkasy schedule',async()=>{
  const site=await open({preview:true,place:idOf('Леськи'),queue:'5.1',search:'?operator=unknown&queue=1.1'});
  assert.equal(site.element('location-screen').hidden,false);
  assert.deepEqual(site.calls,[catalogURL]);
  assert.equal(site.stored.get('lightflow.ukraine.queue'),'5.1');
});
test('Kirovohrad offers address lookup only for mapped codes and never adopts a stored legacy queue',async()=>{
  for(const [place,hidden] of [['UA35040210010019355',false],['UA35020070010065136',true]]) {
    const site=await open({preview:true,place,queue:'1.1'});
    assert.equal(site.element('address-toggle').hidden,hidden);
    assert.equal(site.element('source-name').textContent,'Кіровоградобленерго');
    assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator=kirovohrad&queue=all&date=2026-12-19']);
  }
});
test('Dnipro waits for a network and clears the queue on every switch',async()=>{
  const place='UA12020010010037010';
  const site=await open({place,queue:'1.1'});
  const networks=site.element('network-options');
  assert.equal(site.element('networks').hidden,false);
  assert.equal(site.element('no-coverage').hidden,true);
  assert.equal(site.element('schedule').hidden,true);
  site.tick();
  assert.deepEqual(site.calls,[catalogURL]);
  networks.children.find(button=>button.textContent==='ДТЕК').click();
  assert.equal(site.element('queue-select').children.length,19);
  site.element('queue-select').value='18.1';
  site.element('queue-select').change();
  assert.match(site.calls.at(-1),/operator=dtek-dnipro&queue=18.1/);
  networks.children.find(button=>button.textContent==='ЦЕК').click();
  assert.match(site.calls.at(-1),/operator=cek&queue=all/);
  assert.equal(site.element('queue-select').children.length,13);
  assert.equal(site.stored.get('lightflow.queue'),'');
  assert.equal(site.stored.get('lightflow.operator'),'cek');
  assert.equal(site.element('source-name').textContent,'ЦЕК');
  const restored=await open({place,operator:'dtek-dnipro',queue:'18.1'});
  assert.match(restored.calls.at(-1),/operator=dtek-dnipro&queue=18.1/);
  assert.equal(restored.element('place-name').textContent,'Дніпро');
});

test('Kyiv city, region and Odesa never restore another network’s 1.1',async()=>{
  for (const [place,id,count] of [
    ['UA80000000000093317','dtek-kyiv',60],
    ['UA32060050010081797','dtek-kyiv-region',12],
    ['UA51100270010076757','dtek-odesa',12]
  ]) {
    const operator=id==='dtek-kyiv'?'dtek-kyiv-region':'dtek-kyiv';
    const site=await open({place,operator,queue:'1.1'});
    assert.equal(site.element('address-toggle').hidden,false);
    assert.equal(site.element('queue-select').children.length,count+1);
    assert.deepEqual(site.calls,[catalogURL,'/api/v2/schedule?operator='+id+'&queue=all&date=2026-12-19']);
    const restored=await open({place,operator:id,queue:'1.1'});
    assert.equal(restored.calls.at(-1),'/api/v2/schedule?operator='+id+'&queue=1.1&date=2026-12-19');
  }
});
test('a whole unavailable operator shows one message while manual choice remains available',async()=>{
  const operator='dtek-kyiv-region';
  const place='UA32060050010081797';
  const ids=operators.find(op=>op.id===operator).queues;
  const queues=Object.fromEntries(ids.map(id=>[id,null]));
  const overview={operator,date:'2026-12-19',queues};
  const site=await open({place,operator,overview});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(site.element('overview-info').textContent,/Не вдалося підтвердити/);
  assert.equal(site.element('queue-rows').children.length,0);
  assert.equal(site.element('queue-select').children.length,13);
  const partial=await open({place,operator,overview:{...overview,queues:{...queues,'1.1':[]}}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(partial.element('queue-rows').children.length,12);
});
