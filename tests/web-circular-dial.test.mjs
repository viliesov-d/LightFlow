import test from 'node:test';
import assert from 'node:assert/strict';
import { Script, runInNewContext } from 'node:vm';
import { countdownScript, landingResponse } from '../src/landing.mjs';
import { groupDay } from '../src/periods.mjs';

const nextChange=runInNewContext(countdownScript+'\nnextChange');

test('homepage renders round 24-hour graph instead of old interval cards',async()=>{
  const html=await (await landingResponse()).text();
  assert.match(html,/id="dial-segments"/);
  assert.match(html,/id="dial-dividers"/);
  assert.match(html,/id="dial-hours"/);
  assert.match(html,/id="dial-hand-line"/);
  assert.match(html,/id="dial-hand-dot"/);
  assert.match(html,/id="dial-current"/);
  assert.match(html,/class="ring-track"/);
  assert.doesNotMatch(html,/class="periods" id="periods"/);
  assert.match(html,/outage-time/);
  assert.match(html,/power-time/);
  assert.match(html,/name="theme-color" content="#000000"/);
  assert.match(html,/id="outages"/);
  assert.doesNotMatch(html,/Зі світлом|Без світла|id="(off|on)-total"/i);
  assert.match(html,/id="change-time"/);
  assert.match(html,/id="countdown" role="timer"/);
});

test('countdown changes direction at the scheduled minute and rounds up the final seconds',()=>{
  const [on,off]=groupDay([{start:'14:30',end:'16:00'}]);
  const at=iso=>new Date('2026-12-16T'+iso+'+02:00');
  assert.deepEqual({...nextChange(on,null,at('13:05:23'))},
    {at:'14:30',label:'Відключення',overnight:false,left:85});
  assert.equal(nextChange(on,null,at('14:29:59')).left,1);
  assert.deepEqual({...nextChange(off,null,at('14:30:00'))},
    {at:'16:00',label:'Увімкнення',overnight:false,left:90});
});

test('a possible outage never makes the countdown promise disconnection or restoration',()=>{
  const periods=groupDay([{start:'15:00',end:'16:00'}],[{start:'14:30',end:'15:00'}],
    [{start:'12:00',end:'14:30'},{start:'16:00',end:'17:00'}]);
  const label=i=>nextChange(periods[i],null,new Date('2026-12-16T'+periods[i].start+':00+02:00'),periods).label;
  assert.equal(label(0),'Можливе відключення');
  assert.equal(label(1),'Перемикання');
  assert.equal(label(2),'Відключення');
  assert.equal(label(3),'Можливе відключення');
  assert.equal(label(4),'Живлення за графіком');
  const tomorrow={periods:groupDay([],[],[{start:'00:00',end:'01:00'}])};
  assert.equal(nextChange(periods.at(-1),tomorrow,new Date('2026-12-16T23:40:00+02:00')).label,'Можливе відключення');
});

test('countdown labels a gap between two outages without promising a power change',()=>{
  const gap=[{start:'19:00',end:'20:00'}];
  const periods=groupDay([{start:'16:00',end:'19:00'},{start:'20:00',end:'22:00'}],[],[],gap);
  const at=new Date('2026-12-21T18:30:00+02:00');
  assert.equal(nextChange(periods[1],null,at,periods).label,'Немає даних');
  assert.equal(nextChange(periods[2],null,at,periods).label,'Відключення за графіком');
  const noOutages=groupDay([],[],[],gap);
  assert.equal(nextChange(noOutages[1],null,at,noOutages).label,'Живлення за графіком');
  assert.throws(()=>groupDay(gap,[],[],gap));
});

test('midnight is a change only when the next day starts in a different state',()=>{
  const now=new Date('2026-12-16T23:40:00+02:00');
  const [on]=groupDay([]);
  const off=groupDay([{start:'20:00',end:'24:00'}]).at(-1);
  const next={periods:groupDay([{start:'00:00',end:'02:15'}])};
  assert.deepEqual({...nextChange(on,next,now)},
    {at:'00:00',label:'Відключення',overnight:true,left:20});
  assert.deepEqual({...nextChange(off,next,now)},
    {at:'02:15',label:'Увімкнення',overnight:true,left:155});
  assert.equal(nextChange(on,{periods:groupDay([{start:'17:45',end:'18:00'}])},now).left,1085);
});

test('no countdown when tomorrow is unknown or contains no further change',()=>{
  const now=new Date('2026-12-16T23:40:00+02:00');
  for (const periods of [groupDay([]),groupDay([{start:'00:00',end:'24:00'}])]) {
    assert.equal(nextChange(periods[0],null,now),null);
    assert.equal(nextChange(periods[0],{periods},now),null);
  }
});

test('an overnight restoration becomes a same-day change as soon as Kyiv reaches midnight',()=>{
  const off=groupDay([{start:'20:00',end:'24:00'}]).at(-1);
  const periods=groupDay([{start:'00:00',end:'02:15'}]);
  const before=nextChange(off,{periods},new Date('2026-12-16T23:59:59+02:00'));
  const after=nextChange(periods[0],null,new Date('2026-12-17T00:00:00+02:00'));
  assert.equal(before.at,after.at);
  assert.equal(before.overnight,true);
  assert.equal(after.overnight,false);
  assert.equal(after.left,135);
});

test('elapsed minutes reflect Kyiv clock changes across the night',()=>{
  const [on]=groupDay([]);
  const next={periods:groupDay([{start:'05:00',end:'06:00'}])};
  assert.equal(nextChange(on,next,new Date('2025-03-29T23:00:00+02:00')).left,300);
  assert.equal(nextChange(on,next,new Date('2025-10-25T23:00:00+03:00')).left,420);
});

test('24h dial respects minute-level schedule sectors and handles full-day arcs',async()=>{
  const html=await (await landingResponse()).text();
  const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(()=>new Script(script));
  assert.match(script,/function intervalArc\(start,end\)/);
  assert.match(script,/Math\.ceil\(\(end-start\)\/720\)/);
  assert.match(script,/minute\(span\.start\),minute\(span\.end\)/);
  assert.match(script,/for\(let h=0;h<24;h\+\+\)/);
  assert.match(script,/minute\(p\.start\)<=minuteNow && minuteNow<minute\(p\.end\)/);
  assert.match(script,/el\('dial-current'\)/);
  assert.match(script,/function updateDialClock\(\)/);
  assert.match(script,/kyivSeconds\(\)/);
  assert.match(script,/setInterval\(updateDialClock,1000\)/);
  assert.match(script,/timeZone:'Europe\/Kyiv'/);
});

test('no verified data still hides current schedule and does not claim power is on',async()=>{
  const html=await (await landingResponse()).text();
  assert.match(html,/el\('available'\)\.hidden=true/);
  assert.match(html,/activeSchedule=null/);
  assert.match(html,/Графік поки недоступний/);
  assert.match(html,/data\.date!==date \|\| data\.queue!==selectedQueue \|\| !validate\(data\)/);
  assert.match(html,/el\('available'\)\.hidden=false/);
  assert.match(html,/fetch\(url,\{cache:'no-store',headers:\{'X-LightFlow-Sources':'1'\},signal:request\.signal\}\)/);
  assert.ok(html.indexOf('id="source-panel"')>html.indexOf('id="site-footer"'));
  assert.doesNotMatch(html,/id="lab"|scenario=|Тестова версія|демо · умовні години/i);
});
