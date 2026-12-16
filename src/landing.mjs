/** LightFlow online homepage with grouped electricity intervals. */
import { settlements } from './settlements.mjs';
import addressDirectory from './address-directory.json' with {type:'json'};
import { pickerMarkup, pickerScript } from './location-picker.mjs';
import { styles } from './web-theme.mjs';
const HTML = String.raw`<!doctype html>
<html lang="uk">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#000000">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="LightFlow">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta name="description" content="LightFlow — онлайн-графік електропостачання для Черкаської області.">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 36'%3E%3Crect width='36' height='36' rx='8'/%3E%3Cpath fill='%23ffda52' d='M17 3H28L18 15H29L8 33L14 19H4Z'/%3E%3C/svg%3E">
  <title>LightFlow — години відключень</title>
  <style>${styles}</style>
</head>
<body>
<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" aria-hidden="true" style="position:absolute">
  <symbol id="pin" viewBox="0 0 24 24"><path d="M19.5 10c0 5-5.2 10.1-7 11.5a.8.8 0 0 1-1 0C9.7 20.1 4.5 15 4.5 10a7.5 7.5 0 1 1 15 0Z"/><circle cx="12" cy="10" r="2.7"/></symbol>
  <symbol id="chevron" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></symbol>
  <symbol id="search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="7.25"/><path d="m16 16 5 5"/></symbol>
  <symbol id="close" viewBox="0 0 24 24"><path d="m6 6 12 12m0-12L6 18"/></symbol>
  <symbol id="arrow" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></symbol>
  <symbol id="external" viewBox="0 0 24 24"><path d="M6 18 18 6M7 6h11v11"/></symbol>
  <symbol id="refresh" viewBox="0 0 24 24"><path d="M20 10a8.25 8.25 0 1 0-1.1 6.6M20 4.5V10h-5.5"/></symbol>
  <symbol id="lit" viewBox="0 0 24 24"><path d="M13.8 2 4 13.6h7.1L10.2 22 20 10.4h-7.1L13.8 2Z" fill="currentColor"/></symbol>
  <symbol id="unlit" viewBox="0 0 24 24"><path d="m3 3 18 18M7.7 9.2 4 13.6h7.1L10.2 22l5.3-6.3m2.4-2.8 2.1-2.5h-7.1l.9-8.4-3.6 4.3"/></symbol>
  <symbol id="bulb" viewBox="0 0 32 32"><path d="M13 26h6m-5 3h4M12 22c0-3-3.5-4.1-3.5-8.5a7.5 7.5 0 0 1 15 0C23.5 18 20 19 20 22Z"/><path d="M16 1v1.6M4 13H2m28 0h-2M6.5 5.8 5 4.3m20.5 1.5L27 4.3M16 22v-7m-2.5-1.5L16 15l2.5-1.5"/></symbol>
  <symbol id="calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4m-8 7h2m4 0h2m-8 3h2"/></symbol>
</svg>
<main>
  <header class="picker">
    <h1>
      <svg viewBox="0 0 30 36" class="mark" aria-hidden="true" fill="currentColor">
        <path d="M14 1h13L15 15h13L5 35l7-16H1Z"/>
      </svg>LightFlow
    </h1>
    ${pickerMarkup}
  </header>
  <section id="schedule" aria-label="Графік електропостачання">
    <div class="day-nav" role="group" aria-label="День">
      <button id="today" type="button" aria-pressed="true">Сьогодні</button>
      <button id="tomorrow" type="button" aria-pressed="false">Завтра</button>
      <time id="day"></time>
    </div>
    <div id="available" hidden>
      <div class="dial-shell">
        <svg class="dial-svg" id="dial" viewBox="0 0 480 480" role="img" aria-label="Круговий графік на 24 години">
          <circle class="ring-track" cx="240" cy="240" r="184"/>
          <g id="dial-segments"></g>
          <g id="dial-dividers"></g>
          <g id="dial-hours"></g>
          <g id="dial-hand">
            <line id="dial-hand-line"/>
            <circle id="dial-hand-dot" r="8"/>
          </g>
        </svg>
        <div class="status" id="status-card">
          <svg class="icon" aria-hidden="true"><use id="status-icon" href="#bulb"/></svg>
          <div id="dial-current"></div>
          <div id="status" role="status"></div>
          <div id="details"></div>
          <span id="dial-queue" class="sr-only"></span>
        </div>
      </div>
      <div class="agenda">
        <div class="summary">
          <div class="metric"><span>Зі світлом</span><strong id="on-total"></strong></div>
          <div class="metric"><span>Без світла</span><strong id="off-total"></strong></div>
        </div>
        <div id="outages" aria-label="Планові інтервали"></div>
      </div>
    </div>
    <div id="empty" role="status">
      <svg class="icon" aria-hidden="true"><use href="#calendar"/></svg>
      <h2 id="empty-title">Оновлюємо…</h2>
    </div>
    <section id="queue-overview" aria-labelledby="overview-title" hidden>
      <h2 id="overview-title"></h2>
      <p id="overview-info" role="status" hidden></p>
      <div id="queue-rows"></div>
    </section>
  </section>
  <footer>
    <a id="source-link" href="${addressDirectory.source}" rel="noopener noreferrer" target="_blank">
      <span id="source-name">Черкасиобленерго</span>
      <svg class="icon" aria-hidden="true"><use href="#external"/></svg>
    </a>
    <button type="button" id="reload" aria-label="Оновити графік"><span id="updated"></span>
      <svg class="icon" aria-hidden="true"><use href="#refresh"/></svg>
    </button>
  </footer>
</main>
<script>
(function () {
  'use strict';
  const el = id => document.getElementById(id);
  const minute = clock => Number(clock.slice(0,2))*60 + Number(clock.slice(3,5));
  const formatLength = minutes => {
    const h = Math.floor(minutes/60), m = minutes%60;
    if (!h && m) return m+' хв';
    return h+' год'+(m?' '+m+' хв':'');
  };
  const isValidTime = value => typeof value==='string' &&
    (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) || value==='24:00');
  const dates = new Intl.DateTimeFormat('uk-UA',{day:'numeric',month:'long',timeZone:'Europe/Kyiv'});
  const stamp = new Intl.DateTimeFormat('uk-UA',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Kyiv'});
  let tomorrow=false;
  function scheduleDate() {
    const date=kyivDate();
    if(!tomorrow)return date;
    const day=new Date(date+'T12:00:00Z');
    day.setUTCDate(day.getUTCDate()+1);
    return day.toISOString().slice(0,10);
  }

  function showSource(url) {
    const media=typeof url==='string' && /^https:\/\/(?:www\.)?cherkasyoblenergo\.com\/media\/[a-z0-9-]+$/i.test(url);
    const telegram=typeof url==='string' && /^https:\/\/t\.me\/pat_cherkasyoblenergo\/\d+$/.test(url);
    el('source-link').href=media||telegram ? url : directory.source;
    el('source-name').textContent=telegram ? 'Telegram обленерго' : 'Черкасиобленерго';
  }

  function clearUnknown(message) {
    activeSchedule=null;
    el('available').hidden=true;
    el('empty').hidden=!selectedQueue;
    el('empty-title').textContent=message;
    el('updated').textContent='';
    el('updated').dataset.time='';
    showSource(null);
  }
  function resetDisplay() {
    const date=scheduleDate();
    el('day').dateTime=date;
    el('day').textContent=dates.format(new Date(date+'T12:00:00Z'));
    el('today').setAttribute('aria-pressed',String(!tomorrow));
    el('tomorrow').setAttribute('aria-pressed',String(tomorrow));
    clearUnknown('Оновлюємо…');
    if(!selectedQueue) {
      el('queue-rows').replaceChildren();
      message(el('overview-info'),'Оновлюємо…');
    }
  }

  function validate(data) {
    if(data.kind!=='schedule' || !(tomorrow ? data.state==='future_schedule' : ['scheduled_off','scheduled_on'].includes(data.state)))return false;
    if(!Array.isArray(data.periods) || data.periods.length<1)return false;
    let cursor=0;
    for(const p of data.periods) {
      if(!isValidTime(p.start)||!isValidTime(p.end)||
        !['scheduled_off','scheduled_on'].includes(p.state))return false;
      if(minute(p.start)!==cursor || minute(p.end)<=cursor || minute(p.end)>1440)return false;
      cursor=minute(p.end);
    }
    if(cursor!==1440 || !Array.isArray(data.outages))return false;
    return data.outages.every(p=>isValidTime(p.start)&&isValidTime(p.end)&&minute(p.start)<minute(p.end));
  }

  function makeNode(tag, className, text) {
    const node=document.createElement(tag);
    node.className=className;
    if(text!==undefined)node.textContent=text;
    return node;
  }
  const SVG_NS='http://www.w3.org/2000/svg';
  const kyivTimeFormat=new Intl.DateTimeFormat('en-GB',{
    timeZone:'Europe/Kyiv',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  });
  let activeSchedule=null;
  function kyivSeconds() {
    const parts=Object.fromEntries(kyivTimeFormat.formatToParts(new Date())
      .filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
    return parts.hour*3600+parts.minute*60+parts.second;
  }
  function positionAt(mins,radius) {
    const a=(mins/1440*2*Math.PI)-Math.PI/2;
    return {x:240+Math.cos(a)*radius,y:240+Math.sin(a)*radius};
  }
  function svgElement(tag,attrs,text) {
    const node=document.createElementNS(SVG_NS,tag);
    for(const [key,value] of Object.entries(attrs||{}))node.setAttribute(key,String(value));
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function intervalArc(start,end) {
    // A full-day period needs two arcs because SVG start and end coincide at 24h.
    const r=184,steps=Math.ceil((end-start)/720);
    const p0=positionAt(start,r);
    let d='M '+p0.x+' '+p0.y;
    for(let i=1;i<=steps;i++){
      const p=positionAt(start+(end-start)*i/steps,r);
      d+=' A '+r+' '+r+' 0 0 1 '+p.x+' '+p.y;
    }
    return d;
  }
  function drawDial(data) {
    const arcs=el('dial-segments'),dividers=el('dial-dividers'),hours=el('dial-hours');
    arcs.replaceChildren();dividers.replaceChildren();hours.replaceChildren();
    for(const span of data.periods) {
      arcs.append(svgElement('path',{
        d:intervalArc(minute(span.start),minute(span.end)),
        class:'dial-segment '+(span.state==='scheduled_off'?'off':'on')
      }));
    }
    // Ten-minute ticks, with a wider gap at each full hour.
    for(let h=0;h<24;h++){
      for(let i=0;i<6;i++){
        const mins=h*60+i*10;
        const p0=positionAt(mins,166),p1=positionAt(mins,202);
        dividers.append(svgElement('line',{
          x1:p0.x,y1:p0.y,x2:p1.x,y2:p1.y,class:i?'dial-divider':'dial-divider major'
        }));
      }
      if(h%3)continue;
      const label=positionAt(h*60,224);
      hours.append(svgElement('text',{
        x:label.x,y:label.y,class:h%6?'dial-hour':'dial-hour major'
      },String(h).padStart(2,'0')));
    }
    el('dial').setAttribute('aria-label','Круговий графік на '+el('day').textContent+', підчерга '+data.queue);
    el('dial-queue').textContent=data.queue;
    el('dial-hand').style.display=tomorrow?'none':'';
    if(tomorrow) {
      el('status-card').className='status';
      el('status-icon').setAttribute('href','#calendar');
      el('dial-current').textContent=data.queue;
      el('status').textContent='Підчерга';
      el('details').textContent=el('day').textContent;
    } else updateDialClock();
  }
  function updateDialClock() {
    if(document.hidden)return;
    if(el('day').dateTime!==scheduleDate()) {
      load();
      return;
    }
    if(!activeSchedule || tomorrow)return;
    const seconds=kyivSeconds();
    const minuteNow=seconds/60;
    const interval=activeSchedule.periods.find(p=>
      minute(p.start)<=minuteNow && minuteNow<minute(p.end));
    if(!interval)return;
    const now=[Math.floor(seconds/3600),Math.floor(seconds/60)%60].map(n=>String(n).padStart(2,'0')).join(':');
    if(el('dial-current').textContent!==now)el('dial-current').textContent=now;
    const index=activeSchedule.periods.indexOf(interval);
    const row=el('outages').children[index];
    if(!row.hasAttribute('aria-current')) {
      el('outages').querySelector('[aria-current]')?.removeAttribute('aria-current');
      row.setAttribute('aria-current','time');
      const off=interval.state==='scheduled_off';
      el('status-card').className='status '+(off?'off':'on');
      el('status-icon').setAttribute('href',off?'#unlit':'#bulb');
      el('status').textContent=off?'Без світла':'Зі світлом';
      el('details').textContent='За графіком до '+interval.end;
    }
    const start=positionAt(minuteNow,156),end=positionAt(minuteNow,184);
    const hand=el('dial-hand-line'),dot=el('dial-hand-dot');
    hand.setAttribute('x1',start.x);hand.setAttribute('y1',start.y);
    hand.setAttribute('x2',end.x);hand.setAttribute('y2',end.y);
    dot.setAttribute('cx',end.x);dot.setAttribute('cy',end.y);
  }

  function show(data) {
    activeSchedule=data;
    const list=el('outages');
    list.replaceChildren();
    let offMinutes=0;
    for(const span of data.periods) {
      const off=span.state==='scheduled_off';
      const item=makeNode('div','segment '+(off?'off':'on'));
      const icon=svgElement('svg',{class:'icon','aria-hidden':'true'});
      icon.append(svgElement('use',{href:off?'#unlit':'#lit'}));
      const duration=minute(span.end)-minute(span.start);
      if(off)offMinutes+=duration;
      const time=makeNode('span',off?'outage-time':'power-time');
      time.append(span.start,makeNode('span','range-dash','–'),span.end);
      item.append(icon,makeNode('span','sr-only',off?'Без світла':'Зі світлом'),time,makeNode('span','duration',formatLength(duration)));
      list.append(item);
    }
    for(const [id,mins] of [['off-total',offMinutes],['on-total',1440-offMinutes]]) {
      const label=formatLength(mins).split(' ');
      el(id).replaceChildren(...label.map((part,i)=>i%2?makeNode('small','', ' '+part+' '):part));
    }
    drawDial(data);
    const time=data.checkedAt ? stamp.format(new Date(data.checkedAt)) : '';
    el('updated').textContent=time?'Оновлено '+time:'';
    el('updated').dataset.time=time;
    showSource(data.sourceUrl);
    el('available').hidden=false;
    el('empty').hidden=true;
  }

  const settlements=${JSON.stringify(settlements).replace(/</g,'\\u003c')};
  const directory=${JSON.stringify(addressDirectory).replace(/</g,'\\u003c')};
  ${pickerScript}
  let pending=null;
  async function load() {
    pending?.abort();
    const request=new AbortController();
    pending=request;
    el('reload').disabled=true;
    const date=scheduleDate();
    if(date!==el('day').dateTime)resetDisplay();
    const params=new URLSearchParams();
    if(selectedQueue!=='1.1')params.set('queue',selectedQueue||'all');
    if(tomorrow)params.set('date',date);
    const url='/api/v1/schedule'+(params.size?'?'+params:'');
    try {
      const response=await fetch(url,{cache:'no-store',signal:request.signal});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(request!==pending)return;
      if(!selectedQueue) { showOverview(data); return; }
      if(data.date!==date || data.queue!==selectedQueue || !validate(data)) {
        clearUnknown(data.reason==='stale'?'Графік уточнюється':'Графік поки недоступний');
        return;
      }
      show(data);
    } catch {
      if(request!==pending)return;
      if(!selectedQueue)showOverview(null);
      else clearUnknown('Не вдалося оновити графік');
    } finally {
      if(request===pending){
        el('reload').disabled=false;
        pending=null;
      }
    }
  }
  function setDay(next) {
    if(tomorrow===next)return;
    tomorrow=next;
    resetDisplay();
    load();
  }
  el('today').addEventListener('click',()=>setDay(false));
  el('tomorrow').addEventListener('click',()=>setDay(true));
  setInterval(updateDialClock,1000);
  el('reload').addEventListener('click',load);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  setInterval(()=>{if(!document.hidden)load();}, 2*60*1000);
  resetDisplay();
  load();
})();
</script>
</body>
</html>`;

export function landingResponse() {
  return new Response(HTML, {status: 200, headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  }});
}
