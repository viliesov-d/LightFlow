import { kyivClock } from './kyiv-clock.mjs';
import { groups } from './kirovohrad.mjs';
import { readText } from './source-text.mjs';

export const dtekSource='https://www.dtek-dnem.com.ua/ua/shutdowns';
export const cekSource='https://cek.dp.ua/index.php/cpojivaham/vidkliuchennia.html';
export const cekAddresses='https://cek.dp.ua/index.php/cpojivaham/pobutovi-spozhyvachi/viznachennya-chergy.html';
export const dtekGroups=Array.from({length:18},(_,i)=>(i+1)+'.1');

const time=slot=>String(Math.floor(slot/2)).padStart(2,'0')+(slot%2?':30':':00');
const halves={yes:[0,0],no:[1,1],first:[1,0],second:[0,1]};

// Only the fact table is dated. The recurring preset also contains unrelated
// networks, possible restrictions and groups with no daily timetable.
export function decodeDtek(hours) {
  if (!hours || Object.keys(hours).length!==24) return null;
  const outages=[];
  for (let i=0;i<24;i++) {
    const code=hours[i+1];
    if (typeof code!=='string' || !Object.hasOwn(halves,code)) return null;
    for (const [half,off] of halves[code].entries()) {
      if (!off) continue;
      const slot=2*i+half,start=time(slot),end=time(slot+1);
      if (outages.at(-1)?.end===start) outages.at(-1).end=end;
      else outages.push({start,end});
    }
  }
  return outages;
}

export const menuKey='address-menu:dtek-dnipro:v1';
export function dtekMenu(html) {
  const match=html.match(/\bDisconSchedule\.streets\s*=\s*(\{[^\r\n<]+\})/);
  if (!match) throw Error('Street menu unavailable');
  return JSON.parse(match[1]);
}

// Reuse the public street names from a successful schedule fetch. Keep no
// form credentials, house data, search history or user-specific requests.
async function refreshMenu(kv,html) {
  if (await kv.get(menuKey+':fresh')) return;
  const menu=dtekMenu(html);
  if (!Array.isArray(menu['м. Дніпро']) || !menu['м. Дніпро'].length) return;
  const entries=Object.entries(menu).filter(([,names])=>Array.isArray(names) && names.every(n=>typeof n==='string'));
  await kv.put(menuKey,JSON.stringify(Object.fromEntries(entries)),{expirationTtl:86400});
  await kv.put(menuKey+':fresh','1',{expirationTtl:21600});
}

export async function collectDtek({dates,fetcher,kv}) {
  const html=await readText(await fetcher(dtekSource));
  const fact=html.match(/\bDisconSchedule\.fact\s*=\s*(\{[^\r\n<]+\})\s*;?\s*(?:<\/script>|$)/m);
  if (!fact) throw Error('Missing daily table');
  const {data}=JSON.parse(fact[1]);
  const rows=[];
  for (const [epoch,day] of Object.entries(data)) {
    if (!/^\d{10}$/.test(epoch)) continue;
    const {date,minutes}=kyivClock(new Date(Number(epoch)*1000));
    if (minutes!==0 || !dates.includes(date)) continue;
    for (const queue of dtekGroups) {
      const outages=decodeDtek(day?.['GPV'+queue]);
      const row={operator:'dtek-dnipro',date,queue,sourceUrl:dtekSource,sourceKind:'official_table'};
      rows.push(outages ? {...row,kind:'schedule',outages} : {...row,kind:'unknown'});
    }
  }
  if (kv && rows.some(r=>r.kind==='schedule')) {
    try { await refreshMenu(kv,html); }
    catch { console.warn('DTEK street menu refresh unavailable'); }
  }
  return rows;
}

const months='січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня'.split(' ');
function cekDate(date) {
  const [,month,day]=date.split('-');
  return Number(day)+' '+months[Number(month)-1];
}

export function parseCek(html,dates) {
  const text=html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]*>|&nbsp;|&#160;|[\u200b\ufe0f]/gi,' ').replace(/&[nm]dash;|[–—]/g,'-')
    .replace(/\s+/g,' ').toLowerCase();
  // Take only the general daily bulletin. Separate local notices (e.g.
  // Pavlohrad) can use the same queue numbers with different times.
  const header=/(\d{1,2} [а-яіїє]+)(?: (\d{4})(?: року)?)? з 00:00 до 24:00 застосовуватимуться відключення наступних черг\s*:/gu;
  const rows=[];
  for (const match of text.matchAll(header)) {
    const date=dates.find(d=>cekDate(d)===match[1] && (!match[2] || d.startsWith(match[2])));
    if (!date) continue;
    const body=text.slice(match.index+match[0].length,match.index+2000)
      .split(/попереджаємо|📢|шановні|дякуємо/u)[0];
    const blocks=body.split(/(?:🔹\s*)?черга\s+(\d\.\d)\s*:?\s*/u);
    const entries=new Map();
    for (let i=1;i<blocks.length;i+=2) {
      const value=blocks[i+1].trim();
      const spans=[...value.matchAll(/(\d\d:\d\d)\s*-\s*(\d\d:\d\d)/g)];
      const clean=value.replace(/\d\d:\d\d\s*-\s*\d\d:\d\d/g,'').replace(/[\s,;.✔🔹]/gu,'');
      const outages=spans.length && !clean ? spans.map(([,start,end])=>({start,end}))
        : /^без відключень\.?$/.test(value) ? [] : null;
      entries.set(blocks[i],entries.has(blocks[i]) ? null : outages);
    }
    for (const queue of groups) {
      const row={operator:'cek',date,queue,sourceUrl:cekSource,sourceKind:'official_notice'};
      const outages=entries.get(queue);
      rows.push(outages ? {...row,kind:'schedule',outages} : {...row,kind:'unknown'});
    }
  }
  return rows;
}

export async function collectCek({at,dates,fetcher}) {
  const page=await fetcher(cekSource);
  const serverTime=Date.parse(page.headers.get('Date'));
  if (!Number.isFinite(serverTime) || Math.abs(+at-serverTime)>300000) throw Error('Undated bulletin');
  return parseCek(await readText(page),dates);
}
