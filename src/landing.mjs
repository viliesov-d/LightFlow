/** LightFlow online homepage with grouped electricity intervals. */
import { locationMarkup, pickerMarkup, pickerScript } from './location-picker.mjs';
import { styles, countryStyles } from './web-theme.mjs';
import { browserOperators, catalogURL } from './web-directory.mjs';
import { operators as liveOperators, sources } from './operators.mjs';
import { nationalSearch } from './ukraine-search.mjs';
import { panelMarkup, panelStyles, panelScript } from './source-panel.mjs';

export const countdownScript = String.raw`
  const minute = clock => Number(clock.slice(0,2))*60 + Number(clock.slice(3,5));
  const kyivTimeFormat=new Intl.DateTimeFormat('en-GB',{
    timeZone:'Europe/Kyiv',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  });
  function kyivSeconds(at=new Date()) {
    const parts=Object.fromEntries(kyivTimeFormat.formatToParts(at)
      .filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
    return parts.hour*3600+parts.minute*60+parts.second;
  }

  function nextChange(interval,followingDay,now=new Date(),periods=[]) {
    const overnight=interval.end==='24:00';
    const next=overnight ? followingDay?.periods.find(p=>p.state!==interval.state)
      : periods.find(p=>p.start===interval.end);
    const at=overnight ? next?.start : interval.end;
    if(!at)return null;
    const label=next?.state==='unconfirmed' ? 'Немає даних'
      : next?.state==='possible_off' ? 'Можливе відключення'
      : next?.state==='switching' ? 'Перемикання'
      : interval.state==='unconfirmed' ? (next?.state==='scheduled_off' ? 'Відключення за графіком' : 'Живлення за графіком')
      : next?.state==='scheduled_off' ? 'Відключення'
      : interval.state==='possible_off' ? 'Живлення за графіком'
      : interval.state==='switching' ? 'Кінець перемикань'
      : interval.state==='scheduled_off' ? 'Увімкнення' : 'Відключення';
    const target=minute(at);
    const minutes=(overnight?1440:0)+target-Math.floor(kyivSeconds(now)/60);
    // Check the projected Kyiv clock in case the UTC offset changes before the event.
    const clockAfter=m=>Math.floor(kyivSeconds(new Date(now.getTime()+m*60000))/60);
    const difference=clockAfter(minutes)-target;
    const drift=difference-Math.round(difference/1440)*1440;
    const left=drift && clockAfter(minutes-drift)===target ? minutes-drift : minutes;
    return {label,at,overnight,left};
  }
`;

const brand = `<svg viewBox="0 0 30 36" class="mark" aria-hidden="true" fill="currentColor">
  <path d="M14 1h13L15 15h13L5 35l7-16H1Z"/>
</svg>LightFlow`;

const catalogBoot = String.raw`
  ${nationalSearch}
  let national;
  try {
    const response = await fetch('${catalogURL}');
    if (!response.ok) throw Error('Directory unavailable');
    const data = await response.json();
    national = prepareCatalog(data);
    el('directory-load').hidden = true;
  } catch {
    el('directory-status').textContent = 'Не вдалося завантажити населені пункти';
    el('directory-retry').hidden = false;
    el('directory-retry').addEventListener('click',()=>location.reload());
    return;
  }
`;

const catalogLoading = `
<div id="directory-load">
  <div class="brand">${brand}</div>
  <p id="directory-status" role="status">Завантажуємо населені пункти…</p>
  <button id="directory-retry" type="button" hidden>Спробувати знову</button>
</div>`;

const noCoverage = `
  <section id="no-coverage" hidden>
    <svg class="icon" aria-hidden="true"><use href="#calendar"/></svg>
    <h2>Графік для цього населеного пункту поки недоступний</h2>
    <p id="coverage-place"></p>
  </section>`;

