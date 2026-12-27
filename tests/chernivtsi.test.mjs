import test from 'node:test';
import assert from 'node:assert/strict';
import { chernivtsiGroups, collectChernivtsi, chernivtsiSource, chernivtsiBackup, chernivtsiGpv } from '../src/chernivtsi.mjs';
import { viewSchedule, createWorker } from '../src/worker.mjs';
import { syncOperators } from '../src/operator-sync.mjs';
import { operators, trustedSource } from '../src/operators.mjs';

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

const op=operators.find(o=>o.id==='chernivtsi');
const at=new Date('2026-12-26T09:40:00Z');
function snapshot() {
  const day=Object.fromEntries(chernivtsiGroups.map(q=>[q,'1'.repeat(45)+'003']));
  return {region:'chernivtsi',checked:'2026-12-26T11:04:02+02:00',updated:'2026-12-26T00:04:02+02:00',
    days:{[dates[0]]:day}};
}
const offline=copy=>async url=>url===chernivtsiSource?new Response(null,{status:503}):Response.json(copy);

test('only a complete, recent Chernivtsi copy can replace an unreachable page',async()=>{
  assert.ok(trustedSource(op,chernivtsiBackup));
  assert.ok(!trustedSource(op,chernivtsiBackup+'?other'));
  for (const mutate of [c=>c.region='lviv',c=>c.checked='2026-12-26T11:45:00+02:00',
    c=>c.checked='2026-12-26T10:30:00+02:00',c=>delete c.days[dates[0]]['2'],
    c=>c.days[dates[0]]['4']='2'.repeat(48),c=>c.days[dates[0]]['3']='1'.repeat(47)]) {
    const copy=snapshot();
    mutate(copy);
    await assert.rejects(collectChernivtsi({dates,at,fetcher:offline(copy)}));
  }
  const damaged=await collectChernivtsi({dates,at,fetcher:async url=>
    url===chernivtsiSource?new Response(table(26,on.repeat(47))):Response.json(snapshot())});
  assert.equal(damaged[11].kind,'unknown');
});

test('Chernivtsi API shows the original copy timestamp and expiry, then returns to direct 20-minute checks',async()=>{
  const store=new Map();
  const env={SCHEDULES:{put:async(k,v)=>store.set(k,JSON.parse(v)),
    get:async k=>Array.isArray(k)?new Map(k.map(id=>[id,store.get(id)])):structuredClone(store.get(k))}};
  let now=at;
  const worker=createWorker({now:()=>now});
  const sync=fetcher=>syncOperators(env,{at:now,operators:[op],fetcher});
  const read=async queue=>(await worker.fetch(new Request('https://test/api/v2/schedule?operator=chernivtsi&queue='+queue+'&date='+dates[0]),env)).json();
  await sync(offline(snapshot()));
  now=new Date(+at+12*60000);
  await sync(offline(snapshot()));
  for (const q of ['12','all']) {
    const data=await read(q);
    assert.equal(data.sourceUrl,chernivtsiBackup);
    assert.equal(data.checkedAt,'2026-12-26T09:04:02.000Z');
    assert.equal(data.expiresAt,'2026-12-26T10:14:02.000Z');
  }
  assert.equal((await read('12')).totalOutageMinutes,60);
  now=new Date('2026-12-26T10:14:02Z');
  assert.equal((await read('12')).reason,'stale');
  await sync(async()=>new Response(table(26,on.repeat(48))));
  const direct=await read('12');
  assert.equal(direct.sourceUrl,chernivtsiSource);
  assert.equal(direct.expiresAt,'2026-12-26T10:34:02.000Z');
  assert.deepEqual(direct.outages,[]);
});

function gpvPage() {
  const stamp=new Date(+at-5*60000).toISOString();
  const region={slug:'chernivtsi',operator:'Чернівціобленерго',covered:true,
    health:{status:'ok',stale:false,succeededAt:stamp,attemptedAt:stamp}};
  const groups=chernivtsiGroups.map(group=>({group,days:dates.map(date=>{
    const start=Date.parse(date+'T00:00:00+02:00');
    return {date,start,end:start+86400000,length:1440,status:'unknown',publishedAt:null,changedAt:null,
      events:[],intervals:[],minutesOff:0};
  })}));
  const props={dates,groups,region};
  const fetcher=async url=>{
    if (url===chernivtsiSource) return new Response(null,{status:403});
    if (url!==chernivtsiGpv) return Response.json({...snapshot(),checked:'2026-12-25T23:34:00+02:00'});
    return new Response('<script data-page="app" type="application/json">'+
      JSON.stringify({component:'Region',props})+'</script>');
  };
  return {groups,region,fetcher,stamp};
}

test('a fresh GPV check distinguishes unpublished days from explicit schedules and MZ',async()=>{
  const {groups,fetcher,stamp}=gpvPage();
  const rows=await collectChernivtsi({at,dates,fetcher});
  assert.equal(rows.length,24);
  assert.ok(rows.every(r=>r.reason==='not_published' && r.checkedAt===stamp && !r.outages));
  assert.ok(trustedSource(op,chernivtsiGpv));
  assert.ok(!trustedSource(op,chernivtsiGpv+'/ukrzaliznytsia'));
  const day=groups[11].days[0],start=day.start;
  for (const g of groups) Object.assign(g.days[0],{status:'scheduled',publishedAt:stamp,changedAt:stamp});
  Object.assign(day,{intervals:[[1260,1320,'off'],[1320,1350,'maybe']],minutesOff:90,
    events:[[start+1260*60000,start+1320*60000,'off'],[start+1320*60000,start+1350*60000,'maybe']]});
  const data=await collectChernivtsi({at,dates,fetcher});
  assert.deepEqual(data[0].outages,[]);
  assert.equal(data[11].queue,'12');
  assert.deepEqual(data[11].outages,[{start:'21:00',end:'22:00'}]);
  assert.deepEqual(data[11].possible,[{start:'22:00',end:'22:30'}]);
  assert.equal(viewSchedule(data[11],dates[0],at,'12',op.id).totalOutageMinutes,60);
  assert.equal(viewSchedule(data[11],dates[0],new Date(+at+15*60000),'12',op.id).reason,'stale');
  assert.equal(data[12].reason,'not_published');
  day.events[1][2]='off';
  await assert.rejects(collectChernivtsi({at,dates,fetcher}));
});

test('GPV rejects incomplete, stale, undated, foreign or ambiguous Chernivtsi data',async()=>{
  for (const mutate of [
    p=>p.groups.pop(),p=>p.groups[0].group='1.1',p=>p.groups[0].group='2',
    p=>p.region.slug='chernihiv',p=>p.region.health.stale=true,p=>p.region.notice='ГАВ',
    p=>p.groups[2].days[0].status='scheduled',p=>p.groups[1].days[0].intervals=[[0,60,'off']],
    p=>p.region.health.succeededAt=p.region.health.attemptedAt=new Date(+at-1200000).toISOString()
  ]) {
    const page=gpvPage();
    mutate(page);
    await assert.rejects(collectChernivtsi({at,dates,fetcher:page.fetcher}),/HTTP 403/);
  }
});
