import { kyivClock } from './kyiv-clock.mjs';
import { copyTime } from './outage-copy.mjs';
import { groups } from './kirovohrad.mjs';
import { readText } from './source-text.mjs';

export const poltavaSource='https://www.poe.pl.ua/disconnection/power-outages/';
export const poltavaBackup='https://github.com/uapowerguardkit/outage-data-ua/blob/main/data/poltava.json';
const mirror='https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/poltava.json';
const months='січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня'.split(' ');
const clock=i=>String(Math.floor(i/2)).padStart(2,'0')+(i%2?':30':':00');
const localDate=date=>date.split('-').reverse().join('-');
const official=(date,queue)=>({operator:'poltava',date,queue,sourceKind:'official_table',sourceUrl:poltavaSource});
const unverified=date=>groups.map(queue=>({...official(date,queue),kind:'unknown'}));

function intervals(slots) {
  const outages=[],switching=[];
  for (const [i,state] of slots.entries()) {
    if (state===1) continue;
    const list=state===2 ? outages : switching;
    if (list.at(-1)?.end===clock(i)) list.at(-1).end=clock(i+1);
    else list.push({start:clock(i),end:clock(i+1)});
  }
  return {kind:'schedule',outages,switching};
}

// Use the dated horizontal table only. The same page repeats it vertically
// and lists the definite outages separately without the switching windows.
export function parsePoltava(html,date) {
  const [year,month,day]=date.split('-').map(Number);
  const heading=html.split('<p class="gpv-title">',1)[0].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const actual=heading.match(/(?:^|\s)(\d{1,2}) ([а-яіїєґ]+) (\d{4}) року/u);
  if (!actual || +actual[1]!==day || actual[2]!==months[month-1] || +actual[3]!==year)
    throw Error('Missing or mismatched Poltava date');
  const tables=[...html.matchAll(/<table class="gpv-table"[^>]*>([\s\S]*?)<\/table>/g)];
  if (tables.length!==1) throw Error('Missing or ambiguous Poltava table');
  const result=new Map();
  for (const [,row] of tables[0][1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    if (!row.includes('<td')) continue;
    const queue=row.match(/<td class="gpv-q"[^>]*>\s*([1-6]\.[12])\s*<\/td>/)?.[1];
    if (!queue || result.has(queue)) throw Error('Unexpected or duplicate Poltava queue');
    const cells=[...row.matchAll(/<td class="gpv-c ([^"]+)"[^>]*>/g)];
    if (cells.length!==48 || row.match(/<td\b/g)?.length!==49) throw Error('Incomplete Poltava day');
    const slots=cells.map(([tag,classes],i)=>{
      const codes=classes.split(/\s+/).filter(c=>c.startsWith('gpv-s'));
      if (codes.length!==1 || !/^gpv-s[123]$/.test(codes[0]) ||
          !tag.includes('title="'+queue+': '+clock(i)+'–'+clock(i+1)+' —'))
        throw Error('Unknown or misaligned Poltava slot');
      return Number(codes[0].at(-1));
    });
    result.set(queue,{...official(date,queue),...intervals(slots)});
  }
  if (result.size!==groups.length) throw Error('Missing Poltava queues');
  return groups.map(q=>result.get(q));
}

async function post(fetcher,action,date) {
  const url='https://www.poe.pl.ua/customs/'+action+'-info.php';
  return readText(await fetcher(url,{method:'POST',redirect:'manual',
    headers:{Referer:poltavaSource,'X-Requested-With':'XMLHttpRequest'},
    body:new URLSearchParams({seldate:JSON.stringify({date_in:localDate(date)})})
  }),512*1024);
}

function emergency(text,date,minutes) {
  const notices=JSON.parse(text);
  if (!Array.isArray(notices)) throw Error('Invalid Poltava notice');
  return notices.some(item=>{
    if (item.unloaddata!==localDate(date)) throw Error('Unexpected Poltava notice date');
    const type=Number(item.unloadingtypeid);
    if (type===4 || type===5) return false; // planned schedule or industrial limits
    if (![1,2,3].includes(type)) throw Error('Unknown Poltava notice');
    const start=Number(item.beginhour)*60+Number(item.beginminute);
    const end=Number(item.endhour)*60+Number(item.endminute);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start<0 || end<=start || end>1440) return true;
    return start<=minutes && minutes<=end;
  });
}

// In the copy "first" records only the first half-hour outage and can
// omit the following switching window. Treat that half-hour as uncertain.
const halves={yes:[1,1],no:[2,2],first:[2,3],second:[1,2],maybe:[3,3],mfirst:[3,1],msecond:[1,3]};
async function backup(fetcher,at,date) {
  const copy=JSON.parse(await readText(await fetcher(mirror,{redirect:'error'}),256*1024));
  const checkedAt=copyTime(copy,'poltava','Полтава та обл.',at);
  const fact=copy?.fact;
  if (!checkedAt || !Number.isSafeInteger(fact?.today) || fact.today%60!==0 ||
      /ГАВ|аварійн|екстрен|скасован|припинен/iu.test(copy.attention?.text??'')) return [];
  const midnight=kyivClock(new Date(fact.today*1000));
  const table=fact.data?.[fact.today];
  if (midnight.date!==date || midnight.minutes!==0 || !table || Object.keys(table).length!==12) return [];
  return groups.map(queue=>{
    const hours=table['GPV'+queue];
    if (!hours || Object.keys(hours).length!==24) throw Error('Incomplete Poltava copy');
    const slots=Array.from({length:24},(_,i)=>{
      const code=hours[i+1];
      if (typeof code!=='string' || !Object.hasOwn(halves,code)) throw Error('Unknown Poltava hour');
      return halves[code];
    }).flat();
    return {operator:'poltava',queue,date,sourceUrl:poltavaBackup,sourceKind:'outage_data_ua',
      checkedAt,...intervals(slots)};
  });
}

export async function collectPoltava({dates:[today,tomorrow],fetcher,at=new Date()}) {
  // Two daily tables, today's emergency notices, at most one fallback.
  const [current,next,alerts]=await Promise.allSettled([
    post(fetcher,'newgpv',today),tomorrow ? post(fetcher,'newgpv',tomorrow) : '',
    post(fetcher,'unloading',today).then(text=>emergency(text,today,kyivClock(at).minutes))
  ]);
  const rows=[];
  if (alerts.value) {
    rows.push(...groups.map(queue=>({...official(today,queue),kind:'suspended'})));
  } else if (current.value?.includes('gpv-table') && alerts.status==='fulfilled') {
    try { rows.push(...parsePoltava(current.value,today)); }
    catch { rows.push(...unverified(today)); }
  } else {
    try { rows.push(...await backup(fetcher,at,today)); }
    catch { console.warn('Poltava backup unavailable'); }
    if (!rows.length) rows.push(...groups.map(queue=>({date:today,queue,kind:'unknown',
      reason:'source_unavailable',error:current.reason??alerts.reason})));
  }
  if (next.value?.trim()) {
    try { rows.push(...parsePoltava(next.value,tomorrow)); }
    catch { rows.push(...unverified(tomorrow)); }
  }
  return rows;
}