function renderLanding(preview,operators=liveOperators) {
  const providers=browserOperators(operators);
  return String.raw`<!doctype html>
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
  ${preview ? '<meta name="robots" content="noindex,nofollow">' : '<meta name="description" content="LightFlow — графіки відключень світла та пошук підчерги за адресою в Україні.">'}
  <link rel="preload" href="${catalogURL}" as="fetch" crossorigin="anonymous">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 36'%3E%3Crect width='36' height='36' rx='8'/%3E%3Cpath fill='%23ffda52' d='M17 3H28L18 15H29L8 33L14 19H4Z'/%3E%3C/svg%3E">
  <title>LightFlow — ${preview?'Населені пункти України':'години відключень'}</title>
  <style>${styles}${countryStyles}${panelStyles}</style>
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
  <symbol id="possible" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4.6 2.55C12.6 12.2 12 12.6 12 14m0 3h.01"/></symbol>
  <symbol id="lit" viewBox="0 0 24 24"><path d="M13.8 2 4 13.6h7.1L10.2 22 20 10.4h-7.1L13.8 2Z" fill="currentColor"/></symbol>
  <symbol id="unlit" viewBox="0 0 24 24"><path d="m3 3 18 18M7.7 9.2 4 13.6h7.1L10.2 22l5.3-6.3m2.4-2.8 2.1-2.5h-7.1l.9-8.4-3.6 4.3"/></symbol>
  <symbol id="bulb" viewBox="0 0 32 32"><path d="M13 26h6m-5 3h4M12 22c0-3-3.5-4.1-3.5-8.5a7.5 7.5 0 0 1 15 0C23.5 18 20 19 20 22Z"/><path d="M16 1v1.6M4 13H2m28 0h-2M6.5 5.8 5 4.3m20.5 1.5L27 4.3M16 22v-7m-2.5-1.5L16 15l2.5-1.5"/></symbol>
  <symbol id="calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4m-8 7h2m4 0h2m-8 3h2"/></symbol>
</svg>
${catalogLoading}
<main id="location-screen" hidden>
  <header class="location-header">
    <button id="cancel-location" type="button" hidden>
      <svg class="icon" aria-hidden="true"><use href="#arrow"/></svg>Назад
    </button>
    <div class="brand">${brand}</div>
  </header>
  ${locationMarkup}
</main>
<main id="home" hidden tabindex="-1" aria-labelledby="place-name">
  <header class="picker">
    <h1 class="brand">${brand}</h1>
    ${pickerMarkup}
  </header>
  ${noCoverage}
  <section id="external-schedule" hidden aria-labelledby="external-title">
    <svg class="icon" aria-hidden="true"><use href="#calendar"/></svg>
    <h2 id="external-title">Графік доступний лише в оператора</h2>
    <p id="external-info"></p>
    <a id="external-bot" target="_blank" rel="noopener noreferrer"></a>
    <a id="external-site" target="_blank" rel="noopener noreferrer"></a>
    <div id="external-more"></div>
  </section>
  <section id="schedule" tabindex="-1" aria-label="Графік електропостачання">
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
          <div id="status"><span id="dial-label">Підчерга</span> <span id="dial-queue"></span></div>
          <span id="current-state" class="sr-only" role="status"></span>
        </div>
      </div>
      <div class="agenda">
        <div id="change" hidden>
          <div role="status">
            <strong id="change-kind"></strong>
            <time id="change-time"></time>
          </div>
          <div id="countdown" role="timer"></div>
        </div>
        <p id="possible-note" hidden>Фіолетовим позначено можливі відключення.</p>
        <p id="switching-note" hidden>Під час перемикань світла може не бути.</p>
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
  <footer id="site-footer">
    ${panelMarkup}
    <a id="source-link" href="" rel="noopener noreferrer" target="_blank">
      <span id="source-name"></span>
      <svg class="icon" aria-hidden="true"><use href="#external"/></svg>
    </a>
    <button type="button" id="reload" aria-label="Оновити графік"><span id="updated"></span>
      <svg class="icon" aria-hidden="true"><use href="#refresh"/></svg>
    </button>
  </footer>
</main>
<script>
(async function () {
  'use strict';
  const el = id => document.getElementById(id);
  ${countdownScript}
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
  function nextDate(date) {
    const day=new Date(date+'T12:00:00Z');
    day.setUTCDate(day.getUTCDate()+1);
    return day.toISOString().slice(0,10);
  }
  function scheduleDate() {
    const today=kyivDate();
    return tomorrow ? nextDate(today) : today;
  }

  function showSource(url) {
    if (!operator) return;
    const known=typeof url==='string' && operator.links.some(prefix=>url.startsWith(prefix));
      const telegram=known && /^https:\/\/t\.me\/(?:pat_cherkasyoblenergo|kharkivenergy)\/\d+$/.test(url);
    const backup=operator.links[1] && url===operator.links[1];
    const media=known && (operator.id!=='cherkasy' ? operator.links.includes(url) : /^https:\/\/(?:www\.)?cherkasyoblenergo\.com\/media\/[a-z0-9-]+$/i.test(url));
    el('source-link').href=media||telegram ? url : operator.source;
    el('source-name').textContent=telegram ? 'Telegram обленерго'
      : backup && operator.id==='dtek-kyiv' ? 'YASNO · Київ'
      : operator.id==='dtek-kyiv-region' && url===operator.links[2] ? 'Неофіційна копія · Буде світло'
      : operator.id==='dtek-kyiv-region' && url===operator.links[3] ? 'Неофіційна копія · ГПВ-UA'
      : backup && operator.id==='chernivtsi' ? 'Неофіційна копія · Світлячок'
      : backup && ['vinnytsia','zaporizhzhia'].includes(operator.id) ? 'Неофіційна копія · Буде світло'
      : ['poltava','chernivtsi'].includes(operator.id) && url===operator.links[2] ? 'Неофіційна копія · ГПВ-UA'
      : backup && ['dtek-kyiv-region','poltava','rivne'].includes(operator.id) ? 'Неофіційна копія · outage-data-ua'
      : operator.name;
  }

  function scheduleURL(queue,date) {
    return '/api/v2/schedule?'+new URLSearchParams({operator:operator.id,queue,date});
  }
  function sameResponse(data,date) {
    return !!operator && data?.operator===operator.id && data.date===date &&
      (!data.expiresAt || Date.parse(data.expiresAt)>Date.now());
  }
  let expiresAt=0;

  function clearUnknown(message) {
    hideChoices();
    activeSchedule=null;
    expiresAt=0;
    followingDay=undefined;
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

  const states={
    scheduled_on:{css:'on',icon:'#lit',statusIcon:'#bulb',label:'Електропостачання за графіком'},
    scheduled_off:{css:'off',icon:'#unlit',label:'Відключення за графіком'},
    unconfirmed:{css:'unconfirmed',icon:'#possible',label:'Немає підтверджених даних',note:'Немає даних'},
    switching:{css:'switching',icon:'#refresh',label:'Перемикання, світла може не бути',note:'Перемикання'},
    possible_off:{css:'possible',icon:'#possible',label:'Можливе відключення',note:'Можливе відключення'}
  };
  function validate(data, future=tomorrow) {
    const stale=data.trust==='stale' && data.caution && !future && data.date===kyivDate();
    if((!stale && !(Date.parse(data.expiresAt)>Date.now())) || data.kind!=='schedule' || !(future ? data.state==='future_schedule' : Object.hasOwn(states,data.state)))return false;
    if(!Array.isArray(data.periods) || data.periods.length<1)return false;
    let cursor=0;
    for(const p of data.periods) {
      if(!isValidTime(p.start)||!isValidTime(p.end)||
        !Object.hasOwn(states,p.state))return false;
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
  let activeSchedule=null;
  let followingDay; // undefined until checked, null when no schedule is confirmed

  // The last period can continue past midnight. Only a different state is a change.
  async function loadFollowingDay(today,request) {
    const date=nextDate(today.date);
    const url=scheduleURL(today.queue,date);
    let verified=null;
    try {
      const response=await fetch(url,{cache:'no-store',headers:{'X-LightFlow-Sources':'1'},signal:request.signal});
      if(response.ok) {
        let data=await response.json();
        if (data.choices) {
          const next=data.choices[0];
          if (next && ['official','matched'].includes(next.trust) &&
              (next.sourceUrl===today.sourceUrl || (today.official && next.official)))
            data={...data,...next};
        }
        if(sameResponse(data,date) && data.queue===today.queue && validate(data,true))verified=data;
      }
    } catch { /* Keep today's verified intervals if tomorrow is unavailable. */ }
    if(request!==pending || today!==activeSchedule || today.date!==kyivDate())return;
    followingDay=verified;
    renderChange(today.periods.at(-1));
  }

  function renderChange(interval) {
    const change=nextChange(interval,followingDay,new Date(),activeSchedule.periods);
    const kind=el('change-kind'),time=el('change-time'),timer=el('countdown');
    time.hidden=timer.hidden=!change;
    if(!change) {
      let note='';
      if(followingDay!==undefined)note=followingDay?'До кінця завтрашнього дня без змін':'До кінця дня без змін';
      if(interval.state==='unconfirmed')note='Немає підтверджених даних до кінця дня';
      if(kind.textContent!==note)kind.textContent=note;
      time.removeAttribute('datetime');
      time.textContent=timer.textContent='';
      return;
    }
    const {at,overnight,left,label}=change;
    const date=overnight ? followingDay.date : activeSchedule.date;
    const when=(overnight?'Завтра':'Сьогодні')+(at.startsWith('11:')?' об ':' о ')+at;
    if(kind.textContent!==label)kind.textContent=label;
    time.dateTime=date+'T'+at;
    if(time.textContent!==when)time.textContent=when;
    const parts=formatLength(left).split(/(\d+)/);
    timer.replaceChildren('через ',...parts.map((part,i)=>i%2?makeNode('strong','',part):part));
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
        class:'dial-segment '+states[span.state].css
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
    el('dial').setAttribute('aria-label','Круговий графік на '+el('day').textContent+', '+el('dial-label').textContent.toLowerCase()+' '+data.queue);
    el('dial-queue').textContent=data.queue;
    const staticDial=tomorrow || !!data.caution;
    el('dial-queue').hidden=staticDial;
    el('dial-hand').style.display=staticDial?'none':'';
    el('change').hidden=staticDial;
    if(staticDial) {
      el('status-card').className='status';
      el('status-icon').setAttribute('href','#calendar');
      el('dial-current').textContent=data.queue;
      el('current-state').textContent='';
    } else updateDialClock();
  }
  function updateDialClock() {
    if(document.hidden || home.hidden || !hasCoverage())return;
    if(mappingDay!==kyivDate()) {
      const version=mappingVersion();
      mappingDay=kyivDate();
      if (place && version!==mappingVersion()) { choosePlace(place,false,operator?.id); return; }
    }
    if(expiresAt && expiresAt<=Date.now()) {
      resetDisplay();
      load();
      return;
    }
    if(followingDay && Date.parse(followingDay.expiresAt)<=Date.now()) {
      followingDay=null;
      if (activeSchedule) renderChange(activeSchedule.periods.at(-1));
    }
    if(el('day').dateTime!==scheduleDate()) {
      load();
      return;
    }
    if(!activeSchedule || tomorrow || activeSchedule.caution)return;
    const seconds=kyivSeconds();
    const minuteNow=seconds/60;
    const interval=activeSchedule.periods.find(p=>
      minute(p.start)<=minuteNow && minuteNow<minute(p.end));
    if(!interval)return;
    const now=[Math.floor(seconds/3600),Math.floor(seconds/60)%60].map(n=>String(n).padStart(2,'0')).join(':');
    const newMinute=el('dial-current').textContent!==now;
    if(newMinute)el('dial-current').textContent=now;
    const index=activeSchedule.periods.indexOf(interval);
    const row=el('outages').children[index];
    const newPeriod=!row.hasAttribute('aria-current');
    if(newPeriod) {
      el('outages').querySelector('[aria-current]')?.removeAttribute('aria-current');
      row.setAttribute('aria-current','time');
      const state=states[interval.state];
      el('status-card').className='status '+state.css;
      el('status-icon').setAttribute('href',state.statusIcon||state.icon);
      el('current-state').textContent=state.label;
      if(interval.end==='24:00')loadFollowingDay(activeSchedule,pending);
    }
    if(newMinute || newPeriod)renderChange(interval);
    const start=positionAt(minuteNow,156),end=positionAt(minuteNow,184);
    const hand=el('dial-hand-line'),dot=el('dial-hand-dot');
    hand.setAttribute('x1',start.x);hand.setAttribute('y1',start.y);
    hand.setAttribute('x2',end.x);hand.setAttribute('y2',end.y);
    dot.setAttribute('cx',end.x);dot.setAttribute('cy',end.y);
  }

  function show(data) {
    activeSchedule=data;
    el('possible-note').hidden=!data.periods.some(p=>p.state==='possible_off');
    el('switching-note').hidden=!data.periods.some(p=>p.state==='switching');
    const list=el('outages');
    list.replaceChildren();
    for(const span of data.periods) {
      const off=span.state==='scheduled_off';
      const state=states[span.state];
      const item=makeNode('div','segment '+state.css);
      const icon=svgElement('svg',{class:'icon','aria-hidden':'true'});
      icon.append(svgElement('use',{href:state.icon}));
      const duration=minute(span.end)-minute(span.start);
      const time=makeNode('span',off?'outage-time':'power-time');
      time.append(span.start,makeNode('span','range-dash','–'),span.end);
      const detail=makeNode('span','duration',state.note||formatLength(duration));
      if (state.note) detail.setAttribute('aria-hidden','true');
      item.append(icon,makeNode('span','sr-only',(data.caution?'Орієнтовно. ':'')+state.label),time,detail);
      list.append(item);
    }
    drawDial(data);
    showChecked(data);
    showSource(data.sourceUrl);
    el('available').hidden=false;
    el('empty').hidden=true;
  }

  function showChecked(data) {
    const time=data.checkedAt ? stamp.format(new Date(data.checkedAt)) : '';
    const copy=['chernivtsi','rivne','vinnytsia'].includes(operator.id) && operator.links.slice(1).includes(data.sourceUrl);
    el('updated').textContent=time?(copy?'Перевірено ':'Оновлено ')+time:'';
    el('updated').dataset.time=time;
  }
  ${catalogBoot}
  const storagePrefix = '${preview?"lightflow.ukraine.":"lightflow."}';
  ${panelScript}
  const providers=${JSON.stringify(providers).replace(/</g,'\\u003c')};
  const noDataRegions=${JSON.stringify(sources.uncovered)};
  const otherNetworks=${JSON.stringify(sources.operators.filter(o=>o.status==='directory')).replace(/</g,'\\u003c')};
  let pending=null;
  ${pickerScript}
  async function load() {
    if(home.hidden || !hasCoverage())return;
    pending?.abort();
    const request=new AbortController();
    pending=request;
    el('reload').disabled=true;
    const date=scheduleDate();
    if(date!==el('day').dateTime)resetDisplay();
    const url=scheduleURL(selectedQueue||'all',date);
    try {
      const response=await fetch(url,{cache:'no-store',headers:{'X-LightFlow-Sources':'1'},signal:request.signal});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(request!==pending || date!==scheduleDate())return;
      if(!sameResponse(data,date))throw Error();
      expiresAt=Date.parse(data.expiresAt)||0;
      if(!selectedQueue) {
        if (data.sharedSource) showChoices(data);
        else { hideChoices(); showSource(data.sourceUrl); showChecked(data); }
        showOverview(data);
        return;
      }
      if (data.choices?.length && data.queue===selectedQueue) { showChoices(data); return; }
      if(data.date!==date || data.queue!==selectedQueue || !validate(data)) {
        const info=data.reason==='suspended' && data.sourceKind==='yasno' ? 'За даними YASNO, графік призупинено через екстрені відключення' :
          data.reason==='suspended' ? 'Дію графіка призупинено' :
          operator.id==='zaporizhzhia' && data.reason==='new_revision_not_verified' ? 'Для цієї підчерги немає підтверджених годин' :
          data.reason==='stale' ? 'Графік уточнюється' :
          data.reason==='source_unavailable' ? 'Не вдалося оновити графік' :
          operator.id==='chernivtsi' && data.reason==='not_published' ? bukovynaPending(data) :
          operator.copySources && data.reason==='new_revision_not_verified' ? 'Графік не підтверджено' :
          operator.copySources && data.reason==='not_published' ? missingCopyMessage() :
          tomorrow && data.reason==='not_published' ? (operator.id==='kirovohrad'?'Графік на завтра поки недоступний':'Графік на завтра ще не опубліковано') :
          data.reason==='not_published' && ['volyn','zakarpattia','prykarpattia','rivne'].includes(operator.id)
            ? 'Оператор ще не опублікував графік на сьогодні' : 'Графік поки недоступний';
        clearUnknown(info);
        if ((operator.id==='vinnytsia' || (['rivne','chernivtsi'].includes(operator.id) && data.reason==='not_published')) &&
            operator.links.slice(1).includes(data.sourceUrl)) {
          showSource(data.sourceUrl);
          showChecked(data);
        }
        if(data.reason==='suspended') {
          expiresAt=Date.parse(data.expiresAt)||0;
          showSource(data.sourceUrl);
        }
        return;
      }
      hideChoices();
      show(data);
    } catch {
      if(request!==pending)return;
      if(!selectedQueue) { hideChoices(); showOverview(null); }
      else clearUnknown('Не вдалося оновити графік');
    } finally {
      if(request===pending)el('reload').disabled=false;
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
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){updateDialClock();load();}});
  setInterval(()=>{if(!document.hidden)load();}, 2*60*1000);
  if (!home.hidden && hasCoverage()) {
    resetDisplay();
    load();
  }
})();
</script>
</body>
</html>`;

}

const HTML = renderLanding(false);
const previewHTML=renderLanding(true);
export function landingResponse({preview=false,operators=liveOperators}={}) {
  const html=operators!==liveOperators ? renderLanding(preview,operators) : preview ? previewHTML : HTML;
  return new Response(html, {status: 200, headers: {
    ...(preview ? {'X-Robots-Tag':'noindex, nofollow'} : {}),
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  }});
}
