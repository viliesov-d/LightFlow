import { groups } from './kirovohrad.mjs';
import { kyivClock } from './kyiv-clock.mjs';
import { clockOf } from './periods.mjs';
import { readText } from './source-text.mjs';

export const mykolaivSource='https://off.energy.mk.ua/';
const official=(date,queue)=>({operator:'mykolaiv',date,queue,sourceUrl:mykolaivSource,sourceKind:'official_table'});
const unverified=date=>groups.map(queue=>({...official(date,queue),kind:'unknown'}));
const validId=id=>Number.isSafeInteger(id) && id>0;
const types={OFF:'outages',SURE_OFF:'outages',PROBABLY_OFF:'switching',POSSIBLE_OUTAGE:'possible',ENABLE:null};

function dictionaries(queues,times) {
  const names=new Map(),slots=new Map();
  for (const q of queues) {
    if (!validId(q.id) || q.type_id!==3 || q.deleted!==0 || !groups.includes(q.name))
      throw Error('Invalid Mykolaiv queue');
    names.set(q.id,q.name);
  }
  for (const [i,t] of times.entries()) {
    if (!validId(t.id) || t.start!==clockOf(i*30)+':00' || t.end!==clockOf((i+1)*30%1440)+':00')
      throw Error('Invalid Mykolaiv time slot');
    slots.set(t.id,i);
  }
  if (queues.length!==groups.length || names.size!==groups.length || new Set(names.values()).size!==groups.length ||
      times.length!==48 || slots.size!==48) throw Error('Incomplete Mykolaiv directory');
  return {names,slots};
}

function localTime(iso) {
  const instant=new Date(iso);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:00(?:\.0+)?Z$/.test(iso) ||
      instant.toISOString().slice(0,19)!==iso.slice(0,19)) throw Error('Invalid Mykolaiv timestamp');
  return kyivClock(instant);
}

function parseDay(date,records,{names,slots}) {
  const byQueue=new Map(groups.map(q=>[q,Array(48).fill(null)]));
  const ids=new Set();
  for (const item of records) {
    const end=localTime(item.to);
    if (!validId(item.id) || ids.has(item.id) || localTime(item.from).minutes!==0 ||
        end.date!==date || end.minutes!==1439 || !Array.isArray(item.series) || !item.series.length)
      throw Error('Incomplete Mykolaiv schedule');
    ids.add(item.id);
    for (const cell of item.series) {
      const row=byQueue.get(names.get(cell.outage_queue_id));
      const index=slots.get(cell.time_series_id);
      if (!row || index===undefined || cell.outage_schedule_id!==item.id ||
          typeof cell.type!=='string' || !Object.hasOwn(types,cell.type))
        throw Error('Unknown Mykolaiv schedule entry');
      // The operator overlays additional outages and never lets a possible outage replace a firmer status.
      if (!row[index] || (row[index]!=='SURE_OFF' && cell.type!=='POSSIBLE_OUTAGE')) row[index]=cell.type;
    }
  }
  return groups.map(queue=>{
    const cells=byQueue.get(queue);
    if (!cells.some(Boolean)) throw Error('Missing Mykolaiv queue');
    const row={...official(date,queue),kind:'schedule',outages:[],switching:[],possible:[]};
    // The official table is sparse. Unlisted half-hours within a published row mean ENABLE.
    for (const [i,type] of cells.entries()) {
      if (!type || type==='ENABLE') continue;
      const spans=row[types[type]],start=clockOf(i*30),end=clockOf((i+1)*30);
      if (spans.at(-1)?.end===start) spans.at(-1).end=end;
      else spans.push({start,end});
    }
    return row;
  });
}

export async function collectMykolaiv({dates,fetcher}) {
  const payloads=await Promise.all(['outage-queue/by-type/3','schedule/time-series','v2/schedule/active']
    .map(async path=>readText(await fetcher(mykolaivSource+'api/'+path),512*1024)));
  try {
    const [queues,times,active]=payloads.map(body=>JSON.parse(body));
    if (![queues,times,active].every(Array.isArray)) throw Error('Invalid Mykolaiv response');
    const directory=dictionaries(queues,times);
    const days=Object.groupBy(active,item=>localTime(item.from).date);
    return dates.flatMap(date=>{
      if (!days[date]) return [];
      try { return parseDay(date,days[date],directory); }
      catch { return unverified(date); }
    });
  } catch { return dates.flatMap(unverified); }
}
