import { kyivBackup } from './kyiv-backup.mjs';
import { kyivClock } from './kyiv-clock.mjs';
import { groups } from './kirovohrad.mjs';
import { readText } from './source-text.mjs';

const numbered=count=>Array.from({length:count},(_,i)=>i+1+'.1');
function network(id,code,region,center,queues) {
  return {id,region,center,queues,source:'https://www.dtek-'+code+'.com.ua/ua/shutdowns',
    menuKey:'address-menu:'+id+':v1',csrf:'_csrf-dtek-'+code};
}

export const dtekNetworks=[
  network('dtek-dnipro','dnem','UA12','м. Дніпро',numbered(18)),
  network('dtek-kyiv','kem','UA80','м. Київ',numbered(60)),
  network('dtek-kyiv-region','krem','UA32','м. Бровари',groups),
  network('dtek-odesa','oem','UA51','м. Одеса',groups)
];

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

export function dtekMenu(html,network) {
  const match=html.match(/\bDisconSchedule\.streets\s*=\s*(\{[^\r\n<]+\}|\[[^\r\n<]+\])/);
  if (!match) throw Error('Street menu unavailable');
  const menu=JSON.parse(match[1]);
  // Kyiv city has a single street array and no city selector.
  if (Array.isArray(menu)!==(network.id==='dtek-kyiv')) throw Error('Unexpected street menu');
  return Array.isArray(menu) ? {[network.center]:menu} : menu;
}

// Reuse the public street names from a successful schedule fetch. Keep no
// form credentials, house data, search history or user-specific requests.
async function refreshMenu(kv,html,network) {
  const {menuKey,center}=network;
  if (await kv.get(menuKey+':fresh')) return;
  const menu=dtekMenu(html,network);
  if (!Array.isArray(menu[center]) || !menu[center].length) return;
  const entries=Object.entries(menu).filter(([,names])=>Array.isArray(names) && names.every(n=>typeof n==='string'));
  await kv.put(menuKey,JSON.stringify(Object.fromEntries(entries)),{expirationTtl:86400});
  await kv.put(menuKey+':fresh','1',{expirationTtl:21600});
}

export async function collectDtek(network,options) {
  let primary,error;
  for (let attempt=0;attempt<2;attempt++) {
    try {
      primary=await dailyTable(network,options);
      error=null;
      break;
    } catch (cause) {
      error=cause;
      if (attempt || !/HTTP 5\d\d|network|connection|fetch failed/i.test(String(cause))) break;
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }
  if (network.id==='dtek-kyiv') {
    const key=row=>row.date+':'+row.queue;
    const rows=new Map((primary??[]).map(row=>[key(row),row]));
    const incomplete=options.dates.some(date=>network.queues.some(queue=>
      rows.get(date+':'+queue)?.kind!=='schedule'));
    if (incomplete) {
      try {
        const backup=await kyivBackup(options,network.queues);
        for (const row of backup) {
          if (rows.get(key(row))?.kind!=='schedule') rows.set(key(row),row);
        }
        if (backup.length) return [...rows.values()];
      } catch (cause) {
        if (!primary?.length) throw error??cause;
        console.warn('Kyiv backup unavailable');
      }
    }
  }
  if (error) throw error;
  return primary;
}

async function dailyTable(network,{dates,fetcher,kv}) {
  const {id,queues,source}=network;
  const html=await readText(await fetcher(source));
  // Street directories are independent of schedule publication.
  if (kv) {
    try { await refreshMenu(kv,html,network); }
    catch { console.warn('DTEK street menu refresh unavailable'); }
  }
  const fact=html.match(/\bDisconSchedule\.fact\s*=\s*(\{[^\r\n<]+\})\s*;?\s*(?:<\/script>|$)/m);
  if (!fact) throw Error('Missing daily table');
  const {data}=JSON.parse(fact[1]);
  const hidden=/\bDisconSchedule\.showTable(?:Fact|Schedule)\s*=\s*false\b/.test(html);
  const rows=[];
  for (const [epoch,day] of Object.entries(data)) {
    if (!/^\d{10}$/.test(epoch)) continue;
    const {date,minutes}=kyivClock(new Date(Number(epoch)*1000));
    if (minutes!==0 || !dates.includes(date)) continue;
    for (const queue of queues) {
      const outages=hidden ? null : decodeDtek(day?.['GPV'+queue]);
      const row={operator:id,date,queue,sourceUrl:source,sourceKind:'official_table'};
      rows.push(outages ? {...row,kind:'schedule',outages} : {...row,kind:'unknown'});
    }
  }
  return rows;
}
