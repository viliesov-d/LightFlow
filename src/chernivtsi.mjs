import { clockOf } from './periods.mjs';
import { readText } from './source-text.mjs';
import { kyivClock, FRESH_FOR_MS } from './kyiv-clock.mjs';
import { gpv, parseIntervals } from './schedule-copies.mjs';

export const chernivtsiSource='https://oblenergo.cv.ua/shutdowns/';
export const chernivtsiBackup='https://github.com/ABovsh/svitlyachok-data/blob/main/data/chernivtsi.json';
export const chernivtsiGpv='https://gpv-ua.com/chernivetska-oblast';
export const svitlyachokLifetime=70*60*1000;
const mirror='https://raw.githubusercontent.com/ABovsh/svitlyachok-data/main/data/chernivtsi.json';
export const chernivtsiGroups=Array.from({length:12},(_,i)=>String(i+1));

function decode(codes) {
  const outages=[],possible=[];
  for (let i=0;i<48;i++) {
    if (codes[i]==='1') continue;
    const start=clockOf(i*30),end=clockOf((i+1)*30);
    const list=codes[i]==='0' ? outages : possible;
    if (list.at(-1)?.end===start) list.at(-1).end=end;
    else list.push({start,end});
  }
  return {kind:'schedule',outages,possible};
}

async function backup({at=new Date(),dates,fetcher}) {
  const copy=JSON.parse(await readText(await fetcher(mirror),32*1024));
  const checked=new Date(copy?.checked);
  const stamp=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+0[23]:00$/;
  if (copy?.region!=='chernivtsi' || !stamp.test(copy.checked) || !stamp.test(copy.updated) ||
      !(Date.parse(copy.updated)<=+checked) || checked>at || at-checked>=svitlyachokLifetime ||
      kyivClock(checked).date!==dates[0] || !copy.days?.[dates[0]]) throw Error('Unverified Chernivtsi copy');
  return dates.flatMap(date=>{
    const day=copy.days[date];
    if (!day) return [];
    if (Object.keys(day).length!==12 || !chernivtsiGroups.every(q=>typeof day[q]==='string' && /^[013]{48}$/.test(day[q])))
      throw Error('Incomplete Chernivtsi copy');
    return chernivtsiGroups.map(queue=>({
      operator:'chernivtsi',date,queue,sourceUrl:chernivtsiBackup,sourceKind:'svitlyachok',
      checkedAt:checked.toISOString(),...decode(day[queue])
    }));
  });
}

async function gpvBackup({dates,fetcher,at=new Date(),now=()=>at}) {
  const html=await readText(await fetcher(chernivtsiGpv),1024*1024);
  const checked=now();
  const copy=gpv(html,checked,'chernivtsi','Чернівціобленерго',chernivtsiGroups);
  if (copy.failed || checked-copy.time>=FRESH_FOR_MS || copy.queues.size!==12 ||
      kyivClock(new Date(copy.time)).date!==dates[0] || !dates.every(d=>copy.dates.includes(d)))
    throw Error('Unverified Chernivtsi GPV copy');
  const checkedAt=new Date(copy.time).toISOString();
  return dates.flatMap(date=>{
    const index=copy.dates.indexOf(date);
    return chernivtsiGroups.map(queue=>{
      const day=copy.queues.get(queue)[index];
      const source={operator:'chernivtsi',queue,date,sourceUrl:chernivtsiGpv,sourceKind:'gpv',checkedAt};
      // An unknown day has no published table. An explicitly published
      // empty schedule is different and must carry both publication clocks.
      if (day.status==='unknown' && day.publishedAt===null && day.changedAt===null &&
          day.minutesOff===0 && Array.isArray(day.intervals) && !day.intervals.length &&
          Array.isArray(day.events) && !day.events.length)
        return {...source,kind:'unknown',reason:'not_published'};
      if (!(Date.parse(day.publishedAt)<=copy.time && Date.parse(day.changedAt)<=copy.time))
        throw Error('Undated Chernivtsi group');
      return {...source,kind:'schedule',...parseIntervals(day,true,'possible')};
    });
  });
}

export async function collectChernivtsi(options) {
  let failure;
  try {
    const rows=await official(options);
    if (rows.length) return rows;
  } catch (error) { failure=error; }
  try { return await backup(options); }
  catch {
    try { return await gpvBackup(options); }
    catch {
      if (failure) throw failure;
      return [];
    }
  }
}

async function official({dates,fetcher}) {
  const html=(await readText(await fetcher(chernivtsiSource),256*1024)).replace(/<!--[\s\S]*?-->/g,'');
  const tables=html.split(/<div id="gsv"[^>]*>/).slice(1);
  if (!tables.length) throw Error('No timetable');
  return dates.flatMap(date=>{
    const day=date.split('-').reverse().join('.');
    const matches=tables.filter(t=>t.match(/^\s*<ul>\s*<p>([\d.]+)\s*<\/p>/)?.[1]===day);
    if (!matches.length) return [];
    const rows=new Map();
    if (matches.length===1) {
      const table=matches[0];
      const labels=[...table.matchAll(/<li id="grp(\d+)" data-id="\1">Група<b>\1<\/b><\/li>/g)];
      const hours=[...table.split('<div id="inf',1)[0].matchAll(/<u><b>(\d\d)<em>:00<\/em><\/b>(?:<b>00<em>:00<\/em><\/b>)?<u>\1<em>:30<\/em><\/u><\/u>/g)];
      if (labels.length===12 && labels.every((m,i)=>m[1]===chernivtsiGroups[i]) &&
          hours.length===24 && hours.every((m,i)=>Number(m[1])===i)) {
        for (const [,queue,cells] of table.matchAll(/<div id="inf(\d+)" data-id="\1">([\s\S]*?)<\/div>/g)) {
          const valid=/^(?:<u>з<\/u>|<o>в<\/o>|<s>мз<\/s>){48}$/.test(cells);
          rows.set(queue,rows.has(queue) || !valid ? null :
            decode(cells.replaceAll('<u>з</u>','1').replaceAll('<o>в</o>','0').replaceAll('<s>мз</s>','3')));
        }
      }
    }
    return chernivtsiGroups.map(queue=>({
      operator:'chernivtsi',date,queue,sourceUrl:chernivtsiSource,sourceKind:'official_table',
      ...rows.get(queue)??{kind:'unknown'}
    }));
  });
}
