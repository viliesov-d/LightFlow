export const panelMarkup=`
<div id="source-panel" hidden>
  <button id="source-info" type="button" aria-expanded="false" aria-controls="source-refs">
    <span id="trust-label" role="status"></span>
    <span id="source-time"></span>
    <svg class="icon" aria-hidden="true"><use href="#chevron"/></svg>
  </button>
  <div id="source-refs" hidden>
    <div id="source-options" role="group" aria-label="Вибір графіка" hidden></div>
    <p id="trust-note"></p>
    <div id="source-links"></div>
  </div>
</div>`;

export const panelStyles=`
#site-footer:has(#source-panel:not([hidden])) {
  display:grid; grid-template-columns:minmax(0,1fr) auto; gap:0 8px; padding:7px 0; font-size:13px
}
#source-panel:not([hidden]) ~ #source-link { display:none }
#source-panel { display:contents; --tone:#d3b658 }
#source-panel[data-trust=official] { --tone:#65b398 }
#source-panel[data-trust=matched] { --tone:#85b3de }
#source-panel[data-trust=conflict] { --tone:#e6a761 }
#source-panel[data-trust=stale] { --tone:#db9185 }
#source-info { justify-self:start; display:flex; gap:7px; text-align:left; color:var(--dim); font-weight:400 }
#source-info:hover,#source-info[aria-expanded=true] { color:var(--ink) }
#source-info[aria-expanded=true] .icon { transform:rotate(180deg) }
#trust-label { display:flex; align-items:center; gap:7px }
#trust-label:before { content:""; width:6px; height:6px; border-radius:50%; background:var(--tone); flex:none }
#source-time:before { content:"·"; margin-right:7px }
#source-panel:not([hidden]) ~ #reload { grid-area:1/2; font-size:12px }
#source-refs { grid-area:2/1/3/-1; padding:6px 0; font-size:13px }
#source-links { display:flex; flex-wrap:wrap; gap:0 22px }
#source-links a { gap:8px; color:var(--ink) }
#source-links a span { color:var(--dim); font-size:12px }
#source-options { display:flex; flex-wrap:wrap; gap:4px; padding:4px; border-radius:13px; background:var(--surface); margin-bottom:10px; max-width:430px }
#source-options button { flex:1 1 110px; padding:5px; border-radius:10px; font-weight:550 }
#source-options button:hover { background:#242426 }
#source-options button[aria-pressed=true] { color:var(--light); background:#343126 }
.trust-caption { color:var(--dim); font-size:12px; flex-basis:100% }
@media(max-width:680px) {
  #source-info { display:grid; grid-template-columns:minmax(0,auto) auto; gap:1px 6px; font-size:12px }
  #source-info .icon { grid-area:1/2/3; align-self:center }
  #source-time { grid-area:2/1; padding-left:13px; overflow-wrap:anywhere }
  #source-time:before { content:none }
  #source-panel:not([hidden]) ~ #reload #updated { font-size:0 }
  #source-panel:not([hidden]) ~ #reload #updated:after { content:attr(data-time); font-size:12px }
}
`;

export const panelScript=String.raw`
  const trustNames={official:'Офіційний графік',matched:'Збіг у двох джерелах',single:'Непідтверджений графік',
    conflict:'Графіки відрізняються',stale:'Застарілі дані'};
  const sourceInfo=el('source-info');
  function hideChoices() {
    el('source-panel').hidden=true;
    el('source-refs').hidden=true;
    sourceInfo.setAttribute('aria-expanded','false');
    el('updated').removeAttribute('title');
  }
  sourceInfo.addEventListener('click',()=>{
    const refs=el('source-refs');
    refs.hidden=!refs.hidden;
    sourceInfo.setAttribute('aria-expanded',String(!refs.hidden));
  });
  function sourceStamp(time) {
    const d=new Date(time);
    return (kyivDate()===calendar.format(d)?'':dates.format(d)+' ')+stamp.format(d);
  }
  function showChoices(data) {
    const key=storagePrefix+'source.'+operator.id;
    const choices=data.sharedSource?[data.sharedSource]:data.choices;
    const panel=el('source-panel'),options=el('source-options'),refs=el('source-links');
    let saved;
    try { saved=localStorage.getItem(key); } catch {}
    const selected=choices[0].official?choices[0]:choices.find(c=>c.sourceUrl===saved) || choices[0];
    const buttons=[];
    options.replaceChildren();
    options.hidden=choices.length<2;
    refs.replaceChildren();
    function select(choice) {
      if (!data.sharedSource) {
        const caution=!['official','matched'].includes(choice.trust);
        const view={...data,...choice,caution};
        if (data.operator!==operator?.id || data.date!==scheduleDate() || data.queue!==selectedQueue) return;
        if (!sameResponse(data,data.date) || !validate(view)) {
          clearUnknown('Графік уточнюється');
          return;
        }
        followingDay=undefined;
        expiresAt=Date.parse(data.expiresAt)||0;
        show(view);
      }
      panel.hidden=false;
      panel.dataset.trust=choice.trust;
      el('trust-label').textContent=trustNames[choice.trust];
      const time=sourceStamp(choice.checkedAt);
      const label=choice.trust==='matched'?choice.refs.map(ref=>ref.name).join(' і '):choice.name;
      el('source-time').textContent=choices.length>1?label+' · Обрати джерело':label;
      sourceInfo.title=choices.length>1?'Обрати джерело':'Джерела та час перевірки';
      el('updated').textContent='Перевірено '+time;
      el('updated').dataset.time=time;
      el('updated').title='Перевірено '+time;
      el('trust-note').textContent={
        single:'Дані з одного неофіційного джерела. Фактичні години можуть відрізнятися.',
        conflict:'Оберіть джерело. Вибір збережеться для цього оператора.',
        matched:'Час відключень збігається в обох копіях. Це не офіційне підтвердження.',
        official:choices.length>1?'Інше джерело вказує інші години. Першим показано графік оператора.':'',
        stale:'Остання успішна перевірка — '+time+'. Графік міг змінитися.'
      }[choice.trust];
      buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(choices[i]===choice)));
    }
    for (const c of choices) {
      for (const ref of c.refs) {
        const link=makeNode('a','',ref.name+' ↗');
        link.href=ref.url;
        link.target='_blank';
        link.rel='noopener noreferrer';
        link.append(makeNode('span','',sourceStamp(ref.checkedAt)));
        refs.append(link);
      }
      if (choices.length<2) continue;
      const button=makeNode('button','',c.name);
      button.type='button';
      button.addEventListener('click',()=>{
        try { localStorage.setItem(key,c.sourceUrl); } catch {}
        select(c);
        el('source-refs').hidden=true;
        sourceInfo.setAttribute('aria-expanded','false');
        sourceInfo.focus({preventScroll:true});
        el('schedule').scrollIntoView({block:'start'});
      });
      buttons.push(button);
      options.append(button);
    }
    select(selected);
  }
`;
