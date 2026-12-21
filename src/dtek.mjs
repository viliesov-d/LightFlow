import { kyivBackup } from './kyiv-backup.mjs';
import { kyivClock, FRESH_FOR_MS } from './kyiv-clock.mjs';
import { groups } from './kirovohrad.mjs';
import { readText } from './source-text.mjs';
import { label } from './address-response.mjs';

export const regionBackupSource='https://github.com/uapowerguardkit/outage-data-ua/blob/main/data/kyiv-region.json';
const regionBackupData='https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/kyiv-region.json';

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
  if (!hours || typeof hours!=='object' || Array.isArray(hours) || Object.keys(hours).length!==24) return null;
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

// Only public street names. A form can be available even while publication
// of the daily table is interrupted. Never cache the page or house results.
export async function refreshMenu(kv,network,loadMenu) {
  if (!kv) return;
  const {id,menuKey,center}=network;
  try {
    if (await kv.get(menuKey+':fresh')) return;
    const menu=loadMenu();
    const entries=Object.entries(menu).filter(([city,names])=>label(city) &&
      Array.isArray(names) && names.length && names.every(label));
    const streets=Object.fromEntries(entries);
    if (!streets[center]) return;
    const expirationTtl=id==='dtek-kyiv-region' ? 7*86400 : 86400;
    await kv.put(menuKey,JSON.stringify(streets),{expirationTtl});
    await kv.put(menuKey+':fresh','1',{expirationTtl:21600});
  } catch {
    console.warn('DTEK street menu refresh unavailable',id);
  }
}

// Independent copy of the regional DTEK table. A failed scrape can leave
// yesterday's data in this file, and a CDN can repeat an old successful one.
async function regionBackup(network,{fetcher,dates,at=new Date()}) {
  const response=await fetcher(regionBackupData,{redirect:'error'});
  const copy=JSON.parse(await readText(response,256*1024));
  const status=copy?.lastUpdateStatus;
  if (copy?.regionId!=='kyiv-region' || copy.regionAffiliation!=='Київська обл.' ||
      copy.meta?.schemaVersion!=='1.0.0' || status?.ok!==true ||
      status.status!=='parsed' || status.code!==200) return [];
  const today=kyivClock(at).date;
  for (const stamp of [status.at,copy.lastUpdated]) {
    if (typeof stamp!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(stamp)) return [];
    const instant=new Date(stamp);
    if (!Number.isFinite(+instant) || instant.toISOString()!==stamp || instant>at ||
        at-instant>=FRESH_FOR_MS || kyivClock(instant).date!==today) return [];
  }
  const checkedAt=status.at<copy.lastUpdated ? status.at : copy.lastUpdated;
  const {fact,attention}=copy;
  // Do not certify a timetable during emergency restrictions or an
  // unfamiliar warning. The known maintenance notice concerns the forms.
  const maintenance='Ми проводимо технічні роботи, деякі сервіси тимчасово недоступні. Повідомляйте про відсутність світла в чат-боті Viber або Telegram';
  if (attention!=null && attention.text?.trim()!==maintenance && attention.text!=='') return [];
  if (!Number.isSafeInteger(fact?.today) || !fact.data?.[fact.today] ||
      fact.showTableFact===false || fact.showTableSchedule===false) return [];
  const rows=[];
  for (const [epoch,day] of Object.entries(fact.data)) {
    if (!/^\d{10}$/.test(epoch) || Number(epoch)%60!==0) continue;
    const {date,minutes}=kyivClock(new Date(Number(epoch)*1000));
    if (minutes!==0 || !dates.includes(date) || (date===today)!==(Number(epoch)===fact.today)) continue;
    if (!day || Object.keys(day).length!==network.queues.length) continue;
    const decoded=network.queues.map(queue=>decodeDtek(day['GPV'+queue]));
    if (decoded.includes(null)) continue;
    network.queues.forEach((queue,i)=>rows.push({
      operator:network.id,date,queue,kind:'schedule',outages:decoded[i],
      sourceKind:'outage_data_ua',sourceUrl:regionBackupSource,checkedAt
    }));
  }
  return rows.some(row=>row.date===today) ? rows : [];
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
  if (error && network.id==='dtek-kyiv-region') {
    try {
      const rows=await regionBackup(network,options);
      if (rows.length) return rows;
    } catch {
      console.warn('Kyiv region backup unavailable');
    }
    throw error;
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
  await refreshMenu(kv,network,()=>dtekMenu(html,network));
  const hidden=/\bDisconSchedule\.showTable(?:Fact|Schedule)\s*=\s*false\b/.test(html);
  if (hidden && id==='dtek-kyiv-region') {
    return dates.flatMap(date=>queues.map(queue=>({
      operator:id,date,queue,sourceUrl:source,sourceKind:'official_table',kind:'unknown'
    })));
  }
  const fact=html.match(/\bDisconSchedule\.fact\s*=\s*(\{[^\r\n<]+\})\s*;?\s*(?:<\/script>|$)/m);
  if (!fact) throw Error('Missing daily table');
  const {data}=JSON.parse(fact[1]);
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
